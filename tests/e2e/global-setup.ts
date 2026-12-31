// Builds the sample course through the API, the way a user would: create, upload, wait, explain slide 3.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { FullConfig } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config.ts";

export const STATE_FILE = path.resolve(".e2e/state.json");
export interface E2EState {
  courseId: string;
  docId: string;
  /** The reader on the explained slide. */
  readerUrl: string;
  /** A reading (the sample textbook chapter), opened in the document view. */
  readingUrl: string;
  /** A second course, for tests that change its dictionary. */
  dictionaryCourseId: string;
  /** Courses with a homework and its solution: one in English, one explained in Hebrew. */
  homework: { courseId: string; docId: string; solutionId: string };
  homeworkHebrew: { courseId: string; docId: string; solutionId: string };
  /** Courses with an exam and its solution. The tests that change an attempt each have their own. */
  exams: Record<"flow" | "help" | "results" | "layout" | "hebrew", { courseId: string; docId: string; solutionId: string }>;
}

const api = `http://localhost:${E2E_PORT}/api`;

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const r = await fetch(api + url, init);
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

export default async function globalSetup(_: FullConfig) {
  const sample = path.resolve(".e2e/sample");
  execFileSync("npx", ["tsx", "scripts/make-sample.ts", sample], { stdio: "ignore" });

  // The AI counts as connected only with a key; with LSH_MOCK_AI=1 the fake model answers anyway.
  await call("PUT", "/settings", { provider: "api", anthropicApiKey: "e2e-fake-key" });

  const course = await call<{ id: string }>("POST", "/courses", { name: "ML" });
  const upload = async (name: string, role: string, courseId = course.id) => {
    const form = new FormData();
    form.set("role", role);
    form.append("files", new Blob([fs.readFileSync(path.join(sample, name))], { type: "application/pdf" }), name);
    const up = await call<{ added: { doc: { id: string }; job: { id: string } }[] }>("POST", `/courses/${courseId}/docs`, form);
    const { doc, job } = up.added[0];
    for (let i = 0; ; i++) {
      const j = await call<{ status: string; error?: string }>("GET", `/jobs/${job.id}`);
      if (j.status === "done") break;
      if (j.status !== "running") throw new Error(`Processing ${name} failed: ${j.status} ${j.error ?? ""}`);
      if (i > 240) throw new Error(`Processing ${name} took over 2 minutes`);
      await new Promise((r) => setTimeout(r, 500));
    }
    return doc;
  };
  const doc = await upload("Lecture 3 - Gradient Descent.pdf", "slides");
  const reading = await upload("Textbook - Chapter 4 Optimization.pdf", "reading");
  await call("POST", `/courses/${course.id}/docs/${doc.id}/explanations/3`, {});

  const dict = await call<{ id: string }>("POST", "/courses", { name: "Dictionary" });
  const dictDoc = await upload("Lecture 3 - Gradient Descent.pdf", "slides", dict.id);
  await call("POST", `/courses/${dict.id}/docs/${dictDoc.id}/explanations/3`, {});

  const withHomework = async (name: string, explanationLanguage: string) => {
    const c = await call<{ id: string }>("POST", "/courses", { name, explanationLanguage });
    await upload("Lecture 3 - Gradient Descent.pdf", "slides", c.id);
    const hw = await upload("HW3.pdf", "homework", c.id);
    const sol = await upload("HW3_sol.pdf", "homework", c.id);
    return { courseId: c.id, docId: hw.id, solutionId: sol.id };
  };

  const withExam = async (name: string, explanationLanguage = "English") => {
    const c = await call<{ id: string }>("POST", "/courses", { name, explanationLanguage });
    await upload("Lecture 3 - Gradient Descent.pdf", "slides", c.id);
    const exam = await upload("Exam 2024.pdf", "exam", c.id);
    const sol = await upload("Exam 2024 solution.pdf", "exam", c.id);
    return { courseId: c.id, docId: exam.id, solutionId: sol.id };
  };

  const state: E2EState = {
    exams: {
      flow: await withExam("Exam flow"),
      help: await withExam("Exam help"),
      results: await withExam("Exam results"),
      layout: await withExam("Exam layout"),
      hebrew: await withExam("Exam in Hebrew", "Hebrew"),
    },
    homework: await withHomework("Homework", "English"),
    homeworkHebrew: await withHomework("Homework in Hebrew", "Hebrew"),
    courseId: course.id,
    docId: doc.id,
    readerUrl: `/c/${course.id}/d/${doc.id}?p=3`,
    readingUrl: `/c/${course.id}/d/${reading.id}`,
    dictionaryCourseId: dict.id,
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}
