import { Router } from "express";
import { h } from "./util.ts";
import { startJob } from "../jobs.ts";
import { scanFolder } from "../drive/gdrive.ts";
import { planWithAi, planHeuristic, runImport, planNewFilesWithAi, importedFileIds, noteDriveCheck } from "../drive/importer.ts";
import { friendlyError } from "../ai/client.ts";
import type { DriveScan, ImportPlan } from "../../shared/types.ts";

export const driveRouter = Router();

driveRouter.post(
  "/scan",
  h((req, res) => {
    const url = String(req.body?.url ?? "");
    const job = startJob({ type: "drive-scan", title: "Reading Google Drive folder" }, async (j) => {
      const scan = await scanFolder(url, (message, count) => j.update({ message, done: count }), j.signal);
      j.update({ message: `Found ${scan.files.filter((f) => f.importable).length} importable files` });
      return scan;
    });
    res.json(job);
  }),
);

driveRouter.post(
  "/plan",
  h(async (req, res) => {
    const scan = req.body?.scan as DriveScan;
    const courseId = req.body?.courseId ? String(req.body.courseId) : null;
    if (!scan?.files) return res.status(400).json({ error: "Missing scan" });
    // A course that already has files from Drive: only what's new, placed like its siblings.
    if (courseId && importedFileIds(courseId).size) {
      noteDriveCheck(courseId, scan);
      const r = await planNewFilesWithAi(courseId, scan);
      return res.json({ ...r, refresh: true });
    }
    try {
      res.json({ plan: await planWithAi(scan), ai: true });
    } catch (err) {
      const e = friendlyError(err);
      if (e.status === 400 && e.message.startsWith("No importable")) throw e;
      res.json({ plan: planHeuristic(scan), ai: false, aiError: e.message });
    }
  }),
);

driveRouter.post(
  "/import",
  h((req, res) => {
    const { scan, plan, courseId } = req.body as { scan: DriveScan; plan: ImportPlan; courseId?: string };
    if (!scan?.files || !plan?.items) return res.status(400).json({ error: "Missing scan or plan" });
    const job = startJob({ type: "drive-import", title: `Importing ${plan.courseName}`, courseId }, (j) => runImport(j, scan, plan, { courseId }));
    res.json(job);
  }),
);
