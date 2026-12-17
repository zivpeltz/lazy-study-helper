// Quiz: the "check yourself" questions the explanations already wrote. No AI call.
import { getStudy } from "../store/study.ts";
import { getGlossary } from "../store/glossary.ts";
import { allExplanations } from "./collect.ts";
import type { CardState, GlossaryEntry, QuizQuestion } from "../../shared/types.ts";

export function quizQuestions(courseId: string, scope: { docId?: string; sectionId?: string } = {}): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const { doc, explanations } of allExplanations(courseId)) {
    if (scope.docId && doc.id !== scope.docId) continue;
    if (scope.sectionId && doc.sectionId !== scope.sectionId) continue;
    for (const e of explanations) {
      if (!e.checkYourself?.question?.trim()) continue;
      out.push({
        id: `${doc.id}:${e.page}`,
        docId: doc.id,
        docTitle: doc.title,
        sectionId: doc.sectionId,
        page: e.page,
        slideTitle: e.slideTitle,
        question: e.checkYourself.question,
        answer: e.checkYourself.answer,
      });
    }
  }
  return out;
}

/** A round of questions: ones you missed last time first, then new ones, then the rest. */
export function quizRound(courseId: string, scope: { docId?: string; sectionId?: string }, n: number): { questions: QuizQuestion[]; total: number } {
  const all = quizQuestions(courseId, scope);
  const { quiz } = getStudy(courseId);
  const priority = (q: QuizQuestion) => {
    const r = quiz[q.id];
    if (!r) return 2;
    if (!r.lastRight) return 3;
    return 1 / (1 + r.right);
  };
  const picked = all
    .map((q) => ({ q, key: priority(q) + Math.random() * 0.9 }))
    .sort((a, b) => b.key - a.key)
    .slice(0, Math.max(1, Math.min(50, n)))
    .map((x) => x.q);
  return { questions: picked, total: all.length };
}

export interface CardItem {
  entry: GlossaryEntry;
  state: CardState | null;
}

const NEW_PER_SESSION = 15;

/** Flashcards from the course dictionary: the ones due now, then a few you haven't seen. */
export function dueCards(courseId: string): { cards: CardItem[]; due: number; fresh: number; total: number; nextDue: string | null } {
  const entries = getGlossary(courseId).filter((e) => e.definition.trim());
  const { cards } = getStudy(courseId);
  const now = Date.now();
  const due: CardItem[] = [];
  const fresh: CardItem[] = [];
  let nextDue: string | null = null;
  for (const entry of entries) {
    const state = cards[entry.id] ?? null;
    if (!state) fresh.push({ entry, state });
    else if (Date.parse(state.due) <= now) due.push({ entry, state });
    else if (!nextDue || state.due < nextDue) nextDue = state.due;
  }
  due.sort((a, b) => a.state!.due.localeCompare(b.state!.due));
  return { cards: [...due, ...fresh.slice(0, NEW_PER_SESSION)], due: due.length, fresh: fresh.length, total: entries.length, nextDue };
}
