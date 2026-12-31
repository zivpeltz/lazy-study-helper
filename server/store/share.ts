// Export a course as one .lshcourse file (a zip) and import one: lets classmates share the
// explanations one of them already paid for. API keys live outside course folders, so they
// are never included; reading progress and (unless asked) Ask chats stay private.
import fs from "node:fs";
import path from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { paths, APP_VERSION } from "../config.ts";
import { newId, newUid, getCourse, ensureUid, listDocs, saveCourse } from "./courses.ts";
import { addSharedPackage, deckRecord } from "./shared.ts";
import type { Course, DocRecord, SharedMatch, SlideExplanation } from "../../shared/types.ts";

const FORMAT = "lazy-study-helper-course";

export interface ExportOptions {
  chats?: boolean;
  notes?: boolean;
  /** Only the AI's work (explanations, overviews), not the slides or books: classmates
   *  who have the same slides get the explanations matched onto them. */
  explanationsOnly?: boolean;
}

function keep(rel: string, opts: ExportOptions): boolean {
  const parts = rel.split("/");
  const withChats = Boolean(opts.chats);
  if (rel === "progress.json" || rel === "study.json" || parts[0] === "attempts") return false;
  if (parts[0] === "shared") return false; // explanations received from others
  if (parts[0] === "notes" && !opts.notes) return false;
  if (opts.explanationsOnly) {
    if (rel === "course.json") return true;
    if (parts[0] === "notes") return true;
    // AI files only; the summary and dictionary point at this course's own decks.
    return parts[0] === "ai" && /^(overview|search-terms|slide-\d+)\.json$/.test(parts[2] ?? "");
  }
  if (parts[0] === "docs" && parts[2] === "img") return false; // rendered slide images: rebuilt on demand
  if (/\.before-translation\.json$|\.tmp$/.test(rel)) return false;
  if (!withChats && /^ai\/[^/]+\/chat(-\d+)?\.json$/.test(rel)) return false;
  return true;
}

function walk(dir: string, base = dir, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

/** What's in an export, at a glance: enough to list and search courses without unpacking them. */
export interface CourseManifest {
  format: typeof FORMAT;
  /** 2 added `catalog`; version 1 files have only the course name. */
  version: 2;
  /** "explanations": no slides or books, only the AI's work, with slide fingerprints in course/decks.json. */
  contents: "full" | "explanations";
  exportedAt: string;
  appVersion: string;
  chats: boolean;
  /** The course's name (kept as in version 1). */
  course: string;
  catalog: {
    uid: string;
    name: string;
    code?: string;
    university?: string;
    faculty?: string;
    lecturer?: string;
    term?: string;
    tags: string[];
    description?: string;
    sections: number;
    decks: number;
    slides: number;
    explainedSlides: number;
    glossaryTerms: number;
    /** The course's explanation language setting ("auto" = same as the slides). */
    explanationLanguage: string;
    /** Each model that wrote explanations, with how many slides it wrote. */
    models: { provider?: string; model: string; slides: number }[];
    firstExplainedAt?: string;
    lastExplainedAt?: string;
  };
}

function catalogFor(course: Course, files: Record<string, Uint8Array>, deckList?: { role: DocRecord["role"]; pageCount: number }[]): CourseManifest["catalog"] {
  const json = <T>(rel: string): T | null => {
    const b = files[`course/${rel}`];
    if (!b) return null;
    try {
      return JSON.parse(strFromU8(b)) as T;
    } catch {
      return null;
    }
  };
  const docs = Object.keys(files)
    .filter((f) => /^course\/docs\/[^/]+\/doc\.json$/.test(f))
    .map((f) => json<DocRecord>(f.slice("course/".length)))
    .filter((d): d is DocRecord => Boolean(d));
  const decks = (deckList ?? docs).filter((d) => d.role === "slides");
  const models = new Map<string, { provider?: string; model: string; slides: number }>();
  let explained = 0;
  let first: string | undefined;
  let last: string | undefined;
  for (const f of Object.keys(files)) {
    if (!/^course\/ai\/[^/]+\/slide-\d+\.json$/.test(f)) continue;
    const e = json<SlideExplanation>(f.slice("course/".length));
    if (!e || e.stub) continue;
    explained++;
    const provider = e.generatedBy?.provider;
    const model = e.generatedBy?.model ?? e.usage?.model ?? "unknown";
    const key = `${provider ?? ""}|${model}`;
    const m = models.get(key) ?? { ...(provider ? { provider } : {}), model, slides: 0 };
    m.slides++;
    models.set(key, m);
    if (e.createdAt && (!first || e.createdAt < first)) first = e.createdAt;
    if (e.createdAt && (!last || e.createdAt > last)) last = e.createdAt;
  }
  const glossary = json<{ entries?: unknown[] }>("glossary.json");
  return {
    uid: course.uid!,
    name: course.name,
    ...(course.code ? { code: course.code } : {}),
    ...(course.university ? { university: course.university } : {}),
    ...(course.faculty ? { faculty: course.faculty } : {}),
    ...(course.lecturer ? { lecturer: course.lecturer } : {}),
    ...(course.term ? { term: course.term } : {}),
    tags: course.tags ?? [],
    ...(course.description ? { description: course.description } : {}),
    sections: course.sections.length,
    decks: decks.length,
    slides: decks.reduce((n, d) => n + (d.pageCount || 0), 0),
    explainedSlides: explained,
    glossaryTerms: glossary?.entries?.length ?? 0,
    explanationLanguage: course.explanationLanguage,
    models: [...models.values()].sort((a, b) => b.slides - a.slides),
    ...(first ? { firstExplainedAt: first } : {}),
    ...(last ? { lastExplainedAt: last } : {}),
  };
}

export function exportCourse(courseId: string, opts: ExportOptions = {}): { name: string; data: Uint8Array } {
  const course = ensureUid(getCourse(courseId));
  const dir = paths.course(courseId);
  const files: Record<string, Uint8Array> = {};
  for (const rel of walk(dir)) if (keep(rel, opts)) files[`course/${rel}`] = fs.readFileSync(path.join(dir, rel));
  let decks: ReturnType<typeof deckRecord>[] | undefined;
  if (opts.explanationsOnly) {
    // Each slide's fingerprint stands in for the slide itself.
    decks = listDocs(courseId)
      .filter((d) => d.status === "ready")
      .map((d) => deckRecord(courseId, d));
    files["course/decks.json"] = strToU8(JSON.stringify(decks));
  }
  const manifest: CourseManifest = {
    format: FORMAT,
    version: 2,
    contents: opts.explanationsOnly ? "explanations" : "full",
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    chats: Boolean(opts.chats),
    course: course.name,
    catalog: catalogFor(course, files, decks),
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  // PDFs and images barely compress; text compresses well.
  const data = zipSync(files, { level: 6 });
  const safe = course.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "course";
  return { name: `${safe}${opts.explanationsOnly ? " (explanations)" : ""}.lshcourse`, data };
}

function readPackage(file: string): { entries: Record<string, Uint8Array>; manifest: Partial<CourseManifest> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(fs.readFileSync(file));
  } catch {
    throw Object.assign(new Error("That isn't a course file (.lshcourse)."), { status: 400 });
  }
  const manifest = entries["manifest.json"] ? JSON.parse(strFromU8(entries["manifest.json"])) : null;
  if (manifest?.format !== FORMAT || !entries["course/course.json"]) {
    throw Object.assign(new Error("That isn't a Lazy Study Helper course file."), { status: 400 });
  }
  return { entries, manifest };
}

/** Add the explanations from a course file (full or explanations-only) to a course you have:
 *  they're matched onto your decks by their slides' text, now and whenever you add slides. */
export function importExplanationsInto(courseId: string, file: string): { matches: SharedMatch[]; decks: number } {
  getCourse(courseId);
  const { entries, manifest } = readPackage(file);
  const name = manifest.catalog?.name ?? manifest.course ?? "a shared course";
  const matches = addSharedPackage(courseId, entries, { courseName: name, exportedAt: manifest.exportedAt });
  return { matches, decks: manifest.catalog?.decks ?? 0 };
}

/** Add an exported course as a new course (a new id, so it never overwrites one you have). */
export function importCourse(file: string): Course {
  const { entries, manifest } = readPackage(file);
  if (manifest.contents === "explanations") return importExplanationsAsCourse(entries, manifest);
  const id = newId();
  const dir = paths.course(id);
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith("course/") || name.endsWith("/")) continue;
    const rel = name.slice("course/".length);
    // Only plain relative paths made of safe names: nothing can land outside the course folder.
    if (!rel.split("/").every((p) => /^[A-Za-z0-9_. -]+$/.test(p) && p !== "." && p !== "..")) continue;
    const dest = path.join(dir, ...rel.split("/"));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  }
  // Re-home the records under the new course id.
  const courseFile = path.join(dir, "course.json");
  const stored: Course = JSON.parse(fs.readFileSync(courseFile, "utf8"));
  const now = new Date().toISOString();
  const course: Course = {
    ...stored,
    id,
    // The same course keeps its global id across people; files from before it existed get one now.
    uid: stored.uid || newUid(),
    importedFrom: { ...(manifest.exportedAt ? { exportedAt: manifest.exportedAt } : {}), ...(manifest.appVersion ? { appVersion: manifest.appVersion } : {}), importedAt: now },
    updatedAt: now,
  };
  fs.writeFileSync(courseFile, JSON.stringify(course, null, 2));
  const docsDir = path.join(dir, "docs");
  if (fs.existsSync(docsDir)) {
    for (const d of fs.readdirSync(docsDir)) {
      const f = path.join(docsDir, d, "doc.json");
      if (!fs.existsSync(f)) continue;
      const doc: DocRecord = JSON.parse(fs.readFileSync(f, "utf8"));
      fs.writeFileSync(f, JSON.stringify({ ...doc, courseId: id }, null, 2));
    }
  }
  return course;
}

/** An explanations-only file opened as a new course: its details and sections, no files yet.
 *  The explanations wait in the course and attach to each deck as you add its slides. */
function importExplanationsAsCourse(entries: Record<string, Uint8Array>, manifest: Partial<CourseManifest>): Course {
  const stored: Course = JSON.parse(strFromU8(entries["course/course.json"]));
  const now = new Date().toISOString();
  const course: Course = {
    ...stored,
    id: newId(),
    uid: stored.uid || newUid(),
    sections: Array.isArray(stored.sections) ? stored.sections : [],
    importedFrom: { ...(manifest.exportedAt ? { exportedAt: manifest.exportedAt } : {}), ...(manifest.appVersion ? { appVersion: manifest.appVersion } : {}), importedAt: now },
    createdAt: now,
  };
  delete course.source;
  saveCourse(course);
  addSharedPackage(course.id, entries, { courseName: manifest.catalog?.name ?? stored.name, exportedAt: manifest.exportedAt });
  return course;
}
