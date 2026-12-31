// Homework summaries: one AI call reads the whole homework (and its solution), finds the
// exercises, picks a layout for each and fills it in. Long homework takes a call for the
// structure, then one per few exercises.
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { paths } from "../config.ts";
import { readJson, writeJson } from "../store/fsutil.ts";
import { getCourse, getDoc, getPages, listDocs } from "../store/courses.ts";
import { invalidateSearch, searchSlides } from "../study/search.ts";
import { splitQuestions } from "../study/exams.ts";
import { pickLayout, solutionFor } from "../../shared/study/homework.ts";
import { aiImage, language } from "./explain.ts";
import { addUsage, callJson, provenance, AiError } from "./client.ts";
import { homeworkSchema, homeworkJsonSchema, homeworkPlanSchema, homeworkPlanJsonSchema, homeworkGroupSchema, homeworkGroupJsonSchema, type homeworkExerciseSchema } from "./schemas.ts";
import { HOMEWORK_SYSTEM } from "./prompts.ts";
import type { DocRecord, HomeworkExercise, HomeworkPlace, HomeworkSlide, HomeworkState, HomeworkSummary, PageInfo, Usage } from "../../shared/types.ts";

type RawExercise = z.infer<typeof homeworkExerciseSchema>;
type Content = Anthropic.Beta.BetaContentBlockParam;

const file = (courseId: string, docId: string) => path.join(paths.ai(courseId, docId), "homework.json");

export function getHomework(courseId: string, docId: string): HomeworkSummary | null {
  return readJson<HomeworkSummary | null>(file(courseId, docId), null);
}

export function homeworkState(courseId: string, docId: string): HomeworkState {
  const doc = getDoc(courseId, docId);
  const summary = getHomework(courseId, docId);
  const solutionId = solutionFor(doc, listDocs(courseId))?.id ?? null;
  // A solution that was only deleted doesn't make its answers wrong.
  const stale = Boolean(summary) && solutionId !== summary!.solutionId && (solutionId !== null || doc.solutionId === null);
  return { summary, solutionId, stale };
}

/** Above either, one answer would likely be cut off: split the work. */
const LONG_PAGES = 9;
const LONG_CHARS = 16_000;
const EXERCISES_PER_CALL = 3;
/** Formulas and scans extract badly as text, so pages go as pictures too, up to this many a call. */
const MAX_IMAGES = 12;
const MAX_SOLUTION_IMAGES = 8;
const IMAGE_TOKENS = 1300;
const MAX_CHARS = 90_000;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const inRange = (pages: PageInfo[], from: number, to: number) => pages.filter((p) => p.index + 1 >= from && p.index + 1 <= to);

function pagesText(pages: PageInfo[], withIds: boolean): string {
  const text = pages
    .map((p) => {
      const n = p.index + 1;
      const body = withIds && p.blocks.length ? p.blocks.map((b) => `[${n}:${b.id}] ${b.text}`).join("\n") : p.text;
      return `--- Page ${n} ---\n${body.trim() || "(no text: see the picture)"}`;
    })
    .join("\n");
  return clip(text, MAX_CHARS);
}

async function pageImages(courseId: string, doc: DocRecord, pages: PageInfo[], max: number, what: string): Promise<Content[]> {
  if (doc.kind !== "pdf") return [];
  const out: Content[] = [];
  for (const p of pages.slice(0, max)) {
    const img = await aiImage(courseId, doc.id, p, IMAGE_TOKENS);
    out.push({ type: "text", text: `${what}, page ${p.index + 1}:` });
    out.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.data } });
  }
  return out;
}

/** Slides that share words with the homework's questions: the only ones the AI may link to. */
function candidateSlides(courseId: string, pages: PageInfo[]): Map<string, HomeworkSlide> {
  const found = new Map<string, HomeworkSlide & { score: number }>();
  for (const q of splitQuestions(pages).slice(0, 40)) {
    for (const h of searchSlides(courseId, q.text.slice(0, 1500), 5)) {
      const key = `${h.docId}:${h.page}`;
      if ((found.get(key)?.score ?? -1) < h.score) found.set(key, { docId: h.docId, docTitle: h.docTitle, page: h.page, title: h.title, score: h.score });
    }
  }
  const best = [...found.values()].sort((a, b) => b.score - a.score).slice(0, 40);
  return new Map(best.map(({ score: _, ...s }, i) => [`S${i + 1}`, s]));
}

const PAD = 0.012;

/** Where something is on the pages, from its first and last text block; the whole page when that's not known. */
export function toPlaces(pages: PageInfo[], page: number, first: string, last: string): HomeworkPlace[] {
  const find = (id: string) => {
    const m = /^\s*\[?(\d+):(b\d+)\]?\s*$/.exec(id);
    const p = m && pages.find((x) => x.index + 1 === Number(m[1]));
    const b = p && p.blocks.find((x) => x.id === m[2]);
    return b ? { page: p.index + 1, top: b.y, bottom: b.y + b.h } : null;
  };
  const whole = (n: number): HomeworkPlace => ({ page: n, top: 0, bottom: 1 });
  const a = find(first);
  const b = find(last) ?? a;
  if (!a || !b) return pages.some((p) => p.index + 1 === page) ? [whole(page)] : [];
  const top = Math.max(0, a.top - PAD);
  const bottom = Math.min(1, b.bottom + PAD);
  if (a.page === b.page) return bottom > top ? [{ page: a.page, top, bottom }] : [whole(a.page)];
  if (b.page < a.page) return [whole(a.page)];
  const out: HomeworkPlace[] = [{ page: a.page, top, bottom: 1 }];
  for (let n = a.page + 1; n < b.page; n++) out.push(whole(n));
  out.push({ page: b.page, top: 0, bottom });
  return out;
}

/** Check one exercise from the AI and settle its layout: one its data can't fill becomes cards. */
export function toExercise(raw: RawExercise, i: number, ctx: { pages: PageInfo[]; slides: Map<string, HomeworkSlide> }): HomeworkExercise {
  const { pages, slides } = ctx;
  const parts = raw.parts
    .filter((p) => p.asked.trim() || p.answer.trim())
    .map((p, n, all) => ({
      label: p.label || String(n + 1),
      asked: p.asked,
      answer: p.answer,
      keyIdea: p.key_idea,
      source: p.source,
      where: toPlaces(pages, p.page || raw.page, p.first_block, p.last_block),
      uses: p.uses.filter((u) => all.slice(0, n).some((q) => q.label === u)),
      takes: p.takes,
      options: p.options,
    }));
  const { proof, blueprint, lab, argument } = raw;
  const label = raw.label || String(i + 1);
  const ex: Omit<HomeworkExercise, "layout"> = {
    id: `ex${i + 1}`,
    label,
    title: raw.title || raw.topic || label,
    topic: raw.topic,
    gist: raw.gist,
    layoutReason: raw.layout_reason,
    where: toPlaces(pages, raw.page, raw.first_block, raw.last_block),
    slides: raw.slide_ids.map((id) => slides.get(id)).filter((s): s is HomeworkSlide => Boolean(s)),
    parts,
    ...(proof?.claim && proof.moves.length ? { proof } : {}),
    ...(blueprint?.built && blueprint.pieces.length
      ? {
          blueprint: {
            built: blueprint.built,
            pieces: blueprint.pieces.map((p) => ({ name: p.name, role: p.role, from: p.takes_from.filter((f) => f !== p.name && blueprint.pieces.some((q) => q.name === f)) })),
            tricky: blueprint.tricky,
            ...(blueprint.code.trim() ? { code: { caption: blueprint.code_caption, language: blueprint.code_language, text: blueprint.code } } : {}),
          },
        }
      : {}),
    ...(lab?.question && lab.result ? { lab } : {}),
    ...(argument?.position ? { argument: { prompt: argument.prompt, position: argument.position, pro: argument.points_for, con: argument.points_against } } : {}),
  };
  const layout = pickLayout(ex, raw.layout);
  return { ...ex, layout, layoutReason: layout === raw.layout ? ex.layoutReason : "" };
}

export interface HomeworkProgress {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, message: string) => void;
  onCost?: (usd: number) => void;
}

export async function summarizeHomework(courseId: string, docId: string, opts: HomeworkProgress = {}): Promise<HomeworkSummary> {
  const course = getCourse(courseId);
  const doc = getDoc(courseId, docId);
  const pages = getPages(courseId, docId);
  if (!pages.length) throw new AiError("This file has no pages to read.", 400);
  const solution = solutionFor(doc, listDocs(courseId));
  const solPages = solution ? getPages(courseId, solution.id) : [];
  const slides = candidateSlides(courseId, pages);
  const section = course.sections.find((s) => s.id === doc.sectionId);

  const head = [
    `<course name="${course.name}"${course.code ? ` code="${course.code}"` : ""}/>`,
    `<candidate_slides>\n${[...slides].map(([id, s]) => `${id}: ${s.docTitle}, slide ${s.page}: ${s.title}`).join("\n") || "None."}\n</candidate_slides>`,
  ].join("\n");
  const homeworkText = (ps: PageInfo[]) => `<homework file="${doc.title}"${section ? ` section="${section.title}"` : ""} pages="${pages.length}">\n${pagesText(ps, true)}\n</homework>`;
  const solutionText = (ps: PageInfo[]) =>
    solution ? `<solution file="${solution.title}">\n${pagesText(ps, false)}\n</solution>` : "<solution>None. The homework file itself may contain answers; if so, those count as the solution.</solution>";

  const request = async (hw: PageInfo[], sol: PageInfo[], ask: string) => ({
    system: HOMEWORK_SYSTEM,
    messages: [
      {
        role: "user" as const,
        content: [
          ...(await pageImages(courseId, doc, hw, MAX_IMAGES, "Homework")),
          ...(solution ? await pageImages(courseId, solution, sol, MAX_SOLUTION_IMAGES, "Solution") : []),
          { type: "text" as const, text: [head, homeworkText(hw), solutionText(sol), "", language(courseId), ask].join("\n") },
        ],
      },
    ],
  });

  let usage: Usage | null = null;
  const spend = (u: Usage) => {
    usage = usage ? addUsage(usage, u) : u;
    opts.onCost?.(u.costUsd);
  };

  type Result = { intro: { title: string; what_happened: string; taught: { idea: string; slide_ids: string[] }[] }; raw: RawExercise[] };
  const inOneCall = async (): Promise<Result> => {
    opts.onProgress?.(0, 1, "Reading the homework…");
    const r = await callJson(homeworkSchema, homeworkJsonSchema, await request(pages, solPages, "Summarize this homework."), opts.signal);
    spend(r.usage);
    return { intro: r.data, raw: r.data.exercises };
  };

  const inSteps = async (): Promise<Result> => {
    opts.onProgress?.(0, 1, "Finding the exercises…");
    const plan = await callJson(homeworkPlanSchema, homeworkPlanJsonSchema, await request(pages, solPages, "This homework is long. For now, only list its exercises and say what it was about; each exercise is summarized afterwards."), opts.signal);
    spend(plan.usage);
    const list = plan.data.exercise_plan;
    const raw: RawExercise[] = [];
    for (let i = 0; i < list.length; i += EXERCISES_PER_CALL) {
      const group = list.slice(i, i + EXERCISES_PER_CALL);
      opts.onProgress?.(i, list.length, `Summarized ${i} of ${list.length} exercises…`);
      const hw = inRange(pages, Math.min(...group.map((g) => g.first_page)), Math.max(...group.map((g) => g.last_page)));
      const known = group.every((g) => g.solution_first_page > 0);
      const sol = known ? inRange(solPages, Math.min(...group.map((g) => g.solution_first_page)), Math.max(...group.map((g) => g.solution_last_page))) : solPages;
      const names = group.map((g) => `- ${g.label}: ${g.title} (pages ${g.first_page}-${g.last_page})`).join("\n");
      const r = await callJson(homeworkGroupSchema, homeworkGroupJsonSchema, await request(hw.length ? hw : pages, sol.length ? sol : solPages, `Summarize only these exercises, in this order:\n${names}`), opts.signal);
      spend(r.usage);
      raw.push(...r.data.exercises);
    }
    return { intro: plan.data, raw };
  };

  const size = pages.reduce((n, p) => n + p.text.length, 0);
  let result: Result;
  if (pages.length > LONG_PAGES || size > LONG_CHARS) result = await inSteps();
  else {
    try {
      result = await inOneCall();
    } catch (err) {
      // Short on paper, long in answers.
      if (!(err instanceof AiError) || err.code !== "max_tokens") throw err;
      result = await inSteps();
    }
  }
  if (opts.signal?.aborted) throw new AiError("Cancelled", 499);
  if (!result.raw.length) throw new AiError("No exercises were found in this file. Is it really a homework?", 422, "no_exercises");

  const u = usage!;
  const summary: HomeworkSummary = {
    docId,
    title: result.intro.title || doc.title,
    whatHappened: result.intro.what_happened,
    taught: result.intro.taught.map((t) => ({ idea: t.idea, slides: t.slide_ids.map((id) => slides.get(id)).filter((s): s is HomeworkSlide => Boolean(s)) })),
    exercises: result.raw.map((r, i) => toExercise(r, i, { pages, slides })),
    solutionId: solution?.id ?? null,
    usage: u,
    generatedBy: provenance((u as Usage).model),
    createdAt: new Date().toISOString(),
  };
  writeJson(file(courseId, docId), summary);
  invalidateSearch(courseId);
  return summary;
}
