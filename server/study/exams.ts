// Past exams: split each one into questions and find the slides that cover each question.
// Keyword matching (BM25) on the slides and their explanations, no AI call.
import { listDocs, getPages } from "../store/courses.ts";
import { solutionOwners } from "../../shared/study/homework.ts";
import { searchSlides } from "./search.ts";
import type { ExamMap, ExamQuestion } from "../../shared/types.ts";

/** "Question 3", "Q3", "שאלה 3", "Problem 3", "תרגיל 3" at the start of a line. */
const NAMED = /^\s*(?:question|q\.?|problem|exercise|שאלה|תרגיל)\s*(?:no\.?\s*|מס['׳]?\s*)?(\d{1,2})\b/i;
/** "3." or "3)" at the start of a line. */
const NUMBERED = /^\s*(\d{1,2})\s*[.)]\s+\S/;

interface Piece {
  n: string;
  page: number;
  text: string;
}

export function splitQuestions(pages: { text: string }[]): Piece[] {
  const lines: { page: number; text: string }[] = [];
  pages.forEach((p, i) => p.text.split("\n").forEach((t) => lines.push({ page: i + 1, text: t })));

  const cut = (re: RegExp, sequential: boolean): Piece[] => {
    const out: Piece[] = [];
    let last = 0;
    for (const l of lines) {
      const m = re.exec(l.text);
      const n = m ? Number(m[1]) : NaN;
      // Numbered lines only count when they continue the count (1, 2, 3…), so a list
      // inside a question isn't taken for new questions.
      const starts = m && (!sequential || n === last + 1);
      if (starts) {
        out.push({ n: String(n), page: l.page, text: l.text });
        last = n;
      } else if (out.length) out[out.length - 1].text += `\n${l.text}`;
    }
    return out;
  };

  let pieces = cut(NAMED, false);
  if (pieces.length < 2) pieces = cut(NUMBERED, true);
  // Neither found a structure: one question per page.
  if (pieces.length < 2) pieces = pages.map((p, i) => ({ n: String(i + 1), page: i + 1, text: p.text }));
  return pieces.filter((p) => p.text.replace(/\s+/g, " ").trim().length >= 20);
}

export function examMap(courseId: string): ExamMap {
  const docs = listDocs(courseId);
  const solutions = solutionOwners(docs);
  const exams = docs.filter((d) => d.role === "exam" && d.status === "ready" && !solutions.has(d.id));
  const deckCount = new Map<string, number>();
  const out: ExamMap["exams"] = [];
  for (const exam of exams) {
    const questions: ExamQuestion[] = splitQuestions(getPages(courseId, exam.id)).map((q) => {
      const text = q.text.replace(/[ \t]+/g, " ").trim();
      const matches = searchSlides(courseId, text.slice(0, 1500), 3).map((m) => ({ docId: m.docId, docTitle: m.docTitle, page: m.page, slideTitle: m.title, score: m.score }));
      for (const id of new Set(matches.map((m) => m.docId))) deckCount.set(id, (deckCount.get(id) ?? 0) + 1);
      return { n: q.n, page: q.page, text: text.length > 1200 ? `${text.slice(0, 1200)}…` : text, matches };
    });
    out.push({ docId: exam.id, title: exam.title, questions });
  }
  const titles = new Map(docs.map((d) => [d.id, d.title]));
  const byDeck = [...deckCount.entries()]
    .map(([docId, questions]) => ({ docId, title: titles.get(docId) ?? "Slides", questions }))
    .sort((a, b) => b.questions - a.questions);
  return { exams: out, byDeck };
}
