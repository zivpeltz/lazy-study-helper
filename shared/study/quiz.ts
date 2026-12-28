// Quiz and flashcards: which questions and cards come next, and what an answer changes.
// Pure logic: the caller loads and saves, and passes in the clock and the random source.
import type { CardState, DocRecord, GlossaryEntry, QuizQuestion, QuizRecord, SlideExplanation } from "../types.ts";

/** A slide deck with its saved explanations, in slide order. */
export interface DeckExplanations {
  doc: DocRecord;
  explanations: SlideExplanation[];
}

/** The "check yourself" questions the explanations already wrote. */
export function quizQuestions(decks: DeckExplanations[], scope: { docId?: string; sectionId?: string } = {}): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const { doc, explanations } of decks) {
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
export function quizRound(all: QuizQuestion[], records: Record<string, QuizRecord>, n: number, random: () => number): { questions: QuizQuestion[]; total: number } {
  const priority = (q: QuizQuestion) => {
    const r = records[q.id];
    if (!r) return 2;
    if (!r.lastRight) return 3;
    return 1 / (1 + r.right);
  };
  const picked = all
    .map((q) => ({ q, key: priority(q) + random() * 0.9 }))
    .sort((a, b) => b.key - a.key)
    .slice(0, Math.max(1, Math.min(50, n)))
    .map((x) => x.q);
  return { questions: picked, total: all.length };
}

/** The question's record after one more answer. */
export function nextQuizRecord(prev: QuizRecord | undefined, right: boolean, now: number): QuizRecord {
  return {
    right: (prev?.right ?? 0) + (right ? 1 : 0),
    wrong: (prev?.wrong ?? 0) + (right ? 0 : 1),
    lastAt: new Date(now).toISOString(),
    lastRight: right,
  };
}

export interface CardItem {
  entry: GlossaryEntry;
  state: CardState | null;
}

export interface DueCards {
  cards: CardItem[];
  due: number;
  fresh: number;
  total: number;
  nextDue: string | null;
}

const NEW_PER_SESSION = 15;

/** Flashcards from the course dictionary: the ones due now, then a few you haven't seen. */
export function dueCards(glossary: GlossaryEntry[], cards: Record<string, CardState>, now: number): DueCards {
  const entries = glossary.filter((e) => e.definition.trim());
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
