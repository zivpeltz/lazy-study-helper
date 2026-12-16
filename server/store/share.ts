// Export a course as one .lshcourse file (a zip) and import one: lets classmates share the
// explanations one of them already paid for. API keys live outside course folders, so they
// are never included; reading progress and (unless asked) Ask chats stay private.
import fs from "node:fs";
import path from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { paths } from "../config.ts";
import { newId, getCourse } from "./courses.ts";
import type { Course, DocRecord } from "../../shared/types.ts";

const FORMAT = "lazy-study-helper-course";

function keep(rel: string, withChats: boolean): boolean {
  const parts = rel.split("/");
  if (rel === "progress.json") return false;
  if (parts[0] === "docs" && parts[2] === "img") return false; // rendered slide images: rebuilt on demand
  if (/\.before-translation\.json$|\.tmp$/.test(rel)) return false;
  if (!withChats && /^ai\/[^/]+\/chat-\d+\.json$/.test(rel)) return false;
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

export function exportCourse(courseId: string, opts: { chats?: boolean } = {}): { name: string; data: Uint8Array } {
  const course = getCourse(courseId);
  const dir = paths.course(courseId);
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(JSON.stringify({ format: FORMAT, version: 1, exportedAt: new Date().toISOString(), course: course.name, chats: Boolean(opts.chats) })),
  };
  for (const rel of walk(dir)) if (keep(rel, Boolean(opts.chats))) files[`course/${rel}`] = fs.readFileSync(path.join(dir, rel));
  // PDFs and images barely compress; text compresses well.
  const data = zipSync(files, { level: 6 });
  const safe = course.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "course";
  return { name: `${safe}.lshcourse`, data };
}

/** Add an exported course as a new course (a new id, so it never overwrites one you have). */
export function importCourse(file: string): Course {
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
  const course: Course = { ...JSON.parse(fs.readFileSync(courseFile, "utf8")), id, updatedAt: new Date().toISOString() };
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
