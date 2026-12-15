import fs from "node:fs";
import path from "node:path";
import { paths } from "../config.ts";
import { callJson } from "../ai/client.ts";
import { DRIVE_SYSTEM } from "../ai/prompts.ts";
import { drivePlanSchema, drivePlanJsonSchema } from "../ai/schemas.ts";
import { createCourse, addSection, getCourse, saveDoc, getDoc, saveCourse } from "../store/courses.ts";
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

/** No-AI fallback: one section per folder, roles guessed from names. */
export function planHeuristic(scan: DriveScan): ImportPlan {
  const files = scan.files.filter((f) => f.importable);
  const folders = [...new Set(files.map((f) => f.path).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const sections = folders.map((p) => ({ title: p.split("/").pop()!, kind: "lecture" as SectionKind }));
  // Guess from the file name first, then from its folder names ("Lecture slides", "מצגות הרצאה", "תרגילי בית"…).
  const guess = (name: string, folder: string): DocRole => {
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
  };
  return {
    courseName: scan.rootName,
    sections,
    items: files.map((f) => ({ fileId: f.id, name: f.name, path: f.path, section: f.path ? folders.indexOf(f.path) : -1, role: guess(f.name, f.path) })),
    notes: "Organised by folder (AI planning was unavailable). Review the sections and roles before importing.",
  };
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
  plan.sections.forEach((s, i) => {
    if (usedSections.has(i)) sectionIds.set(i, addSection(course.id, s.title, s.kind).id);
  });
  if (!target.courseId) saveCourse({ ...getCourse(course.id) });

  const byId = new Map(scan.files.map((f) => [f.id, f]));
  const items = plan.items.filter((i) => i.role !== "skip" && byId.has(i.fileId));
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
