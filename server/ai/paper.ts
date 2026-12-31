// Reading a homework or an exam: its text, pictures, solution and candidate slides go to the AI
// in one call, or for a long one in a call for the structure and then a few questions at a time.
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { getCourse, getDoc, getPages, listDocs } from "../store/courses.ts";
import { searchSlides } from "../study/search.ts";
import { splitQuestions } from "../study/exams.ts";
import { solutionFor } from "../../shared/study/homework.ts";
import { BLOCK_TYPES, blocksGuide } from "../../shared/blocks/index.ts";
import { aiImage, language } from "./explain.ts";
import { addUsage, callJson, AiError } from "./client.ts";
import type { DocRecord, HomeworkPlace, HomeworkSlide, PageInfo, Usage } from "../../shared/types.ts";

type Content = Anthropic.Beta.BetaContentBlockParam;

/** Above either, one answer would likely be cut off: split the work. */
const LONG_PAGES = 9;
const LONG_CHARS = 16_000;
const PER_CALL = 3;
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

/** Slides that share words with the questions: the only ones the AI may link to. */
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

export interface PaperProgress {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, message: string) => void;
  onCost?: (usd: number) => void;
}

interface PlanEntry {
  label: string;
  title: string;
  first_page: number;
  last_page: number;
  solution_first_page: number;
  solution_last_page: number;
  block_types: string[];
}
interface Format<T> {
  schema: z.ZodType<T>;
  json: Record<string, unknown>;
}
export interface PaperFormat<Intro, Item> {
  what: "homework" | "exam";
  system: string;
  /** Everything at once, for one of ordinary length. */
  whole: (blockTypes: readonly string[]) => Format<Intro & { items: Item[] }>;
  plan: Format<Intro & { plan: PlanEntry[] }>;
  group: (blockTypes: readonly string[]) => Format<{ items: Item[] }>;
}

export interface Paper<Intro, Item> {
  intro: Intro;
  items: Item[];
  pages: PageInfo[];
  slides: Map<string, HomeworkSlide>;
  solution: DocRecord | null;
  usage: Usage;
}

export async function readPaper<Intro, Item>(courseId: string, docId: string, format: PaperFormat<Intro, Item>, opts: PaperProgress = {}): Promise<Paper<Intro, Item>> {
  const { what } = format;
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
  const paperText = (ps: PageInfo[]) => `<${what} file="${doc.title}"${section ? ` section="${section.title}"` : ""} pages="${pages.length}">\n${pagesText(ps, true)}\n</${what}>`;
  const solutionText = (ps: PageInfo[]) =>
    solution ? `<solution file="${solution.title}">\n${pagesText(ps, false)}\n</solution>` : `<solution>None. The ${what} file itself may contain answers; if so, those count as the solution.</solution>`;

  const request = async (ps: PageInfo[], sol: PageInfo[], blockTypes: readonly string[], ask: string) => ({
    system: format.system,
    messages: [
      {
        role: "user" as const,
        content: [
          ...(await pageImages(courseId, doc, ps, MAX_IMAGES, what === "exam" ? "Exam" : "Homework")),
          ...(solution ? await pageImages(courseId, solution, sol, MAX_SOLUTION_IMAGES, "Solution") : []),
          {
            type: "text" as const,
            text: [head, paperText(ps), solutionText(sol), blockTypes.length ? `<blocks>\n${blocksGuide(blockTypes)}\n</blocks>` : "", "", language(courseId), ask].join("\n"),
          },
        ],
      },
    ],
  });

  let usage: Usage | null = null;
  const call = async <T>(f: Format<T>, params: Awaited<ReturnType<typeof request>>): Promise<T> => {
    const r = await callJson(f.schema, f.json, params, opts.signal);
    usage = usage ? addUsage(usage, r.usage) : r.usage;
    opts.onCost?.(r.usage.costUsd);
    return r.data as T;
  };

  const inOneCall = async (): Promise<{ intro: Intro; items: Item[] }> => {
    opts.onProgress?.(0, 1, `Reading the ${what}…`);
    const r = await call(format.whole(BLOCK_TYPES), await request(pages, solPages, BLOCK_TYPES, `Go through this ${what}.`));
    return { intro: r, items: r.items };
  };

  const inSteps = async (): Promise<{ intro: Intro; items: Item[] }> => {
    opts.onProgress?.(0, 1, "Finding the questions…");
    const r = await call(
      format.plan,
      await request(pages, solPages, [], `This ${what} is long. For now, only fill in what it is about and list its questions; each one is worked through afterwards. In block_types, name the blocks that would help each answer, if any:\n${blocksGuide()}`),
    );
    const items: Item[] = [];
    for (let i = 0; i < r.plan.length; i += PER_CALL) {
      const group = r.plan.slice(i, i + PER_CALL);
      opts.onProgress?.(i, r.plan.length, `${i} of ${r.plan.length} questions done…`);
      const ps = inRange(pages, Math.min(...group.map((g) => g.first_page)), Math.max(...group.map((g) => g.last_page)));
      const known = group.every((g) => g.solution_first_page > 0);
      const sol = known ? inRange(solPages, Math.min(...group.map((g) => g.solution_first_page)), Math.max(...group.map((g) => g.solution_last_page))) : solPages;
      const names = group.map((g) => `- ${g.label}: ${g.title} (pages ${g.first_page}-${g.last_page})`).join("\n");
      // Only the blocks these questions need are described, which keeps the request small.
      const wanted = group.flatMap((g) => g.block_types).filter((t) => (BLOCK_TYPES as string[]).includes(t));
      const types = [...new Set(["text", "table", ...wanted])];
      const part = await call(format.group(types), await request(ps.length ? ps : pages, sol.length ? sol : solPages, types, `Go through only these questions, in this order:\n${names}`));
      items.push(...part.items);
    }
    return { intro: r, items };
  };

  const size = pages.reduce((n, p) => n + p.text.length, 0);
  let result: { intro: Intro; items: Item[] };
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
  if (!result.items.length) throw new AiError(`No questions were found in this file. Is it really ${what === "exam" ? "an exam" : "a homework"}?`, 422, "no_questions");
  return { ...result, pages, slides, solution, usage: usage! };
}

export const pickSlides = (ids: string[], slides: Map<string, HomeworkSlide>): HomeworkSlide[] =>
  [...new Set(ids)].map((id) => slides.get(id)).filter((s): s is HomeworkSlide => Boolean(s));
