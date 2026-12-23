import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import { findSoffice } from "../config.ts";
import { writeJson, exists } from "../store/fsutil.ts";
import { docFiles, getDoc, saveDoc, newId, listDocs } from "../store/courses.ts";
import { openPdf, closePdf, extractPage, extractOutline, renderPage } from "./pdf.ts";
import { officeToPdf, imageToPdf, OFFICE_EXTS, IMAGE_EXTS, TEXT_EXTS, SUPPORTED_EXTS } from "./convert.ts";
import { chunkPdfPages, chunkPlainText } from "./chunk.ts";
import { startJob, findRunning, type JobHandle } from "../jobs.ts";
import { invalidateIndex } from "../retrieval/retrieve.ts";
import type { DocRecord, DocRole, JobInfo, PageInfo } from "../../shared/types.ts";
import { applyShared } from "../store/shared.ts";

export const DISPLAY_WIDTH = 1600;
export const THUMB_WIDTH = 320;

export function cleanTitle(filename: string): string {
  return path
    .basename(filename, path.extname(filename))
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type AddOpts = {
  courseId: string;
  sectionId: string | null;
  role: DocRole;
  filePath: string; // file to copy (or move) in
  originalName: string;
  title?: string;
  source?: DocRecord["source"];
  move?: boolean;
};

/** Store a new file for a course and start processing it in the background. */
export function addDocument(opts: AddOpts): { doc: DocRecord; job: JobInfo } {
  const doc = addDocumentQuiet(opts);
  const job = startJob({ type: "process-doc", title: `Processing ${doc.title}`, courseId: doc.courseId, docId: doc.id }, (j) =>
    processDocument(doc.courseId, doc.id, j),
  );
  return { doc, job };
}

/** Store a new file without processing it (the caller processes it). */
export function addDocumentQuiet(opts: {
  courseId: string;
  sectionId: string | null;
  role: DocRole;
  filePath: string; // temp file to move in
  originalName: string;
  title?: string;
  source?: DocRecord["source"];
  move?: boolean;
}): DocRecord {
  const ext = path.extname(opts.originalName).toLowerCase();
  if (!SUPPORTED_EXTS.has(ext)) {
    throw Object.assign(new Error(`Unsupported file type "${ext || opts.originalName}"`), { status: 400 });
  }
  const id = newId();
  const existing = listDocs(opts.courseId);
  const doc: DocRecord = {
    id,
    courseId: opts.courseId,
    sectionId: opts.sectionId,
    role: opts.role,
    title: opts.title?.trim() || cleanTitle(opts.originalName),
    originalName: opts.originalName,
    ext,
    status: "queued",
    pageCount: 0,
    kind: TEXT_EXTS.has(ext) ? "text" : "pdf",
    hasText: false,
    createdAt: new Date().toISOString(),
    order: existing.length ? Math.max(...existing.map((d) => d.order)) + 1 : 0,
    source: opts.source ?? { type: "upload" },
  };
  const f = docFiles(opts.courseId, id);
  fs.mkdirSync(f.base, { recursive: true });
  if (opts.move) fs.renameSync(opts.filePath, f.original(ext));
  else fs.copyFileSync(opts.filePath, f.original(ext));
  return saveDoc(doc);
}

export async function processDocument(courseId: string, docId: string, job?: JobHandle): Promise<DocRecord> {
  let doc = getDoc(courseId, docId);
  const f = docFiles(courseId, docId);
  const setStatus = (patch: Partial<DocRecord>) => {
    doc = { ...getDoc(courseId, docId), ...patch };
    saveDoc(doc);
  };
  setStatus({ status: "processing", error: undefined });
  try {
    const original = f.original(doc.ext);

    if (TEXT_EXTS.has(doc.ext) || (doc.ext === ".docx" && !findSoffice())) {
      job?.update({ message: "Reading text…" });
      const text =
        doc.ext === ".docx" ? (await mammoth.extractRawText({ path: original })).value : fs.readFileSync(original, "utf8");
      fs.writeFileSync(f.text, text);
      const { chunks, pages } = chunkPlainText(doc.id, text);
      writeJson(f.chunks, chunks);
      writeJson(
        f.pages,
        pages.map((p, i): PageInfo => ({ index: i, width: 0, height: 0, text: p.text, blocks: [] })),
      );
      setStatus({ status: "ready", kind: "text", pageCount: pages.length, hasText: text.trim().length > 0 });
      invalidateIndex(courseId);
      return doc;
    }

    if (doc.ext === ".pdf") fs.copyFileSync(original, f.pdf);
    else if (OFFICE_EXTS.has(doc.ext)) {
      job?.update({ message: "Converting to PDF…" });
      await officeToPdf(original, f.pdf, (message) => job?.update({ message }));
    } else if (IMAGE_EXTS.has(doc.ext)) await imageToPdf(original, f.pdf);

    closePdf(f.pdf);
    const pdf = await openPdf(f.pdf);
    const n = pdf.numPages;
    job?.update({ total: n, done: 0, message: "Reading pages…" });
    const pages: PageInfo[] = [];
    for (let i = 0; i < n; i++) {
      if (job?.signal.aborted) throw new Error("Cancelled");
      pages.push(await extractPage(pdf, i));
      if (i % 5 === 0) job?.update({ done: i + 1 });
    }
    writeJson(f.pages, pages);
    const outline = await extractOutline(pdf);
    writeJson(f.outline, outline);
    const textChars = pages.reduce((s, p) => s + p.text.length, 0);
    const aspect = pages[0] ? pages[0].width / pages[0].height : 16 / 9;

    if (doc.role !== "slides") {
      writeJson(f.chunks, chunkPdfPages(doc.id, pages, outline));
      invalidateIndex(courseId);
    }
    setStatus({ status: "ready", kind: "pdf", pageCount: n, aspect, hasText: textChars > n * 15 });

    // Explanations a classmate shared for this same deck: attach them now.
    if (doc.role === "slides") {
      try {
        const m = applyShared(courseId, docId);
        if (m?.copied) job?.update({ message: `Added ${m.copied} shared explanations` });
      } catch (err) {
        console.warn("Matching shared explanations failed:", err);
      }
    }

    // Pre-render slides so the reader is instant. Reading material renders on demand.
    if (doc.role === "slides") {
      job?.update({ message: "Rendering slides…", done: 0 });
      for (let i = 0; i < n; i++) {
        if (job?.signal.aborted) break;
        await ensurePageImage(courseId, docId, i + 1, DISPLAY_WIDTH);
        await ensurePageImage(courseId, docId, i + 1, THUMB_WIDTH);
        job?.update({ done: i + 1 });
      }
    }
    job?.update({ message: "Ready" });
    return doc;
  } catch (err) {
    setStatus({ status: "error", error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

/** Ensure chunks exist (e.g. a deck re-labelled as reading material after import). */
export function ensureChunks(courseId: string, docId: string): void {
  const f = docFiles(courseId, docId);
  if (exists(f.chunks)) return;
  const pages: PageInfo[] = JSON.parse(fs.readFileSync(f.pages, "utf8"));
  const outline = exists(f.outline) ? JSON.parse(fs.readFileSync(f.outline, "utf8")) : [];
  writeJson(f.chunks, chunkPdfPages(docId, pages, outline));
}

const rendering = new Map<string, Promise<string>>();

/** Path of a cached JPEG of the page at the given width, rendering it if needed. */
export function ensurePageImage(courseId: string, docId: string, page: number, width: number): Promise<string> {
  const f = docFiles(courseId, docId);
  const file = path.join(f.images, `p${page}-w${width}.jpg`);
  if (exists(file)) return Promise.resolve(file);
  const key = file;
  const pending = rendering.get(key);
  if (pending) return pending;
  const p = (async () => {
    const pdf = await openPdf(f.pdf);
    if (page < 1 || page > pdf.numPages) throw Object.assign(new Error("Page out of range"), { status: 404 });
    const { data } = await renderPage(pdf, page - 1, width, width <= THUMB_WIDTH ? 78 : 86);
    fs.mkdirSync(f.images, { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  })().finally(() => rendering.delete(key));
  rendering.set(key, p);
  return p;
}

export function reprocess(courseId: string, docId: string): JobInfo {
  const doc = getDoc(courseId, docId);
  // Already processing: two jobs on one file would overwrite each other's output.
  const running = findRunning("process-doc", docId);
  if (running) return running;
  const f = docFiles(courseId, docId);
  fs.rmSync(f.images, { recursive: true, force: true });
  fs.rmSync(f.chunks, { force: true });
  return startJob({ type: "process-doc", title: `Processing ${doc.title}`, courseId, docId }, (j) => processDocument(courseId, docId, j));
}
