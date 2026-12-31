// Homework summaries: the AI finds the exercises, picks a layout for each and fills it in.
import path from "node:path";
import type { z } from "zod";
import { paths } from "../config.ts";
import { readJson, writeJson } from "../store/fsutil.ts";
import { getDoc, listDocs } from "../store/courses.ts";
import { invalidateSearch } from "../study/search.ts";
import { pickLayout, solutionFor } from "../../shared/study/homework.ts";
import { toBlocks } from "../../shared/blocks/index.ts";
import { provenance } from "./client.ts";
import { pickSlides, readPaper, toPlaces, type PaperFormat, type PaperProgress } from "./paper.ts";
import { homeworkGroupJsonSchema, homeworkGroupSchema, homeworkJsonSchema, homeworkPlanJsonSchema, homeworkPlanSchema, homeworkSchema, type homeworkExerciseSchema } from "./schemas.ts";
import { HOMEWORK_SYSTEM } from "./prompts.ts";
import type { HomeworkExercise, HomeworkSlide, HomeworkState, HomeworkSummary, PageInfo } from "../../shared/types.ts";

type RawExercise = z.infer<typeof homeworkExerciseSchema>;
interface Intro {
  title: string;
  what_happened: string;
  taught: { idea: string; slide_ids: string[] }[];
}

const FORMAT: PaperFormat<Intro, RawExercise> = {
  what: "homework",
  system: HOMEWORK_SYSTEM,
  whole: (types) => ({ schema: homeworkSchema, json: homeworkJsonSchema(types) }),
  plan: { schema: homeworkPlanSchema, json: homeworkPlanJsonSchema },
  group: (types) => ({ schema: homeworkGroupSchema, json: homeworkGroupJsonSchema(types) }),
};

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

const withBlocks = (raw: unknown) => {
  const blocks = toBlocks(raw);
  return blocks.length ? { blocks } : {};
};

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
      ...withBlocks(p.blocks),
    }));
  const { proof, blueprint, lab, argument, spec } = raw;
  const label = raw.label || String(i + 1);
  const ex: Omit<HomeworkExercise, "layout"> = {
    id: `ex${i + 1}`,
    label,
    title: raw.title || raw.topic || label,
    topic: raw.topic,
    gist: raw.gist,
    layoutReason: raw.layout_reason,
    where: toPlaces(pages, raw.page, raw.first_block, raw.last_block),
    slides: pickSlides(raw.slide_ids, slides),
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
    ...(spec?.requirements.length ? { spec: { given: spec.given, requirements: spec.requirements, submit: spec.hand_in, traps: spec.traps } } : {}),
  };
  const layout = pickLayout(ex, raw.layout);
  return { ...ex, layout, layoutReason: layout === raw.layout ? ex.layoutReason : "" };
}

export async function summarizeHomework(courseId: string, docId: string, opts: PaperProgress = {}): Promise<HomeworkSummary> {
  const { intro, items, pages, slides, solution, usage } = await readPaper(courseId, docId, FORMAT, opts);
  const summary: HomeworkSummary = {
    docId,
    title: intro.title || getDoc(courseId, docId).title,
    whatHappened: intro.what_happened,
    taught: intro.taught.map((t) => ({ idea: t.idea, slides: pickSlides(t.slide_ids, slides) })),
    exercises: items.map((r, i) => toExercise(r, i, { pages, slides })),
    solutionId: solution?.id ?? null,
    usage,
    generatedBy: provenance(usage.model),
    createdAt: new Date().toISOString(),
  };
  writeJson(file(courseId, docId), summary);
  invalidateSearch(courseId);
  return summary;
}
