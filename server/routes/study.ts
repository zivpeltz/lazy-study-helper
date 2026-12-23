// Course-wide study tools: notes, the course summary, quiz, flashcards, search, past exams,
// and adding a classmate's shared explanations. Mounted at /api/courses/:courseId.
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { h, param } from "./util.ts";
import { paths } from "../config.ts";
import { getCourse, getDoc } from "../store/courses.ts";
import { getNotes, listNotes, setNote } from "../store/notes.ts";
import { getStudy, recordQuiz, resetStudy, reviewCard } from "../store/study.ts";
import { importExplanationsInto } from "../store/share.ts";
import { summaryState, updateSummary } from "../ai/courseSummary.ts";
import { friendlyError } from "../ai/client.ts";
import { quizRound, dueCards } from "../study/quiz.ts";
import { searchCourse, invalidateSearch } from "../study/search.ts";
import { examMap } from "../study/exams.ts";
import type { CardGrade } from "../../shared/types.ts";

export const studyRouter = Router({ mergeParams: true });
const upload = multer({ dest: path.join(paths.tmp(), "uploads"), limits: { fileSize: 500 * 1024 * 1024 } });
const cid = (req: Parameters<typeof param>[0]) => {
  const id = param(req, "courseId");
  getCourse(id); // 404 for an unknown course
  return id;
};

// ---------- notes ----------

studyRouter.get("/notes", h((req, res) => res.json(listNotes(cid(req)))));
studyRouter.get("/docs/:docId/notes", h((req, res) => res.json(getNotes(cid(req), param(req, "docId")))));
studyRouter.put(
  "/docs/:docId/notes/:page",
  h((req, res) => {
    const courseId = cid(req);
    const page = Number(param(req, "page"));
    if (!Number.isInteger(page) || page < 1 || page > getDoc(courseId, param(req, "docId")).pageCount) return res.status(400).json({ error: "Bad slide number" });
    const note = setNote(courseId, param(req, "docId"), page, String(req.body?.text ?? ""));
    invalidateSearch(courseId);
    res.json(note);
  }),
);

// ---------- course summary ----------

studyRouter.get("/summary", h((req, res) => res.json(summaryState(cid(req)))));
studyRouter.post(
  "/summary",
  h(async (req, res) => {
    const courseId = cid(req);
    try {
      await updateSummary(courseId, { rebuild: Boolean(req.body?.rebuild) });
      res.json(summaryState(courseId));
    } catch (err) {
      const e = friendlyError(err);
      res.status(e.status).json({ error: e.message, code: e.code });
    }
  }),
);

// ---------- quiz and flashcards ----------

studyRouter.get(
  "/study/quiz",
  h((req, res) => {
    const q = req.query;
    const scope = { docId: typeof q.docId === "string" && q.docId ? q.docId : undefined, sectionId: typeof q.sectionId === "string" && q.sectionId ? q.sectionId : undefined };
    res.json({ ...quizRound(cid(req), scope, Number(q.n) || 10), records: getStudy(cid(req)).quiz });
  }),
);
studyRouter.post("/study/quiz/:qid", h((req, res) => res.json(recordQuiz(cid(req), param(req, "qid"), Boolean(req.body?.right)))));
studyRouter.get("/study/cards", h((req, res) => res.json(dueCards(cid(req)))));
studyRouter.post(
  "/study/cards/:cardId",
  h((req, res) => {
    const grade = req.body?.grade as CardGrade;
    if (!["again", "hard", "good", "easy"].includes(grade)) return res.status(400).json({ error: "Bad grade" });
    res.json(reviewCard(cid(req), param(req, "cardId"), grade));
  }),
);
studyRouter.post(
  "/study/reset",
  h((req, res) => {
    const what = req.body?.what === "quiz" ? "quiz" : "cards";
    resetStudy(cid(req), what);
    res.json({ ok: true });
  }),
);

// ---------- search and past exams ----------

studyRouter.get("/search", h((req, res) => res.json(searchCourse(cid(req), String(req.query.q ?? "")))));
studyRouter.get("/exams", h((req, res) => res.json(examMap(cid(req)))));

// ---------- a classmate's explanations ----------

studyRouter.post(
  "/import-explanations",
  upload.single("file"),
  h((req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file" });
    try {
      const courseId = cid(req);
      const r = importExplanationsInto(courseId, req.file.path);
      invalidateSearch(courseId);
      res.json(r);
    } finally {
      fs.rm(req.file.path, { force: true }, () => {});
    }
  }),
);
