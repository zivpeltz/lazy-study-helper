import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { h, param } from "./util.ts";
import { paths } from "../config.ts";
import { exists } from "../store/fsutil.ts";
import {
  listCourses,
  getCourse,
  createCourse,
  updateCourse,
  deleteCourse,
  addSection,
  deleteSection,
  saveCourse,
  listDocs,
  getDoc,
  updateDoc,
  deleteDoc,
  getPages,
  getOutline,
  getProgress,
  markViewed,
  countExplained,
  courseSummary,
  docFiles,
} from "../store/courses.ts";
import { addDocument, ensurePageImage, reprocess, ensureChunks, DISPLAY_WIDTH, THUMB_WIDTH } from "../ingest/process.ts";
import { invalidateIndex } from "../retrieval/retrieve.ts";
import {
  explainSlide,
  getExplanation,
  listExplained,
  generateOverview,
  getOverview,
  getChat,
  clearChat,
  chatAboutLecture,
  deckStats,
  getGenProgress,
  translateExplanation,
} from "../ai/explain.ts";
import { getHomework, homeworkState, summarizeHomework } from "../ai/homework.ts";
import { solutionFor } from "../../shared/study/homework.ts";
import { getExam } from "../ai/exam.ts";
import { friendlyError } from "../ai/client.ts";
import { getGlossary, deleteTerm, updateTerm, forgetDoc } from "../store/glossary.ts";
import { termsInOtherLanguage, translateDictionary } from "../ai/terms.ts";
import { startJob, findRunning, pool, cancelJobsFor } from "../jobs.ts";
import type { DocRole, SectionKind, SlideExplanation } from "../../shared/types.ts";
import { expectedLanguage, languageCheck } from "../ai/language.ts";
import { exportCourse, importCourse } from "../store/share.ts";

export const coursesRouter = Router();

// ---- course dictionary ----
coursesRouter.get(
  "/:courseId/glossary",
  h((req, res) => {
    const courseId = param(req, "courseId");
    getCourse(courseId);
    const docs = Object.fromEntries(listDocs(courseId).map((d) => [d.id, d.title]));
    const entries = getGlossary(courseId);
    const other = termsInOtherLanguage(courseId, entries);
    res.json({ entries, docs, language: other.length ? { expected: expectedLanguage(courseId).name, otherIds: other.map((e) => e.id) } : null });
  }),
);
coursesRouter.post(
  "/:courseId/glossary/translate",
  h(async (req, res) => {
    const courseId = param(req, "courseId");
    getCourse(courseId);
    res.json(await translateDictionary(courseId));
  }),
);
coursesRouter.patch(
  "/:courseId/glossary/:termId",
  h((req, res) => {
    const e = updateTerm(param(req, "courseId"), param(req, "termId"), req.body ?? {});
    if (!e) return res.status(404).json({ error: "No such term" });
    res.json(e);
  }),
);
coursesRouter.delete(
  "/:courseId/glossary/:termId",
  h((req, res) => {
    deleteTerm(param(req, "courseId"), param(req, "termId"));
    res.json({ ok: true });
  }),
);

const upload = multer({ dest: path.join(paths.tmp(), "uploads"), limits: { fileSize: 500 * 1024 * 1024 } });
const ROLES: DocRole[] = ["slides", "reading", "homework", "exam", "other"];
const KINDS: SectionKind[] = ["lecture", "tutorial", "week", "topic", "other"];
const IMAGE_WIDTHS = [THUMB_WIDTH, 640, 1200, DISPLAY_WIDTH, 2400];

// ---------- courses ----------

coursesRouter.get("/", h((_req, res) => res.json(listCourses().map(courseSummary))));

coursesRouter.post(
  "/",
  h((req, res) => {
    const b = req.body ?? {};
    res.json(
      createCourse({
        name: String(b.name ?? ""),
        code: b.code,
        description: b.description,
        university: b.university,
        faculty: b.faculty,
        lecturer: b.lecturer,
        term: b.term,
        tags: b.tags,
        hue: b.hue,
        explanationLanguage: b.explanationLanguage,
      }),
    );
  }),
);

coursesRouter.get(
  "/:courseId",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const course = getCourse(courseId);
    const docs = listDocs(courseId);
    const explained: Record<string, number> = {};
    for (const d of docs) if (d.role === "slides") explained[d.id] = countExplained(courseId, d.id);
    const homework: Record<string, { summarized: boolean; solutionId: string | null }> = {};
    const exams: Record<string, { prepared: boolean; solutionId: string | null }> = {};
    for (const d of docs) if (d.role === "exam") exams[d.id] = { prepared: Boolean(getExam(courseId, d.id)), solutionId: solutionFor(d, docs)?.id ?? null };
    for (const d of docs) if (d.role === "homework") homework[d.id] = { summarized: Boolean(getHomework(courseId, d.id)), solutionId: solutionFor(d, docs)?.id ?? null };
    res.json({ course, docs, progress: getProgress(courseId), explained, homework, exams, language: expectedLanguage(courseId), autoLanguage: expectedLanguage(courseId, { ignoreCourse: true }) });
  }),
);

// ---------- sharing: export a course to one file, import one ----------

coursesRouter.get(
  "/:courseId/export",
  h((req, res) => {
    const { name, data } = exportCourse(param(req, "courseId"), {
      chats: req.query.chats === "1",
      notes: req.query.notes === "1",
      explanationsOnly: req.query.explanations === "1",
    });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="course.lshcourse"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(Buffer.from(data));
  }),
);

coursesRouter.post(
  "/import",
  upload.single("file"),
  h((req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file" });
    try {
      res.json(importCourse(req.file.path));
    } finally {
      fs.rm(req.file.path, { force: true }, () => {});
    }
  }),
);

coursesRouter.patch("/:courseId", h((req, res) => res.json(updateCourse(param(req, "courseId"), req.body ?? {}))));

coursesRouter.delete(
  "/:courseId",
  h((req, res) => {
    cancelJobsFor(param(req, "courseId"));
    deleteCourse(param(req, "courseId"));
    res.json({ ok: true });
  }),
);

// ---------- sections ----------

coursesRouter.post(
  "/:courseId/sections",
  h((req, res) => {
    const kind = KINDS.includes(req.body?.kind) ? req.body.kind : "lecture";
    res.json(addSection(param(req, "courseId"), String(req.body?.title ?? ""), kind));
  }),
);

coursesRouter.patch(
  "/:courseId/sections/:sectionId",
  h((req, res) => {
    const c = getCourse(param(req, "courseId"));
    const s = c.sections.find((x) => x.id === param(req, "sectionId"));
    if (!s) return res.status(404).json({ error: "Section not found" });
    if (typeof req.body?.title === "string" && req.body.title.trim()) s.title = req.body.title.trim();
    if (KINDS.includes(req.body?.kind)) s.kind = req.body.kind;
    if (typeof req.body?.index === "number") {
      c.sections = c.sections.filter((x) => x.id !== s.id);
      c.sections.splice(Math.max(0, Math.min(c.sections.length, req.body.index)), 0, s);
    }
    res.json(saveCourse(c));
  }),
);

coursesRouter.delete(
  "/:courseId/sections/:sectionId",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const gone = listDocs(courseId).filter((d) => d.sectionId === param(req, "sectionId"));
    for (const d of gone) cancelJobsFor(courseId, d.id);
    deleteSection(courseId, param(req, "sectionId"));
    for (const d of gone) forgetDoc(courseId, d.id);
    invalidateIndex(courseId);
    res.json({ ok: true });
  }),
);

// ---------- documents ----------

coursesRouter.post(
  "/:courseId/docs",
  upload.array("files", 100),
  h((req, res) => {
    const courseId = param(req, "courseId");
    getCourse(courseId);
    const files = (req.files as Express.Multer.File[]) ?? [];
    const sectionId = typeof req.body.sectionId === "string" && req.body.sectionId ? req.body.sectionId : null;
    const role: DocRole = ROLES.includes(req.body.role) ? req.body.role : "slides";
    const out = [];
    const errors: { name: string; error: string }[] = [];
    for (const f of files) {
      // multer decodes names as latin1; restore UTF-8 (Hebrew file names etc.)
      const name = Buffer.from(f.originalname, "latin1").toString("utf8");
      try {
        out.push(addDocument({ courseId, sectionId, role, filePath: f.path, originalName: name, move: true }));
      } catch (e) {
        errors.push({ name, error: e instanceof Error ? e.message : String(e) });
        fs.rmSync(f.path, { force: true });
      }
    }
    res.json({ added: out, errors });
  }),
);

coursesRouter.get(
  "/:courseId/docs/:docId",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const doc = getDoc(courseId, docId);
    res.json({ doc, pages: getPages(courseId, docId), outline: getOutline(courseId, docId), progress: getProgress(courseId)[docId] ?? null });
  }),
);

coursesRouter.patch(
  "/:courseId/docs/:docId",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const b = req.body ?? {};
    const patch: Record<string, unknown> = {};
    if (typeof b.title === "string" && b.title.trim()) patch.title = b.title.trim();
    if (ROLES.includes(b.role)) patch.role = b.role;
    if (b.sectionId === null || typeof b.sectionId === "string") patch.sectionId = b.sectionId || null;
    if (typeof b.order === "number") patch.order = b.order;
    if (b.solutionId === null) patch.solutionId = null;
    else if (typeof b.solutionId === "string") {
      if (b.solutionId === docId || !listDocs(courseId).some((d) => d.id === b.solutionId)) return res.status(400).json({ error: "No such solution file" });
      patch.solutionId = b.solutionId;
    }
    const doc = updateDoc(courseId, docId, patch);
    if (doc.role !== "slides" && doc.status === "ready" && doc.kind === "pdf") ensureChunks(courseId, docId);
    invalidateIndex(courseId);
    res.json(doc);
  }),
);

coursesRouter.delete(
  "/:courseId/docs/:docId",
  h((req, res) => {
    cancelJobsFor(param(req, "courseId"), param(req, "docId"));
    deleteDoc(param(req, "courseId"), param(req, "docId"));
    forgetDoc(param(req, "courseId"), param(req, "docId"));
    invalidateIndex(param(req, "courseId"));
    res.json({ ok: true });
  }),
);

coursesRouter.post("/:courseId/docs/:docId/reprocess", h((req, res) => res.json(reprocess(param(req, "courseId"), param(req, "docId")))));

coursesRouter.get(
  "/:courseId/docs/:docId/pages/:page.jpg",
  h(async (req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const page = Number(param(req, "page"));
    if (!Number.isInteger(page) || page < 1) return res.status(404).end();
    const want = Number(req.query.w ?? DISPLAY_WIDTH);
    const width = IMAGE_WIDTHS.reduce((best, w) => (Math.abs(w - want) < Math.abs(best - want) ? w : best), DISPLAY_WIDTH);
    const doc = getDoc(courseId, docId);
    if (doc.kind !== "pdf" || doc.status !== "ready") return res.status(404).end();
    const file = await ensurePageImage(courseId, docId, page, width);
    // maxAge via sendFile: only successful responses get cached, never an error.
    res.sendFile(file, { dotfiles: "allow", maxAge: 86_400_000, cacheControl: true }); // the library lives in ~/.lazy-study-helper
  }),
);

coursesRouter.get(
  "/:courseId/docs/:docId/file",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const doc = getDoc(courseId, param(req, "docId"));
    const f = docFiles(courseId, doc.id);
    const file = exists(f.pdf) ? f.pdf : f.original(doc.ext);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(doc.title + path.extname(file))}`);
    res.sendFile(file, { dotfiles: "allow" }); // the library lives in ~/.lazy-study-helper
  }),
);

coursesRouter.post(
  "/:courseId/docs/:docId/progress",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const doc = getDoc(courseId, param(req, "docId"));
    const page = Number(req.body?.page);
    if (!Number.isInteger(page) || page < 1 || page > doc.pageCount) return res.status(400).json({ error: "Bad slide number" });
    res.json(markViewed(courseId, doc.id, page));
  }),
);

// ---------- AI: overview, explanations, chat ----------

/** Mark an explanation that's in another language than the course's. */
function withLanguage(courseId: string, exp: SlideExplanation | null): SlideExplanation | null {
  if (!exp) return null;
  let language = null;
  try {
    language = languageCheck(courseId, [exp.slideTitle, exp.tldr, exp.explanation]);
  } catch {
    /* never fail a read over this */
  }
  return { ...exp, language };
}

const aiErr = (res: import("express").Response, err: unknown) => {
  const e = friendlyError(err);
  res.status(e.status).json({ error: e.message, code: e.code });
};

coursesRouter.get(
  "/:courseId/docs/:docId/overview",
  h((req, res) => {
    // null (not 404) when there is none yet: it's an expected state, not an error.
    res.json(getOverview(param(req, "courseId"), param(req, "docId")));
  }),
);

coursesRouter.post(
  "/:courseId/docs/:docId/overview",
  h(async (req, res) => {
    try {
      res.json(await generateOverview(param(req, "courseId"), param(req, "docId"), { force: Boolean(req.body?.force) }));
    } catch (err) {
      aiErr(res, err);
    }
  }),
);

coursesRouter.get("/:courseId/docs/:docId/homework", h((req, res) => res.json(homeworkState(param(req, "courseId"), param(req, "docId")))));

coursesRouter.post(
  "/:courseId/docs/:docId/homework",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const doc = getDoc(courseId, docId);
    if (doc.role !== "homework" || doc.status !== "ready") return res.status(400).json({ error: "Only homework that has finished processing can be summarized" });
    const running = findRunning("summarize-homework", docId);
    if (running) return res.json(running);
    res.json(
      startJob({ type: "summarize-homework", title: `Summarizing ${doc.title}`, courseId, docId, total: 1, message: "Reading the homework…" }, async (j) => {
        await summarizeHomework(courseId, docId, {
          signal: j.signal,
          onProgress: (done, total, message) => j.update({ done, total, message }),
          onCost: (usd) => j.addCost(usd),
        });
        j.update({ done: j.info.total, message: "Homework summarized" });
      }),
    );
  }),
);

coursesRouter.get(
  "/:courseId/docs/:docId/explanations",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    res.json({ items: listExplained(courseId, docId), stats: deckStats(courseId, docId), job: findRunning("explain-deck", docId) ?? null });
  }),
);

coursesRouter.get(
  "/:courseId/docs/:docId/explanations/:page",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const page = Number(param(req, "page"));
    res.json(withLanguage(courseId, getExplanation(courseId, docId, page)));
  }),
);

/** Translate a saved explanation into the course's language. */
coursesRouter.post(
  "/:courseId/docs/:docId/explanations/:page/translate",
  h(async (req, res) => {
    const courseId = param(req, "courseId");
    try {
      res.json(withLanguage(courseId, await translateExplanation(courseId, param(req, "docId"), Number(param(req, "page")))));
    } catch (err) {
      aiErr(res, err);
    }
  }),
);

/** How far along a slide explanation is (null when nothing is running for it). */
coursesRouter.get(
  "/:courseId/docs/:docId/explanations/:page/progress",
  h((req, res) => {
    res.json(getGenProgress(param(req, "courseId"), param(req, "docId"), Number(param(req, "page"))));
  }),
);

coursesRouter.post(
  "/:courseId/docs/:docId/explanations/:page",
  h(async (req, res) => {
    try {
      res.json(await explainSlide(param(req, "courseId"), param(req, "docId"), Number(param(req, "page")), { force: Boolean(req.body?.force) }));
    } catch (err) {
      aiErr(res, err);
    }
  }),
);

coursesRouter.post(
  "/:courseId/docs/:docId/explain-all",
  h((req, res) => {
    const courseId = param(req, "courseId");
    const docId = param(req, "docId");
    const running = findRunning("explain-deck", docId);
    if (running) return res.json(running);
    const doc = getDoc(courseId, docId);
    const done = new Set(listExplained(courseId, docId).map((e) => e.page));
    const todo = Array.from({ length: doc.pageCount }, (_, i) => i + 1).filter((p) => !done.has(p));
    const job = startJob(
      { type: "explain-deck", title: `Explaining ${doc.title}`, courseId, docId, total: todo.length, message: "Reading the whole lecture first…" },
      async (j) => {
        const before = getOverview(courseId, docId);
        // Overviews from before skip/sequence marking: re-read the lecture once, which saves
        // far more than it costs when many slides are still to explain.
        // Same for overviews from before core marking, once enough slides are left to pay for it
        // (without it every slide is explained at full effort).
        const refresh = Boolean(before && ((before.sequences === undefined && todo.length >= 5) || (before.core === undefined && todo.length >= 10)));
        const ov = await generateOverview(courseId, docId, { signal: j.signal, force: refresh });
        if (!before || refresh) j.addCost(ov.usage.costUsd);
        let finished = 0;
        let failures = 0;
        let fatal: Error | null = null;
        const explainOne = async (page: number) => {
          if (fatal) return;
          try {
            const e = await explainSlide(courseId, docId, page, { signal: j.signal });
            j.addCost(e.usage.costUsd);
          } catch (err) {
            const fe = friendlyError(err);
            if ([401, 402, 403].includes(fe.status) || fe.code === "model" || fe.code === "usage_limit") fatal = fe;
            failures++;
          }
          finished++;
          j.update({ done: finished, message: `Explained ${finished} of ${todo.length}${failures ? ` (${failures} failed)` : ""}` });
        };
        // One real slide first, alone: it writes the prompt cache that the parallel calls then read.
        const warm = todo.find((p) => !ov.skippable?.includes(p));
        if (warm !== undefined) await explainOne(warm);
        await pool(todo.filter((p) => p !== warm), 3, j.signal, explainOne);
        if (fatal) throw fatal;
        j.update({ message: failures ? `Done, ${failures} slide(s) failed: open them to retry` : "All slides explained" });
      },
    );
    res.json(job);
  }),
);

coursesRouter.get(
  "/:courseId/docs/:docId/chat",
  h((req, res) => res.json(getChat(param(req, "courseId"), param(req, "docId")))),
);

coursesRouter.delete(
  "/:courseId/docs/:docId/chat",
  h((req, res) => {
    clearChat(param(req, "courseId"), param(req, "docId"));
    res.json({ ok: true });
  }),
);

/** Ask about the lecture, from the slide in `page`. Streams the answer as server-sent events:
 * {delta} chunks, then {done} or {error}. */
coursesRouter.post(
  "/:courseId/docs/:docId/chat",
  h(async (req, res) => {
    const question = String(req.body?.question ?? "").trim();
    const page = Number(req.body?.page);
    if (!question) return res.status(400).json({ error: "Empty question" });
    if (!Number.isInteger(page) || page < 1) return res.status(400).json({ error: "Which slide is this about?" });
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    const ctrl = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) ctrl.abort();
    });
    const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    try {
      const msg = await chatAboutLecture(
        param(req, "courseId"),
        param(req, "docId"),
        page,
        question,
        (delta) => send({ delta }),
        ctrl.signal,
      );
      send({ done: true, message: msg });
    } catch (err) {
      send({ error: friendlyError(err).message });
    }
    res.end();
  }),
);
