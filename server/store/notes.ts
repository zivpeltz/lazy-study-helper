// Your own notes, one per slide. Private: course exports leave them out unless you include them.
import fs from "node:fs";
import path from "node:path";
import { paths, safeId } from "../config.ts";
import { readJson, writeJson } from "./fsutil.ts";
import { listDocs } from "./courses.ts";
import type { NoteListItem, SlideNote } from "../../shared/types.ts";

const MAX_NOTE = 20_000;

const notesDir = (courseId: string) => path.join(paths.course(courseId), "notes");
const notesFile = (courseId: string, docId: string) => path.join(notesDir(courseId), `${safeId(docId)}.json`);

export function getNotes(courseId: string, docId: string): Record<string, SlideNote> {
  return readJson<Record<string, SlideNote>>(notesFile(courseId, docId), {});
}

export function getNote(courseId: string, docId: string, page: number): SlideNote | null {
  return getNotes(courseId, docId)[String(page)] ?? null;
}

/** Save a slide's note; an empty one deletes it. */
export function setNote(courseId: string, docId: string, page: number, text: string): SlideNote | null {
  const notes = getNotes(courseId, docId);
  const clean = text.replace(/\r\n/g, "\n").slice(0, MAX_NOTE);
  if (!clean.trim()) delete notes[String(page)];
  else notes[String(page)] = { text: clean, updatedAt: new Date().toISOString() };
  const file = notesFile(courseId, docId);
  if (Object.keys(notes).length) writeJson(file, notes);
  else fs.rmSync(file, { force: true });
  return notes[String(page)] ?? null;
}

/** Every note in the course, in deck order then slide order. */
export function listNotes(courseId: string): NoteListItem[] {
  const out: NoteListItem[] = [];
  const docs = listDocs(courseId);
  for (const d of docs) {
    const notes = getNotes(courseId, d.id);
    for (const [page, n] of Object.entries(notes)) out.push({ docId: d.id, docTitle: d.title, page: Number(page), text: n.text, updatedAt: n.updatedAt });
  }
  const order = new Map(docs.map((d, i) => [d.id, i]));
  return out.sort((a, b) => (order.get(a.docId) ?? 0) - (order.get(b.docId) ?? 0) || a.page - b.page);
}
