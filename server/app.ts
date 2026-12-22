// The HTTP server as a function, so both `npm start` and the desktop app can start it.
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { WEB_DIST } from "./config.ts";
import { settingsRouter } from "./routes/settings.ts";
import { updateRouter } from "./routes/update.ts";
import { studyRouter } from "./routes/study.ts";
import { coursesRouter } from "./routes/courses.ts";
import { jobsRouter } from "./routes/jobs.ts";
import { driveRouter } from "./routes/drive.ts";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "20mb" }));

  app.use("/api/settings", settingsRouter);
  app.use("/api/courses/:courseId", studyRouter);
  app.use("/api/courses", coursesRouter);
  app.use("/api/jobs", jobsRouter);
  app.use("/api/drive", driveRouter);
  app.use("/api/update", updateRouter);
  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

  // The built UI (npm start). In development Vite serves it and proxies /api here.
  if (fs.existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST, { index: false, maxAge: "1h" }));
    // With `root`, only the part after it is checked for dot folders: an AppImage runs from
    // /tmp/.mount_…, and a full path through that folder would be refused as "Not Found".
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile("index.html", { root: WEB_DIST }));
  }

  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error(err);
    if (!res.headersSent) res.status(status).json({ error: err.message || "Something went wrong" });
  });
  return app;
}

/** Listen on localhost only (the server holds your API keys). Port 0 picks a free port. */
export function startServer(port: number): Promise<number> {
  const app = createApp();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, "127.0.0.1");
    server.once("listening", () => resolve((server.address() as AddressInfo).port));
    server.once("error", reject);
  });
}
