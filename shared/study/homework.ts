// Homework summaries: which file holds a homework's solution, and which layouts an exercise's
// data can fill. Pure logic, shared by the server and the web UI.
import type { DocRecord, HomeworkExercise, HomeworkLayout, HomeworkPart } from "../types.ts";

export const LAYOUTS: HomeworkLayout[] = ["cards", "staircase", "proof", "blueprint", "sheet", "lab", "argument", "spec"];

/** The layouts this exercise has the data for. Cards always works. */
export function layoutsFor(ex: Omit<HomeworkExercise, "layout">): HomeworkLayout[] {
  const fits: Record<HomeworkLayout, boolean> = {
    cards: true,
    staircase: ex.parts.length >= 2,
    proof: Boolean(ex.proof?.claim && ex.proof.moves.length),
    blueprint: Boolean(ex.blueprint?.built && ex.blueprint.pieces.length),
    // Options for every part, each with a right one: otherwise some rows would have nothing to mark.
    sheet: ex.parts.length > 0 && ex.parts.every((p) => p.options.length >= 2 && p.options.some((o) => o.correct)),
    lab: Boolean(ex.lab?.question && ex.lab.result),
    argument: Boolean(ex.argument?.position && ex.argument.pro.length + ex.argument.con.length > 0),
    spec: Boolean(ex.spec?.requirements.length),
  };
  return LAYOUTS.filter((l) => fits[l]);
}

export const pickLayout = (ex: Omit<HomeworkExercise, "layout">, wanted: string): HomeworkLayout => layoutsFor(ex).find((l) => l === wanted) ?? "cards";

/** How far along each item is in a chain of "uses": 0 for one that uses nothing. Only earlier
 *  items count, so a circle in the data can't loop. */
function depths(items: { name: string; uses: string[] }[]): number[] {
  const out: number[] = [];
  items.forEach((it, i) => {
    let d = 0;
    for (let j = 0; j < i; j++) if (it.uses.includes(items[j].name)) d = Math.max(d, out[j] + 1);
    out.push(d);
  });
  return out;
}

export const partDepths = (parts: HomeworkPart[]) => depths(parts.map((p) => ({ name: p.label, uses: p.uses })));

/** Blueprint pieces in columns, in the order the data flows. */
export function pieceColumns<P extends { name: string; from: string[] }>(pieces: P[]): P[][] {
  // Put pieces after the ones they take from, so the order the AI listed them in doesn't matter.
  const left = [...pieces];
  const sorted: P[] = [];
  while (left.length) {
    const i = left.findIndex((p) => !left.some((q) => q !== p && p.from.includes(q.name)));
    sorted.push(...left.splice(Math.max(0, i), 1));
  }
  const d = depths(sorted.map((p) => ({ name: p.name, uses: p.from })));
  const cols: P[][] = [];
  sorted.forEach((p, i) => (cols[d[i]] ??= []).push(p));
  return cols;
}

// ---------- pairing a homework with its solution ----------

const SOLUTION = /^(sols?|solns?|solutions?|solved|answers?|פתרון|פתרונות|הפתרון|פתרונ|פתור|פתורה|תשובות)$/;
const FILLER = /^(hw|homework|assignment|exercise|exercises|ex|problem|set|ps|sheet|the|to|for|of|and|with|key|official|final|תרגיל|תרגילי|בית|שיעורי|מטלה|שב|גיליון|של|עם|רשמי)$/;

/** "HW3_sol.pdf" → ["hw", "3", "sol"] */
function words(name: string): string[] {
  return name
    .replace(/\.(pdf|docx?|pptx?|txt|md|odt|rtf)$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/["'׳״]/g, "")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/(\d)(\p{L})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export const isSolutionName = (name: string): boolean => words(name).some((w) => SOLUTION.test(w));

function signature(name: string): { number: string | null; year: string | undefined; rest: string[] } {
  const ws = words(name).filter((w) => !SOLUTION.test(w) && !FILLER.test(w));
  const numbers = ws.filter((w) => /^\d+$/.test(w) && !/^(19|20)\d\d$/.test(w)).map((n) => String(Number(n)));
  return { number: numbers[0] ?? null, year: ws.find((w) => /^(19|20)\d\d$/.test(w)), rest: ws.filter((w) => !/^\d+$/.test(w)) };
}

/** The file that looks like the solution of this homework or exam: the same number, marked as a solution. */
export function guessSolution(homework: DocRecord, docs: DocRecord[]): DocRecord | null {
  if (isSolutionName(homework.title)) return null;
  const hw = signature(homework.title);
  let best: { doc: DocRecord; score: number } | null = null;
  for (const doc of docs) {
    if (doc.id === homework.id || doc.role === "slides" || (doc.role === "exam") !== (homework.role === "exam") || doc.status !== "ready" || !isSolutionName(doc.title)) continue;
    const s = signature(doc.title);
    if (s.number !== hw.number || (s.year && hw.year && s.year !== hw.year)) continue;
    const shared = s.rest.filter((w) => hw.rest.includes(w)).length;
    const sameName = s.rest.length === hw.rest.length && shared === s.rest.length;
    const sameSection = doc.sectionId === homework.sectionId;
    // Without a number to go by, or from another section, the rest of the name has to match.
    if (!sameName && (!sameSection || hw.number === null)) continue;
    const score = (sameSection ? 4 : 0) + (sameName ? 2 : 0) + (doc.role === "homework" ? 1 : 0) + shared * 0.1;
    if (!best || score > best.score) best = { doc, score };
  }
  return best?.doc ?? null;
}

/** The solution in use: the user's choice, else the one matched by name. */
export function solutionFor(homework: DocRecord, docs: DocRecord[]): DocRecord | null {
  if (homework.solutionId === null) return null;
  const chosen = homework.solutionId && docs.find((d) => d.id === homework.solutionId && d.id !== homework.id && d.status === "ready");
  return chosen || guessSolution(homework, docs);
}

/** Each solution file and the homework or exam it belongs to. */
export function solutionOwners(docs: DocRecord[]): Map<string, DocRecord> {
  const out = new Map<string, DocRecord>();
  for (const d of docs) {
    if ((d.role !== "homework" && d.role !== "exam") || d.status !== "ready") continue;
    const s = solutionFor(d, docs);
    if (s && !out.has(s.id)) out.set(s.id, d);
  }
  return out;
}
