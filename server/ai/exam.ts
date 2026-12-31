// Practising exams: preparing one (its questions, hidden help, answers and marking guide), and
// marking written answers.
import path from "node:path";
import type { z } from "zod";
import { paths } from "../config.ts";
import { httpError, readJson, writeJson } from "../store/fsutil.ts";
import { getDoc, listDocs } from "../store/courses.ts";
import { currentAttempt, saveAnswer } from "../store/attempts.ts";
import { retrieve } from "../retrieval/retrieve.ts";
import { searchSlides } from "../study/search.ts";
import { solutionFor } from "../../shared/study/homework.ts";
import { isAnswered, readNumber } from "../../shared/study/practice.ts";
import { toBlocks } from "../../shared/blocks/index.ts";
import { language } from "./explain.ts";
import { callJson, provenance, AiError } from "./client.ts";
import { pickSlides, readPaper, toPlaces, type PaperFormat, type PaperProgress } from "./paper.ts";
import { examGroupJsonSchema, examGroupSchema, examJsonSchema, examMarksJsonSchema, examMarksSchema, examPlanJsonSchema, examPlanSchema, examSchema, type examQuestionSchema } from "./schemas.ts";
import { EXAM_SYSTEM, MARK_SYSTEM } from "./prompts.ts";
import type { ExamAnswer, ExamAttempt, ExamInput, ExamItem, ExamPaper, ExamState, HomeworkSlide, PageInfo } from "../../shared/types.ts";

type RawQuestion = z.infer<typeof examQuestionSchema>;
type RawPart = RawQuestion["parts"][number];
interface Intro {
  instructions: string;
  minutes: number;
  rule: string;
}

const FORMAT: PaperFormat<Intro, RawQuestion> = {
  what: "exam",
  system: EXAM_SYSTEM,
  whole: (types) => ({ schema: examSchema, json: examJsonSchema(types) }),
  plan: { schema: examPlanSchema, json: examPlanJsonSchema },
  group: (types) => ({ schema: examGroupSchema, json: examGroupJsonSchema(types) }),
};

const file = (courseId: string, docId: string) => path.join(paths.ai(courseId, docId), "exam.json");

export function getExam(courseId: string, docId: string): ExamPaper | null {
  return readJson<ExamPaper | null>(file(courseId, docId), null);
}

export function needExam(courseId: string, docId: string): ExamPaper {
  const paper = getExam(courseId, docId);
  if (!paper) throw httpError(409, "This exam hasn't been prepared yet");
  return paper;
}

export function examState(courseId: string, docId: string): ExamState {
  const doc = getDoc(courseId, docId);
  const paper = getExam(courseId, docId);
  const solutionId = solutionFor(doc, listDocs(courseId))?.id ?? null;
  return {
    paper,
    attempt: paper && currentAttempt(courseId, paper),
    solutionId,
    stale: Boolean(paper) && solutionId !== paper!.solutionId && (solutionId !== null || doc.solutionId === null),
  };
}

/** The input a part can really use: one without what it needs becomes a text box. */
function toInput(p: RawPart): ExamInput {
  if (p.input === "choice" && p.options.length >= 2 && p.options.some((o) => o.correct)) return { kind: "choice", options: p.options };
  const value = p.input === "number" ? readNumber(p.number) : null;
  if (value !== null) return { kind: "number", value, unit: p.unit };
  if (p.input === "order" && p.order.length >= 3) return { kind: "order", steps: p.order };
  return { kind: p.input === "math" || p.input === "code" ? p.input : "text" };
}

type Links = Pick<ExamItem, "slides" | "slidesWeak" | "readings">;

/** One question from the AI, as the things to answer in it. */
export function toItems(raw: RawQuestion, q: number, ctx: { pages: PageInfo[]; links: (p: RawPart, question: string) => Links }): ExamItem[] {
  const question = raw.label || String(q + 1);
  return raw.parts
    .filter((p) => p.asked.trim() || raw.stem.trim())
    .map((p, i, all) => {
      const guide = p.guide.filter((g) => g.what.trim()).map((g) => ({ what: g.what, points: Math.max(0, g.points) }));
      // A guide without points: every item counts the same.
      if (guide.length && !guide.some((g) => g.points)) guide.forEach((g) => (g.points = 1));
      const blocks = toBlocks(p.blocks);
      return {
        id: `q${q + 1}-${i + 1}`,
        question,
        part: all.length > 1 ? p.label || String(i + 1) : "",
        stem: all.length > 1 || p.asked.trim() ? raw.stem : "",
        asked: p.asked.trim() ? p.asked : raw.stem,
        figure: raw.has_figure,
        where: toPlaces(ctx.pages, raw.page, raw.first_block, raw.last_block),
        points: p.points > 0 ? p.points : guide.reduce((n, g) => n + g.points, 0) || 1,
        input: toInput(p),
        topic: raw.topic,
        nudge: p.nudge,
        firstStep: p.first_step,
        keyIdea: p.key_idea,
        ...ctx.links(p, `${raw.stem}\n${p.asked}`),
        answer: p.answer,
        ...(blocks.length ? { blocks } : {}),
        source: p.source,
        guide,
      };
    });
}

export async function prepareExam(courseId: string, docId: string, opts: PaperProgress = {}): Promise<ExamPaper> {
  const { intro, items, pages, slides, solution, usage } = await readPaper(courseId, docId, FORMAT, opts);
  const links = (p: RawPart, question: string): Links => {
    const picked = pickSlides(p.slide_ids, slides);
    const guessed = (): HomeworkSlide[] => searchSlides(courseId, question.slice(0, 1500), 2).map(({ score: _, ...s }) => s);
    return {
      slides: picked.length ? picked : guessed(),
      slidesWeak: !picked.length,
      // Reading material only: a search over everything would turn up the exam's own solution.
      readings: retrieve(courseId, `${question}\n${p.key_idea}`.slice(0, 1500), { k: 8 })
        .filter((h) => h.doc.role === "reading")
        .slice(0, 2)
        .map(({ chunk: c, doc }) => ({ docId: doc.id, docTitle: doc.title, page: c.page, pageEnd: c.pageEnd, ...(c.heading ? { heading: c.heading } : {}), quote: c.text.slice(0, 420) })),
    };
  };
  const paper: ExamPaper = {
    docId,
    instructions: intro.instructions,
    minutes: intro.minutes > 0 ? intro.minutes : null,
    rule: intro.rule,
    items: items.flatMap((r, i) => toItems(r, i, { pages, links })),
    solutionId: solution?.id ?? null,
    usage,
    generatedBy: provenance(usage.model),
    createdAt: new Date().toISOString(),
  };
  if (!paper.items.length) throw new AiError("No questions were found in this file. Is it really an exam?", 422, "no_questions");
  writeJson(file(courseId, docId), paper);
  return paper;
}

const written = (item: ExamItem, a: ExamAnswer): string => {
  if (item.input.kind === "choice") return (a.picks ?? []).map((p) => (item.input as { options: { text: string }[] }).options[p]?.text).join("; ");
  if (item.input.kind === "order") return (a.picks ?? []).map((p) => (item.input as { steps: string[] }).steps[p]).join("\n");
  return a.text ?? "";
};

/** Mark written answers against the guide, all in one call. */
export async function markExam(courseId: string, docId: string, ids: string[], signal?: AbortSignal): Promise<ExamAttempt> {
  const paper = needExam(courseId, docId);
  const answers = currentAttempt(courseId, paper)?.answers ?? {};
  const todo = paper.items.filter((i) => ids.includes(i.id) && isAnswered(answers[i.id]));
  if (!todo.length) throw new AiError("There's no answer to mark yet.", 400);
  const body = todo.map((i) =>
    [
      `<question id="${i.id}" points="${i.points}">`,
      i.stem,
      i.asked,
      `</question>`,
      `<guide>\n${i.guide.map((g) => `- ${g.what} (${g.points})`).join("\n") || "None: judge by the full answer."}\n</guide>`,
      `<full_answer from="${i.source === "solution" ? "the official solution" : "an AI, may be wrong"}">\n${i.answer}\n</full_answer>`,
      `<student id="${i.id}">\n${written(i, answers[i.id])}\n</student>`,
    ].join("\n"),
  );
  const { data } = await callJson(
    examMarksSchema,
    examMarksJsonSchema,
    { system: MARK_SYSTEM, messages: [{ role: "user", content: [body.join("\n\n"), "", language(courseId), "Mark these answers."].join("\n") }] },
    signal,
  );
  let attempt: ExamAttempt | null = null;
  for (const m of data.marks) {
    if (todo.some((i) => i.id === m.id)) attempt = saveAnswer(courseId, paper, m.id, { mark: { points: Math.round(m.points * 2) / 2, by: "ai", feedback: m.feedback, missing: m.missing } });
  }
  if (!attempt) throw new AiError("The model didn't mark anything. Try again.", 502, "bad_shape");
  return attempt;
}
