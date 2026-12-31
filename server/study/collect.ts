// Read every saved explanation of a course, for the quiz, search, exam map and summary.
import fs from "node:fs";
import path from "node:path";
import { paths } from "../config.ts";
import { readJson } from "../store/fsutil.ts";
import { listDocs } from "../store/courses.ts";
import type { DeckExplanations } from "../../shared/study/quiz.ts";
import type { DocRecord, HomeworkSummary, SlideExplanation } from "../../shared/types.ts";

export function slideDecks(courseId: string): DocRecord[] {
  return listDocs(courseId).filter((d) => d.role === "slides" && d.status === "ready");
}

export function deckExplanations(courseId: string, doc: DocRecord): SlideExplanation[] {
  const dir = paths.ai(courseId, doc.id);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^slide-\d+\.json$/.test(f))
    .map((f) => readJson<SlideExplanation | null>(path.join(dir, f), null))
    .filter((e): e is SlideExplanation => Boolean(e))
    .sort((a, b) => a.page - b.page);
}

export function allExplanations(courseId: string): DeckExplanations[] {
  return slideDecks(courseId).map((doc) => ({ doc, explanations: deckExplanations(courseId, doc) }));
}

export function homeworkSummaries(courseId: string): { doc: DocRecord; summary: HomeworkSummary }[] {
  return listDocs(courseId)
    .filter((d) => d.role === "homework" && d.status === "ready")
    .map((doc) => ({ doc, summary: readJson<HomeworkSummary | null>(path.join(paths.ai(courseId, doc.id), "homework.json"), null) }))
    .filter((x): x is { doc: DocRecord; summary: HomeworkSummary } => Boolean(x.summary));
}
