import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, can, hasJobs } from "./api";
import type { JobInfo } from "../../../shared/types";

export const keys = {
  settings: ["settings"] as const,
  courses: ["courses"] as const,
  course: (id: string) => ["course", id] as const,
  doc: (c: string, d: string) => ["doc", c, d] as const,
  explained: (c: string, d: string) => ["explained", c, d] as const,
  explanation: (c: string, d: string, p: number) => ["explanation", c, d, p] as const,
  overview: (c: string, d: string) => ["overview", c, d] as const,
  homework: (c: string, d: string) => ["homework", c, d] as const,
  exam: (c: string, d: string) => ["exam", c, d] as const,
  chat: (c: string, d: string) => ["chat", c, d] as const,
  jobs: ["jobs"] as const,
  glossary: (c: string) => ["glossary", c] as const,
};

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: api.settings, staleTime: 30_000, enabled: can.aiSettings });

/** Polls running jobs; when one finishes, refreshes the data it affects. */
export function useJobs() {
  const qc = useQueryClient();
  const prev = useRef<Map<string, JobInfo["status"]>>(new Map());
  const q = useQuery({
    queryKey: keys.jobs,
    queryFn: () => api.jobs(),
    enabled: hasJobs,
    refetchInterval: (query) => ((query.state.data ?? []).some((j) => j.status === "running") ? 1000 : 4000),
  });
  useEffect(() => {
    for (const j of q.data ?? []) {
      const before = prev.current.get(j.id);
      prev.current.set(j.id, j.status);
      if (j.status === "running") {
        // Keep progress fresh while explaining a deck or processing a file.
        if (j.courseId && j.docId) qc.invalidateQueries({ queryKey: keys.explained(j.courseId, j.docId) });
        continue;
      }
      const justFinished = before === "running" || (before === undefined && j.finishedAt && Date.now() - Date.parse(j.finishedAt) < 6000);
      if (!justFinished) continue;
      qc.invalidateQueries({ queryKey: keys.courses });
      if (j.courseId) qc.invalidateQueries({ queryKey: keys.course(j.courseId) });
      if (j.courseId) qc.invalidateQueries({ queryKey: ["exams", j.courseId] });
      if (j.courseId && j.docId) {
        qc.invalidateQueries({ queryKey: keys.doc(j.courseId, j.docId) });
        qc.invalidateQueries({ queryKey: keys.explained(j.courseId, j.docId) });
        qc.invalidateQueries({ queryKey: ["explanation", j.courseId, j.docId] });
        qc.invalidateQueries({ queryKey: keys.overview(j.courseId, j.docId) });
        qc.invalidateQueries({ queryKey: keys.homework(j.courseId, j.docId) });
        qc.invalidateQueries({ queryKey: keys.exam(j.courseId, j.docId) });
      }
    }
  }, [q.data, qc]);
  return q;
}

/** Wait for one job to finish (polling), returning its latest state. */
export function useJob(id: string | null) {
  return useQuery({
    queryKey: ["job", id],
    queryFn: () => api.job(id!),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.status === "running" || !query.state.data ? 800 : false),
  });
}

export function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = (v: T) => {
    setValue(v);
    localStorage.setItem(key, JSON.stringify(v));
  };
  return [value, set];
}

/** The window's size in CSS pixels, kept current. */
export function useWindowSize() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const on = () => setSize(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

/** Whether hovering a pointer on a slide pops up what it is beside the mouse. Set in Settings. */
export function usePointerTips() {
  return useLocalStorage("lsh-pointer-tips", true);
}
