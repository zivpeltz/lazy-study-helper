import { Router } from "express";
import { h, param } from "./util.ts";
import { listJobs, cancelJob, getJob } from "../jobs.ts";

export const jobsRouter = Router();

jobsRouter.get(
  "/",
  h((req, res) => {
    res.json(
      listJobs({
        courseId: typeof req.query.courseId === "string" ? req.query.courseId : undefined,
        activeOnly: req.query.active === "1",
      }),
    );
  }),
);

jobsRouter.get(
  "/:id",
  h((req, res) => {
    const j = getJob(param(req, "id"));
    if (!j) return res.status(404).json({ error: "Job not found" });
    res.json(j);
  }),
);

jobsRouter.post("/:id/cancel", h((req, res) => res.json({ ok: cancelJob(param(req, "id")) })));
