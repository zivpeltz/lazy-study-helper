import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { PORT, WEB_DIST, DATA_DIR } from "./config.ts";
import { settingsRouter } from "./routes/settings.ts";
import { coursesRouter } from "./routes/courses.ts";
import { jobsRouter } from "./routes/jobs.ts";
import { driveRouter } from "./routes/drive.ts";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "20mb" }));

app.use("/api/settings", settingsRouter);
app.use("/api/courses", coursesRouter);
app.use("/api/jobs", jobsRouter);
app.use("/api/drive", driveRouter);
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

// The built UI (npm start). In development Vite serves it and proxies /api here.
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, "index.html")));
}

app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  if (!res.headersSent) res.status(status).json({ error: err.message || "Something went wrong" });
});

// Bind to localhost only: the server holds your API key.
app.listen(PORT, "127.0.0.1", async () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  📚 Lazy Study Helper running at ${url}\n     data: ${DATA_DIR}\n`);
  if (process.argv.includes("--open")) {
    const { default: open } = await import("open");
    open(url).catch(() => {});
  }
});
