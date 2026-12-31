import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { paths } from "../config.ts";
import { readJson, writeJson, exists, httpError } from "./fsutil.ts";
import type {
  Course,
  CourseSummary,
  DocRecord,
  PageInfo,
  Chunk,
  Progress,
  Section,
  SectionKind,
} from "../../shared/types.ts";

export const newId = () => nanoid(12).replace(/[^A-Za-z0-9_-]/g, "x");
const now = () => new Date().toISOString();

// ---------- courses ----------

export function listCourses(): Course[] {
  const dir = paths.courses();
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => readJson<Course | null>(path.join(dir, d.name, "course.json"), null))
    .filter((c): c is Course => Boolean(c))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getCourse(courseId: string): Course {
  const c = readJson<Course | null>(paths.courseFile(courseId), null);
  if (!c) throw httpError(404, "Course not found");
  return c;
}

export function saveCourse(course: Course): Course {
  course.updatedAt = now();
  writeJson(paths.courseFile(course.id), course);
  return course;
}

/** A global id: long enough that courses made on different computers never collide. */
export const newUid = () => nanoid(21);

// ---------- course details (university, lecturer, tags…) ----------

const DETAIL_FIELDS = ["code", "description", "university", "faculty", "lecturer", "term"] as const;
type DetailField = (typeof DETAIL_FIELDS)[number];

/** A short text field from the client: trimmed, length-capped, empty = unset. */
function cleanText(v: unknown, max: number, multiline = false): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = (multiline ? v.replace(/[ \t]+/g, " ") : v.replace(/\s+/g, " ")).trim().slice(0, max);
  return t || undefined;
}

/** Tags from a list or a comma-separated string: lowercase, unique, at most 12. */
export function cleanTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,،\n]/) : [];
  const out: string[] = [];
  for (const t of raw) {
    const tag = typeof t === "string" ? t.replace(/\s+/g, " ").trim().toLowerCase().replace(/^#/, "").slice(0, 30) : "";
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, 12);
}

function cleanDetails(input: Partial<Record<DetailField, unknown>>, only?: Set<string>): Partial<Course> {
  const out: Partial<Course> = {};
  for (const k of DETAIL_FIELDS) {
    if (only && !only.has(k)) continue;
    (out as Record<string, unknown>)[k] = k === "description" ? cleanText(input[k], 2000, true) : cleanText(input[k], 120);
  }
  return out;
}

/** Give an older course its global id (saved, so it stays the same from now on). */
export function ensureUid(course: Course): Course {
  if (course.uid) return course;
  course.uid = newUid();
  writeJson(paths.courseFile(course.id), course);
  return course;
}

export function createCourse(input: Partial<Course> & { name: string }): Course {
  const tags = cleanTags(input.tags);
  const course: Course = {
    id: newId(),
    uid: newUid(),
    name: input.name.trim() || "Untitled course",
    ...cleanDetails(input),
    ...(tags.length ? { tags } : {}),
    hue: typeof input.hue === "number" ? input.hue : Math.floor(Math.random() * 360),
    explanationLanguage: input.explanationLanguage || "auto",
    sections: [],
    createdAt: now(),
    updatedAt: now(),
    source: input.source,
  };
  return saveCourse(course);
}

export function updateCourse(courseId: string, patch: Partial<Course>): Course {
  const c = getCourse(courseId);
  if (typeof patch.name === "string") c.name = patch.name.trim() || c.name;
  if (typeof patch.hue === "number") c.hue = patch.hue;
  if (typeof patch.explanationLanguage === "string") c.explanationLanguage = patch.explanationLanguage;
  // Details: a field sent empty is cleared; a field not sent is kept.
  const sent = new Set(DETAIL_FIELDS.filter((k) => patch[k] !== undefined));
  Object.assign(c, cleanDetails(patch, sent));
  for (const k of sent) if ((c as unknown as Record<string, unknown>)[k] === undefined) delete (c as unknown as Record<string, unknown>)[k];
  if (patch.tags !== undefined) {
    const tags = cleanTags(patch.tags);
    if (tags.length) c.tags = tags;
    else delete c.tags;
  }
  if (Array.isArray(patch.sections)) {
    // Reorder / rename only: keep ids we know.
    const byId = new Map(c.sections.map((s) => [s.id, s]));
    c.sections = patch.sections
      .filter((s) => byId.has(s.id))
      .map((s) => ({ ...byId.get(s.id)!, title: s.title ?? byId.get(s.id)!.title, kind: s.kind ?? byId.get(s.id)!.kind }));
  }
  return saveCourse(c);
}

export function deleteCourse(courseId: string): void {
  const dir = paths.course(courseId);
  if (exists(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

export function addSection(courseId: string, title: string, kind: SectionKind = "lecture"): Section {
  const c = getCourse(courseId);
  const s: Section = { id: newId(), title: title.trim() || `Section ${c.sections.length + 1}`, kind, createdAt: now() };
  c.sections.push(s);
  saveCourse(c);
  return s;
}

export function deleteSection(courseId: string, sectionId: string): void {
  const c = getCourse(courseId);
  c.sections = c.sections.filter((s) => s.id !== sectionId);
  saveCourse(c);
  for (const d of listDocs(courseId).filter((d) => d.sectionId === sectionId)) deleteDoc(courseId, d.id);
}

// ---------- docs ----------

export function listDocs(courseId: string): DocRecord[] {
  const dir = paths.docs(courseId);
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => readJson<DocRecord | null>(path.join(dir, d.name, "doc.json"), null))
    .filter((d): d is DocRecord => Boolean(d))
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

export function getDoc(courseId: string, docId: string): DocRecord {
  const d = readJson<DocRecord | null>(path.join(paths.doc(courseId, docId), "doc.json"), null);
  if (!d) throw httpError(404, "Document not found");
  return d;
}

export function saveDoc(doc: DocRecord): DocRecord {
  writeJson(path.join(paths.doc(doc.courseId, doc.id), "doc.json"), doc);
  return doc;
}

export function updateDoc(courseId: string, docId: string, patch: Partial<DocRecord>): DocRecord {
  const d = getDoc(courseId, docId);
  for (const k of ["title", "role", "sectionId", "order", "solutionId"] as const) {
    if (patch[k] !== undefined) (d as unknown as Record<string, unknown>)[k] = patch[k];
  }
  return saveDoc(d);
}

export function deleteDoc(courseId: string, docId: string): void {
  fs.rmSync(paths.doc(courseId, docId), { recursive: true, force: true });
  fs.rmSync(paths.ai(courseId, docId), { recursive: true, force: true });
  fs.rmSync(path.join(paths.course(courseId), "notes", `${docId}.json`), { force: true });
  fs.rmSync(path.join(paths.course(courseId), "attempts", `${docId}.json`), { force: true });
}

export const docFiles = (courseId: string, docId: string) => {
  const base = paths.doc(courseId, docId);
  return {
    base,
    pdf: path.join(base, "doc.pdf"),
    text: path.join(base, "doc.txt"),
    pages: path.join(base, "pages.json"),
    chunks: path.join(base, "chunks.json"),
    outline: path.join(base, "outline.json"),
    images: path.join(base, "img"),
    original: (ext: string) => path.join(base, `original${ext}`),
  };
};

export function getPages(courseId: string, docId: string): PageInfo[] {
  return readJson<PageInfo[]>(docFiles(courseId, docId).pages, []);
}

export function getChunks(courseId: string, docId: string): Chunk[] {
  return readJson<Chunk[]>(docFiles(courseId, docId).chunks, []);
}

export function getOutline(courseId: string, docId: string): { title: string; page: number; depth: number }[] {
  return readJson(docFiles(courseId, docId).outline, []);
}

// ---------- progress ----------

type ProgressMap = Record<string, Progress>;

export function getProgress(courseId: string): ProgressMap {
  return readJson<ProgressMap>(paths.progress(courseId), {});
}

export function markViewed(courseId: string, docId: string, page: number): Progress {
  const all = getProgress(courseId);
  const p = all[docId] ?? { lastPage: 1, viewed: [], updatedAt: now() };
  p.lastPage = page;
  if (!p.viewed.includes(page)) p.viewed.push(page);
  p.updatedAt = now();
  all[docId] = p;
  writeJson(paths.progress(courseId), all);
  return p;
}

export function countExplained(courseId: string, docId: string): number {
  const dir = paths.ai(courseId, docId);
  if (!exists(dir)) return 0;
  return fs.readdirSync(dir).filter((f) => /^slide-\d+\.json$/.test(f)).length;
}

export function courseSummary(c: Course): CourseSummary {
  const docs = listDocs(c.id);
  const progress = getProgress(c.id);
  const decks = docs.filter((d) => d.role === "slides" && d.status === "ready");
  return {
    ...c,
    docCount: docs.length,
    slideDecks: decks.length,
    pagesTotal: decks.reduce((n, d) => n + d.pageCount, 0),
    pagesViewed: decks.reduce((n, d) => n + (progress[d.id]?.viewed.filter((p) => p <= d.pageCount).length ?? 0), 0),
    explainedPages: decks.reduce((n, d) => n + countExplained(c.id, d.id), 0),
  };
}
