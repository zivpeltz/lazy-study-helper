// Flashcard scheduling, shared so the UI can show when each answer brings a card back.
import type { CardGrade, CardState } from "./types.ts";

const DAY = 86_400_000;

/** SM-2 style scheduling: "again" comes back in 10 minutes, the rest in days that grow with each success. */
export function nextCardState(prev: CardState | undefined, grade: CardGrade, now = Date.now()): CardState {
  const c: CardState = prev ? { ...prev } : { interval: 0, ease: 2.5, reps: 0, lapses: 0, due: "", lastAt: "" };
  if (grade === "again") {
    c.lapses++;
    c.reps = 0;
    c.interval = 0;
    c.ease = Math.max(1.3, c.ease - 0.2);
  } else {
    if (grade === "hard") {
      c.interval = Math.max(1, c.reps === 0 ? 1 : c.interval * 1.2);
      c.ease = Math.max(1.3, c.ease - 0.15);
    } else if (grade === "good") {
      c.interval = c.reps === 0 ? 1 : c.reps === 1 ? 3 : c.interval * c.ease;
    } else {
      c.interval = c.reps === 0 ? 3 : Math.max(4, c.interval * c.ease * 1.3);
      c.ease += 0.15;
    }
    c.reps++;
    c.interval = Math.min(365, Math.round(c.interval * 10) / 10);
  }
  c.lastAt = new Date(now).toISOString();
  c.due = new Date(now + (grade === "again" ? 10 * 60_000 : c.interval * DAY)).toISOString();
  return c;
}


/** "10m", "3d", "2mo": how long until the card comes back after this answer. */
export function intervalLabel(prev: CardState | null | undefined, grade: CardGrade): string {
  const next = nextCardState(prev ?? undefined, grade, 0);
  const ms = Date.parse(next.due);
  if (ms < DAY) return `${Math.round(ms / 60_000)}m`;
  const days = ms / DAY;
  if (days < 30) return `${Math.round(days)}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${Math.round(days / 365)}y`;
}
