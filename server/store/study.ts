// Flashcard and quiz progress. Private, like reading progress: never exported.
import path from "node:path";
import { paths } from "../config.ts";
import { readJson, writeJson } from "./fsutil.ts";
import { nextCardState } from "../../shared/srs.ts";
import type { CardGrade, CardState, QuizRecord, StudyState } from "../../shared/types.ts";

const file = (courseId: string) => path.join(paths.course(courseId), "study.json");

export function getStudy(courseId: string): StudyState {
  const s = readJson<Partial<StudyState>>(file(courseId), {});
  return { cards: s.cards ?? {}, quiz: s.quiz ?? {} };
}

export function reviewCard(courseId: string, cardId: string, grade: CardGrade): CardState {
  const s = getStudy(courseId);
  s.cards[cardId] = nextCardState(s.cards[cardId], grade);
  writeJson(file(courseId), s);
  return s.cards[cardId];
}

export function recordQuiz(courseId: string, questionId: string, right: boolean): QuizRecord {
  const s = getStudy(courseId);
  const r = s.quiz[questionId] ?? { right: 0, wrong: 0, lastAt: "", lastRight: false };
  if (right) r.right++;
  else r.wrong++;
  r.lastRight = right;
  r.lastAt = new Date().toISOString();
  s.quiz[questionId] = r;
  writeJson(file(courseId), s);
  return r;
}

export function resetStudy(courseId: string, what: "cards" | "quiz"): void {
  const s = getStudy(courseId);
  s[what] = {};
  writeJson(file(courseId), s);
}
