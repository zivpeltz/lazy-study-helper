// Your practice on each exam. Private: never exported. The last attempt is the current one.
import path from "node:path";
import { paths, safeId } from "../config.ts";
import { readJson, writeJson, httpError } from "./fsutil.ts";
import { RUNGS } from "../../shared/study/practice.ts";
import type { ExamAnswer, ExamAttempt, ExamPaper, HelpLevel, HelpRung } from "../../shared/types.ts";

const KEEP = 20;
const MAX_TEXT = 50_000;
const file = (courseId: string, docId: string) => path.join(paths.course(courseId), "attempts", `${safeId(docId)}.json`);
const read = (courseId: string, docId: string) => readJson<{ attempts: ExamAttempt[] }>(file(courseId, docId), { attempts: [] }).attempts;
const save = (courseId: string, docId: string, attempts: ExamAttempt[]) => writeJson(file(courseId, docId), { attempts: attempts.slice(-KEEP) });

/** The attempt under way, unless the exam was prepared again since (its questions may differ). */
export function currentAttempt(courseId: string, paper: ExamPaper): ExamAttempt | null {
  const last = read(courseId, paper.docId).at(-1);
  return last?.paper === paper.createdAt ? last : null;
}

export function startAttempt(courseId: string, paper: ExamPaper, opts: { only?: unknown; help?: unknown } = {}): ExamAttempt {
  const all = read(courseId, paper.docId);
  const only = Array.isArray(opts.only) ? paper.items.map((i) => i.id).filter((id) => (opts.only as unknown[]).includes(id)) : [];
  const attempt: ExamAttempt = {
    paper: paper.createdAt,
    startedAt: new Date().toISOString(),
    help: isLevel(opts.help) ? opts.help : (all.at(-1)?.help ?? "ask"),
    ...(only.length ? { only } : {}),
    answers: {},
  };
  save(courseId, paper.docId, [...all, attempt]);
  return attempt;
}

const isLevel = (v: unknown): v is HelpLevel => v === "none" || v === "ask" || v === "open";

function change(courseId: string, paper: ExamPaper, fn: (a: ExamAttempt) => void): ExamAttempt {
  if (!currentAttempt(courseId, paper)) startAttempt(courseId, paper);
  const all = read(courseId, paper.docId);
  fn(all.at(-1)!);
  save(courseId, paper.docId, all);
  return all.at(-1)!;
}

export const setHelp = (courseId: string, paper: ExamPaper, help: unknown): ExamAttempt =>
  change(courseId, paper, (a) => {
    if (isLevel(help)) a.help = help;
  });

/** Save what changed about one answer. null clears a field; `opened` adds a rung. */
export function saveAnswer(courseId: string, paper: ExamPaper, itemId: string, patch: Record<string, unknown>): ExamAttempt {
  const item = paper.items.find((i) => i.id === itemId);
  if (!item) throw httpError(404, "No such question");
  return change(courseId, paper, (a) => {
    const next: ExamAnswer = { ...a.answers[itemId], updatedAt: new Date().toISOString() };
    if (typeof patch.text === "string") next.text = patch.text.slice(0, MAX_TEXT);
    if (Array.isArray(patch.picks)) next.picks = patch.picks.filter((p): p is number => Number.isInteger(p) && p >= 0).slice(0, 100);
    if (patch.status === "done" || patch.status === "later") next.status = patch.status;
    else if (patch.status === null) delete next.status;
    if (RUNGS.includes(patch.opened as HelpRung) && !next.opened?.includes(patch.opened as HelpRung)) next.opened = [...(next.opened ?? []), patch.opened as HelpRung];
    const mark = patch.mark as ExamAnswer["mark"] | null | undefined;
    if (mark === null) delete next.mark;
    else if (mark && Number.isFinite(mark.points)) {
      next.mark = {
        points: Math.min(item.points, Math.max(0, mark.points)),
        by: mark.by === "ai" || mark.by === "auto" ? mark.by : "self",
        ...(mark.feedback ? { feedback: String(mark.feedback) } : {}),
        ...(Array.isArray(mark.missing) && mark.missing.length ? { missing: mark.missing.map(String) } : {}),
      };
    }
    a.answers[itemId] = next;
  });
}
