import fs from "node:fs";
import path from "node:path";
import { paths } from "../config.ts";
import { callJson } from "../ai/client.ts";
import { DRIVE_SYSTEM, DRIVE_ADD_SYSTEM } from "../ai/prompts.ts";
import { drivePlanSchema, drivePlanJsonSchema, driveAddSchema, driveAddJsonSchema } from "../ai/schemas.ts";
import { createCourse, addSection, getCourse, saveDoc, getDoc, saveCourse, listDocs } from "../store/courses.ts";
import { addDocumentQuiet, processDocument } from "../ingest/process.ts";
import { downloadFile, extFor } from "./gdrive.ts";
import { pool, type JobHandle } from "../jobs.ts";
import type { DocRole, DriveScan, ImportPlan, ImportPlanItem, SectionKind } from "../../shared/types.ts";

/** Ask the model to organise the folder tree into sections and roles. */
export async function planWithAi(scan: DriveScan): Promise<ImportPlan> {
  const files = scan.files.filter((f) => f.importable);
  if (!files.length) throw Object.assign(new Error("No importable files (PDF, PowerPoint, Word, Google Slides/Docs, text) in that folder."), { status: 400 });
  const listing = files.map((f) => `${f.id} | ${f.path ? `${f.path}/` : ""}${f.name} | ${shortMime(f.mimeType)}`).join("\n");
  const { data } = await callJson(drivePlanSchema, drivePlanJsonSchema, {
    system: DRIVE_SYSTEM,
    max_tokens: 32000,
    messages: [
      {
        role: "user",
        content: `Root folder: "${scan.rootName}"\n\nFiles (id | path | type):\n${listing}\n\nOrganise these into a course plan. Every file id must appear exactly once in items.`,
      },
    ],
  });
  const byId = new Map(files.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const items: ImportPlanItem[] = [];
  for (const it of data.items) {
    const f = byId.get(it.file_id);
    if (!f || seen.has(f.id)) continue;
    seen.add(f.id);
    const section = it.section_index >= 0 && it.section_index < data.sections.length ? it.section_index : -1;
    items.push({ fileId: f.id, name: f.name, path: f.path, section, role: it.role });
  }
  // Anything the model forgot goes in as "other", course-wide, so the user can still see it.
  for (const f of files) if (!seen.has(f.id)) items.push({ fileId: f.id, name: f.name, path: f.path, section: -1, role: "other" });
  return { courseName: data.course_name || scan.rootName, sections: data.sections, items, notes: data.notes };
}

// Guess from the file name first, then from its folder names ("Lecture slides", "מצגות הרצאה", "תרגילי בית"…).
function guessRole(name: string, folder: string): DocRole {
  const test = (t: string): DocRole | null => {
    const n = t.toLowerCase();
    if (/(hw|homework|assignment|exercise|תרגילי בית|תרגיל בית|מטלה|ex\d)/.test(n)) return "homework";
    if (/(exam|midterm|final|quiz|מבחן|בוחן|מועד)/.test(n)) return "exam";
    if (/(syllabus|סילבוס)/.test(n)) return "other";
    if (/(slides|lecture|presentation|deck|מצגת|מצגות|הרצאה|הרצאות|שקפים|lec\d|-l\d)/.test(n)) return "slides";
    if (/(book|notes|summary|summaries|chapter|reading|סיכום|סיכומי|ספר|פרק)/.test(n)) return "reading";
    return null;
  };
  return test(name) ?? test(folder) ?? (/\.(pptx?|odp|key)$/i.test(name) ? "slides" : "reading");
}

/** No-AI fallback: one section per folder, roles guessed from names. */
export function planHeuristic(scan: DriveScan): ImportPlan {
  const files = scan.files.filter((f) => f.importable);
  const folders = [...new Set(files.map((f) => f.path).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const sections = folders.map((p) => ({ title: p.split("/").pop()!, kind: "lecture" as SectionKind }));
  return {
    courseName: scan.rootName,
    sections,
    items: files.map((f) => ({ fileId: f.id, name: f.name, path: f.path, section: f.path ? folders.indexOf(f.path) : -1, role: guessRole(f.name, f.path) })),
    notes: "Organised by folder (AI planning was unavailable). Review the sections and roles before importing.",
  };
}

/** Drive file ids already imported into a course. */
export function importedFileIds(courseId: string): Set<string> {
  return new Set(listDocs(courseId).flatMap((d) => (d.source?.type === "drive" ? [d.source.fileId] : [])));
}

/** For a course already imported from Drive: plan only the files that are new in the folder.
 *  A new file goes where the course already keeps its Drive folder's files, with their usual
 *  role; files in a folder the course hasn't seen get a new section named after the folder. */
export function planNewFiles(courseId: string, scan: DriveScan): ImportPlan {
  const course = getCourse(courseId);
  const docs = listDocs(courseId);
  const known = importedFileIds(courseId);
  const fresh = scan.files.filter((f) => f.importable && !known.has(f.id));

  // What the course does with each Drive folder: the section and role most of its files got.
  const votes = new Map<string, { sections: Map<string | null, number>; roles: Map<DocRole, number> }>();
  for (const d of docs) {
    if (d.source?.type !== "drive") continue;
    const v = votes.get(d.source.path) ?? { sections: new Map(), roles: new Map() };
    v.sections.set(d.sectionId, (v.sections.get(d.sectionId) ?? 0) + 1);
    v.roles.set(d.role, (v.roles.get(d.role) ?? 0) + 1);
    votes.set(d.source.path, v);
  }
  const top = <K,>(m: Map<K, number> | undefined): K | undefined => (m ? [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] : undefined);

  const sections: ImportPlan["sections"] = course.sections.map((s) => ({ title: s.title, kind: s.kind, id: s.id }));
  const newFolder = new Map<string, number>();
  // Within a folder whose files are spread over several sections (e.g. one "Lecture slides"
  // folder split into many lecture sections), go with the file whose name sorts next to it.
  const nearest = (f: { name: string; path: string }): string | null | undefined => {
    const siblings = docs
      .filter((d) => d.source?.type === "drive" && d.source.path === f.path)
      .map((d) => ({ name: d.originalName, sectionId: d.sectionId }));
    if (!siblings.length) return undefined;
    const all = [...siblings, { name: f.name, sectionId: undefined as string | null | undefined }].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
    );
    const i = all.findIndex((x) => x.sectionId === undefined);
    return (all[i - 1] ?? all[i + 1]).sectionId;
  };
  const sectionFor = (f: { name: string; path: string }): string | null | undefined => {
    const v = votes.get(f.path);
    if (!v) return undefined;
    const total = [...v.sections.values()].reduce((a, b) => a + b, 0);
    const best = top(v.sections);
    return (v.sections.get(best as string | null) ?? 0) / total >= 0.6 ? best : nearest(f);
  };

  const items: ImportPlanItem[] = fresh.map((f) => {
    const v = votes.get(f.path);
    const sectionId = sectionFor(f);
    let section = -1;
    if (sectionId) section = sections.findIndex((s) => s.id === sectionId);
    else if (sectionId === undefined && f.path) {
      // A folder the course hasn't seen: one new section per folder.
      if (!newFolder.has(f.path)) {
        newFolder.set(f.path, sections.length);
        sections.push({ title: f.path.split("/").pop()!, kind: "lecture" });
      }
      section = newFolder.get(f.path)!;
    }
    return { fileId: f.id, name: f.name, path: f.path, section, role: top(v?.roles) ?? guessRole(f.name, f.path) };
  });
  const n = items.length;
  return {
    courseName: course.name,
    sections,
    items,
    notes: n
      ? `${n} new file${n > 1 ? "s" : ""} in the Drive folder since the last import. Each is placed with the files from the same Drive folder; check and import.`
      : "Nothing new: every file in the Drive folder is already in this course.",
  };
}

/** Like planNewFiles, but the AI places the new files using the course's existing sections
 *  and the files already in them. Falls back to planNewFiles without AI or on any error. */
export async function planNewFilesWithAi(courseId: string, scan: DriveScan): Promise<{ plan: ImportPlan; ai: boolean; aiError?: string }> {
  const fallback = planNewFiles(courseId, scan);
  if (!fallback.items.length) return { plan: fallback, ai: false };
  const course = getCourse(courseId);
  const docs = listDocs(courseId);
  const known = importedFileIds(courseId);
  const fresh = scan.files.filter((f) => f.importable && !known.has(f.id));
  const line = (d: (typeof docs)[number]) => `  - ${d.source?.type === "drive" && d.source.path ? `${d.source.path}/` : ""}${d.originalName} (${d.role})`;
  const sectionsText = course.sections
    .map((s, i) => `${i}. ${s.title} [${s.kind}]\n${docs.filter((d) => d.sectionId === s.id).map(line).join("\n") || "  (no files)"}`)
    .join("\n");
  const wide = docs.filter((d) => !d.sectionId).map(line).join("\n");
  try {
    const { data } = await callJson(driveAddSchema, driveAddJsonSchema, {
      system: DRIVE_ADD_SYSTEM,
      max_tokens: 8000,
      messages: [
        {
          role: "user",
          content: `Course: "${course.name}"\n\nExisting sections and their files:\n${sectionsText}\n\nCourse-wide files:\n${wide || "  (none)"}\n\nNew files (id | path | type):\n${fresh.map((f) => `${f.id} | ${f.path ? `${f.path}/` : ""}${f.name} | ${shortMime(f.mimeType)}`).join("\n")}`,
        },
      ],
    });
    const sections: ImportPlan["sections"] = [...course.sections.map((s) => ({ title: s.title, kind: s.kind, id: s.id })), ...data.new_sections];
    const byId = new Map(fresh.map((f) => [f.id, f]));
    const seen = new Set<string>();
    const items: ImportPlanItem[] = [];
    for (const it of data.items) {
      const f = byId.get(it.file_id);
      if (!f || seen.has(f.id)) continue;
      seen.add(f.id);
      items.push({ fileId: f.id, name: f.name, path: f.path, section: it.section_index >= 0 && it.section_index < sections.length ? it.section_index : -1, role: it.role });
    }
    // Anything the model left out: placed the no-AI way.
    for (const it of fallback.items) {
      if (seen.has(it.fileId)) continue;
      const s = fallback.sections[it.section];
      let section = -1;
      if (s?.id) section = sections.findIndex((x) => x.id === s.id);
      else if (s) section = sections.push({ title: s.title, kind: s.kind }) - 1;
      items.push({ ...it, section });
    }
    // Keep only the new sections something points to (in order), renumbering the items.
    const used = new Set(items.map((i) => i.section));
    const keep = sections.map((s, i) => Boolean(s.id) || used.has(i));
    const remap = new Map<number, number>();
    let n = 0;
    keep.forEach((k, i) => k && remap.set(i, n++));
    const n2 = items.length;
    return {
      plan: {
        courseName: course.name,
        sections: sections.filter((_, i) => keep[i]),
        items: items.map((i) => ({ ...i, section: i.section >= 0 ? (remap.get(i.section) ?? -1) : -1 })),
        notes: `${n2} new file${n2 > 1 ? "s" : ""} in the Drive folder since the last import. ${data.notes}`.trim(),
      },
      ai: true,
    };
  } catch (err) {
    return { plan: fallback, ai: false, aiError: err instanceof Error ? err.message : String(err) };
  }
}

/** Remember the Drive folder on the course, and when it was last checked. */
export function noteDriveCheck(courseId: string, scan: DriveScan): void {
  const course = getCourse(courseId);
  if (course.source && course.source.folderId !== scan.rootId) return; // a different folder: keep the course's own link
  saveCourse({ ...course, source: { type: "drive", folderId: scan.rootId, url: scan.url, checkedAt: new Date().toISOString() } });
}

function shortMime(m: string): string {
  if (m.includes("presentation")) return m.includes("google-apps") ? "google-slides" : "slides";
  if (m.includes("google-apps.document")) return "google-doc";
  if (m.includes("wordprocessing") || m.includes("msword")) return "word";
  if (m === "application/pdf") return "pdf";
  return m.split("/").pop() ?? m;
}

/** Create the sections and download + process every file in the plan. */
export async function runImport(
  job: JobHandle,
  scan: DriveScan,
  plan: ImportPlan,
  target: { courseId?: string },
): Promise<{ courseId: string; failed: { name: string; error: string }[] }> {
  const course = target.courseId
    ? getCourse(target.courseId)
    : createCourse({ name: plan.courseName, source: { type: "drive", folderId: scan.rootId, url: scan.url } });
  job.info.courseId = course.id;

  const usedSections = new Set(plan.items.filter((i) => i.role !== "skip" && i.section >= 0).map((i) => i.section));
  const sectionIds = new Map<number, string>();
  const existing = new Set(course.sections.map((s) => s.id));
  plan.sections.forEach((s, i) => {
    if (!usedSections.has(i)) return;
    sectionIds.set(i, s.id && existing.has(s.id) ? s.id : addSection(course.id, s.title, s.kind).id);
  });
  if (target.courseId) noteDriveCheck(course.id, scan);
  else saveCourse({ ...getCourse(course.id) });

  const byId = new Map(scan.files.map((f) => [f.id, f]));
  const already = target.courseId ? importedFileIds(course.id) : new Set<string>();
  const items = plan.items.filter((i) => i.role !== "skip" && byId.has(i.fileId) && !already.has(i.fileId));
  job.update({ total: items.length, done: 0, message: "Downloading…" });
  const failed: { name: string; error: string }[] = [];
  const tmpDir = fs.mkdtempSync(path.join(paths.tmp(), "drive-"));
  let done = 0;

  try {
    // Download in parallel; process one by one (conversion is the bottleneck anyway).
    const downloaded: { item: ImportPlanItem; file: string; ext: string }[] = [];
    await pool(items, 4, job.signal, async (item) => {
      const f = byId.get(item.fileId)!;
      const ext = extFor(f);
      const dest = path.join(tmpDir, `${f.id}${ext}`);
      try {
        await downloadFile(f, dest, job.signal);
        downloaded.push({ item, file: dest, ext });
      } catch (e) {
        failed.push({ name: f.name, error: e instanceof Error ? e.message : String(e) });
        done++;
      }
      job.update({ message: `Downloaded ${downloaded.length}/${items.length}…`, done: Math.floor(done) });
    });

    // Keep the plan's order so sections list files sensibly.
    downloaded.sort((a, b) => items.indexOf(a.item) - items.indexOf(b.item));
    for (const d of downloaded) {
      if (job.signal.aborted) break;
      const f = byId.get(d.item.fileId)!;
      const name = path.extname(f.name).toLowerCase() === d.ext ? f.name : `${f.name}${d.ext}`;
      job.update({ message: `Processing ${f.name}…` });
      try {
        const doc = addDocumentQuiet({
          courseId: course.id,
          sectionId: d.item.section >= 0 ? (sectionIds.get(d.item.section) ?? null) : null,
          role: d.item.role as DocRole,
          filePath: d.file,
          originalName: name,
          source: { type: "drive", fileId: f.id, path: f.path },
          move: true,
        });
        await processDocument(course.id, doc.id);
      } catch (e) {
        failed.push({ name: f.name, error: e instanceof Error ? e.message : String(e) });
      }
      done++;
      job.update({ done });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  job.update({
    message: failed.length ? `Imported with ${failed.length} problem${failed.length > 1 ? "s" : ""}` : "Imported",
  });
  return { courseId: course.id, failed };
}

export { getDoc, saveDoc };
