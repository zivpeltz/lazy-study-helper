import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type AnswerPatch } from "../../lib/api";
import { keys } from "../../lib/hooks";
import { showError } from "../ErrorToast";
import type { ExamAnswer, ExamAttempt, ExamState, HelpLevel } from "../../../../shared/types";

/** Changes to an attempt: on screen at once, then saved one after another, so a slow save can't
 *  undo a newer one. */
export function useAttempt(courseId: string, docId: string) {
  const qc = useQueryClient();
  const key = keys.exam(courseId, docId);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback(
    (change: (a: ExamAttempt) => ExamAttempt) =>
      qc.setQueryData<ExamState>(key, (s) => s?.paper ? { ...s, attempt: change(s.attempt ?? { paper: s.paper.createdAt, startedAt: new Date().toISOString(), help: "ask", answers: {} }) } : s),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, courseId, docId],
  );
  const run = useCallback(
    <T,>(work: () => Promise<T>): Promise<T> => {
      const p = queue.current.then(work);
      queue.current = p.catch((e) => {
        showError(e);
        qc.invalidateQueries({ queryKey: key });
      });
      return p;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, courseId, docId],
  );

  const save = useCallback(
    (itemId: string, patch: AnswerPatch) => {
      show((a) => {
        const { opened, status, mark, ...rest } = patch;
        const next: ExamAnswer = { ...a.answers[itemId], ...rest, updatedAt: new Date().toISOString() };
        if (opened && !next.opened?.includes(opened)) next.opened = [...(next.opened ?? []), opened];
        if (status !== undefined) next.status = status ?? undefined;
        if (mark !== undefined) next.mark = mark ?? undefined;
        return { ...a, answers: { ...a.answers, [itemId]: next } };
      });
      run(() => api.saveExamAnswer(courseId, docId, itemId, patch)).catch(() => {});
    },
    [show, run, courseId, docId],
  );
  const setHelp = useCallback(
    (help: HelpLevel) => {
      show((a) => ({ ...a, help }));
      run(() => api.setExamHelp(courseId, docId, help)).catch(() => {});
    },
    [show, run, courseId, docId],
  );
  const restart = useCallback((only?: string[]) => run(() => api.startExam(courseId, docId, { only })).then((attempt) => show(() => attempt)), [show, run, courseId, docId]);
  /** Waits for what was typed to be saved, then takes only the marks: you may have moved on and typed more. */
  const mark = useCallback(
    async (ids: string[]) => {
      await queue.current;
      const marked = await api.markExam(courseId, docId, ids);
      show((a) => ({ ...a, answers: { ...a.answers, ...Object.fromEntries(ids.filter((id) => marked.answers[id]?.mark).map((id) => [id, { ...a.answers[id], mark: marked.answers[id].mark, updatedAt: marked.answers[id].updatedAt }])) } }));
    },
    [show, courseId, docId],
  );
  /** The answer as it is right now, which the screen may be a moment behind on. */
  const answerNow = useCallback((itemId: string) => qc.getQueryData<ExamState>(key)?.attempt?.answers[itemId],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, courseId, docId],
  );
  return { save, setHelp, restart, mark, answerNow };
}

/** Saves text a moment after typing stops, and at once when leaving the question or the window.
 *  Returns what to call when leaving the box, so a button pressed right after typing sees the text. */
export function useAutosave(value: string, saved: string, save: (v: string) => void) {
  const latest = useRef({ value, saved, save });
  latest.current = { value, saved, save };
  useEffect(() => {
    if (value === saved) return;
    const t = setTimeout(() => save(value), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const flush = useCallback(() => {
    const l = latest.current;
    if (l.value !== l.saved) l.save(l.value);
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);
  return flush;
}
