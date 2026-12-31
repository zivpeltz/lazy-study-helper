// Practising an exam: marking what needs no AI, adding up, and how much help was used. Pure logic.
import type { ExamAnswer, ExamAttempt, ExamInput, ExamItem, ExamMark, HelpRung } from "../types.ts";

/** Least first: each gives away more than the one before. */
export const RUNGS: HelpRung[] = ["nudge", "topic", "material", "step", "idea", "answer"];

export const isAnswered = (a: ExamAnswer | undefined): boolean => Boolean(a?.text?.trim() || a?.picks?.length);

/** "1,200", "1.2e3", "3/4", "0.5 ms" → a number. */
export function readNumber(s: string): number | null {
  const t = s.replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}(\D|$))/g, "$1").replace(/(\d),(\d)/g, "$1.$2");
  const n = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`;
  const m = new RegExp(`(${n})(?:\\s*/\\s*(${n}))?(?:\\s*(?:\\*|x|×|·)\\s*10\\s*\\^?\\s*([-+]?\\d+))?`, "i").exec(t);
  if (!m) return null;
  const v = (Number(m[1]) / (m[2] ? Number(m[2]) : 1)) * 10 ** Number(m[3] ?? 0);
  return Number.isFinite(v) ? v : null;
}

/** The order an "order" question's steps are first shown in: mixed, but the same every time. */
export function shuffled(n: number, seed: string): number[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 13), 1540483477);
    const j = (h >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  // Never hand over the answer.
  return n > 1 && out.every((v, i) => v === i) ? [...out.slice(1), out[0]] : out;
}

/** Whether this input is marked without AI. */
export const marksItself = (input: ExamInput): boolean => input.kind === "choice" || input.kind === "number" || input.kind === "order";

const half = (n: number) => Math.round(n * 2) / 2;

/** Mark a choice, number or ordering. Null when it takes judgement, or there's no answer. */
export function autoMark(item: ExamItem, answer: ExamAnswer | undefined): ExamMark | null {
  if (!isAnswered(answer)) return null;
  const { input } = item;
  let share: number;
  if (input.kind === "choice") {
    const right = input.options.flatMap((o, i) => (o.correct ? [i] : []));
    const picks = answer!.picks ?? [];
    const hits = picks.filter((p) => right.includes(p)).length;
    // Several right answers: each counts, and a wrong pick cancels a right one.
    share = Math.max(0, hits - (picks.length - hits)) / right.length;
  } else if (input.kind === "number") {
    const got = readNumber(answer!.text ?? "");
    const off = got === null ? Infinity : Math.abs(got - input.value);
    share = off <= Math.max(Math.abs(input.value) * 0.01, 1e-12) ? 1 : 0;
  } else if (input.kind === "order") {
    share = (answer!.picks ?? []).every((p, i) => p === i) ? 1 : 0;
  } else return null;
  return { points: half(item.points * share), by: "auto" };
}

/** Points for the guide's items you ticked, as a share of what the question gives. */
export function guideMark(item: ExamItem, ticked: number[]): ExamMark {
  const total = item.guide.reduce((n, g) => n + g.points, 0);
  const got = item.guide.reduce((n, g, i) => n + (ticked.includes(i) ? g.points : 0), 0);
  return { points: total ? half((item.points * got) / total) : 0, by: "self" };
}

export type HelpUsed = "alone" | "nudge" | "material";
/** The most telling help used on a question. */
export function helpUsed(a: ExamAnswer | undefined): HelpUsed {
  const opened = a?.opened ?? [];
  if (opened.some((r) => r === "material" || r === "step" || r === "idea" || r === "answer")) return "material";
  return opened.length ? "nudge" : "alone";
}

export const attemptItems = (items: ExamItem[], attempt: ExamAttempt | null): ExamItem[] => (attempt?.only ? items.filter((i) => attempt.only!.includes(i.id)) : items);

export interface Tally {
  points: number;
  max: number;
}
export function tally(items: ExamItem[], answers: Record<string, ExamAnswer>): Tally {
  const marked = items.filter((i) => answers[i.id]?.mark);
  return { points: marked.reduce((n, i) => n + answers[i.id].mark!.points, 0), max: marked.reduce((n, i) => n + i.points, 0) };
}

/** Marks by topic, weakest first. */
export function byTopic(items: ExamItem[], answers: Record<string, ExamAnswer>): (Tally & { topic: string })[] {
  const topics = new Map<string, ExamItem[]>();
  for (const i of items) if (answers[i.id]?.mark) topics.set(i.topic, [...(topics.get(i.topic) ?? []), i]);
  return [...topics].map(([topic, list]) => ({ topic, ...tally(list, answers) })).sort((a, b) => a.points / (a.max || 1) - b.points / (b.max || 1));
}

/** Worth another go: marked below full, or answered with real help. */
export const toRetry = (items: ExamItem[], answers: Record<string, ExamAnswer>): ExamItem[] =>
  items.filter((i) => {
    const a = answers[i.id];
    return a && ((a.mark && a.mark.points < i.points) || helpUsed(a) === "material");
  });
