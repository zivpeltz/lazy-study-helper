// Practising exams. Mounted at /api/courses/:courseId/docs/:docId/exam.
import { Router } from "express";
import { h, param } from "./util.ts";
import { getDoc } from "../store/courses.ts";
import { saveAnswer, setHelp, startAttempt } from "../store/attempts.ts";
import { examState, markExam, needExam, prepareExam } from "../ai/exam.ts";
import { friendlyError } from "../ai/client.ts";
import { findRunning, startJob } from "../jobs.ts";

export const examRouter = Router({ mergeParams: true });
const ids = (req: Parameters<typeof param>[0]) => [param(req, "courseId"), param(req, "docId")] as const;

examRouter.get("/", h((req, res) => res.json(examState(...ids(req)))));

/** Prepare (or prepare again), in the background. */
examRouter.post(
  "/",
  h((req, res) => {
    const [courseId, docId] = ids(req);
    const doc = getDoc(courseId, docId);
    if (doc.role !== "exam" || doc.status !== "ready") return res.status(400).json({ error: "Only an exam that has finished processing can be prepared" });
    const running = findRunning("prepare-exam", docId);
    if (running) return res.json(running);
    res.json(
      startJob({ type: "prepare-exam", title: `Preparing ${doc.title}`, courseId, docId, total: 1, message: "Reading the exam…" }, async (j) => {
        await prepareExam(courseId, docId, {
          signal: j.signal,
          onProgress: (done, total, message) => j.update({ done, total, message }),
          onCost: (usd) => j.addCost(usd),
        });
        j.update({ done: j.info.total, message: "Exam ready to practise" });
      }),
    );
  }),
);

/** Start over, or only on the questions in `only`. */
examRouter.post("/attempt", h((req, res) => res.json(startAttempt(param(req, "courseId"), needExam(...ids(req)), req.body ?? {}))));
examRouter.patch("/attempt", h((req, res) => res.json(setHelp(param(req, "courseId"), needExam(...ids(req)), req.body?.help))));
examRouter.put("/attempt/:itemId", h((req, res) => res.json(saveAnswer(param(req, "courseId"), needExam(...ids(req)), param(req, "itemId"), req.body ?? {}))));

examRouter.post(
  "/mark",
  h(async (req, res) => {
    try {
      res.json(await markExam(...ids(req), Array.isArray(req.body?.ids) ? req.body.ids : []));
    } catch (err) {
      const e = friendlyError(err);
      res.status(e.status).json({ error: e.message, code: e.code });
    }
  }),
);
