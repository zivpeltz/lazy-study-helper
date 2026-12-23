import { nanoid } from "nanoid";
import type { JobInfo } from "../shared/types.ts";

export interface JobHandle {
  info: JobInfo;
  signal: AbortSignal;
  update(patch: Partial<Pick<JobInfo, "done" | "total" | "message" | "costUsd">>): void;
  addCost(usd: number): void;
}

const jobs = new Map<string, { info: JobInfo; ctrl: AbortController }>();

export function startJob(
  init: Pick<JobInfo, "type" | "title"> & Partial<Pick<JobInfo, "courseId" | "docId" | "total" | "message">>,
  work: (job: JobHandle) => Promise<unknown>,
): JobInfo {
  const ctrl = new AbortController();
  const info: JobInfo = {
    id: nanoid(10),
    type: init.type,
    title: init.title,
    courseId: init.courseId,
    docId: init.docId,
    status: "running",
    done: 0,
    total: init.total ?? 0,
    message: init.message ?? "Starting…",
    startedAt: new Date().toISOString(),
    costUsd: 0,
  };
  jobs.set(info.id, { info, ctrl });
  const handle: JobHandle = {
    info,
    signal: ctrl.signal,
    update: (patch) => Object.assign(info, patch),
    addCost: (usd) => {
      info.costUsd = (info.costUsd ?? 0) + usd;
    },
  };
  work(handle)
    .then((result) => {
      if (info.status === "running") {
        info.status = ctrl.signal.aborted ? "cancelled" : "done";
        info.result = result;
        if (info.status === "done") info.message = info.message.endsWith("…") ? "Done" : info.message;
      }
    })
    .catch((err: unknown) => {
      info.status = ctrl.signal.aborted ? "cancelled" : "error";
      info.error = err instanceof Error ? err.message : String(err);
      info.message = info.status === "cancelled" ? "Cancelled" : info.error;
      if (info.status === "error") console.error(`[job ${info.type}]`, err);
    })
    .finally(() => {
      info.finishedAt = new Date().toISOString();
    });
  return info;
}

export function listJobs(filter?: { courseId?: string; activeOnly?: boolean }): JobInfo[] {
  const cutoff = Date.now() - 10 * 60_000;
  const out: JobInfo[] = [];
  for (const [id, { info }] of jobs) {
    if (info.finishedAt && Date.parse(info.finishedAt) < cutoff) {
      jobs.delete(id);
      continue;
    }
    if (filter?.courseId && info.courseId !== filter.courseId) continue;
    if (filter?.activeOnly && info.status !== "running") continue;
    out.push(info);
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function getJob(id: string): JobInfo | undefined {
  return jobs.get(id)?.info;
}

export function cancelJob(id: string): boolean {
  const j = jobs.get(id);
  if (!j || j.info.status !== "running") return false;
  j.ctrl.abort();
  j.info.status = "cancelled";
  j.info.message = "Cancelled";
  return true;
}

/** Cancel what's running for a course, or for one of its documents (before deleting it,
 *  so no job writes into it afterwards). */
export function cancelJobsFor(courseId: string, docId?: string): void {
  for (const { info } of jobs.values()) {
    if (info.status === "running" && info.courseId === courseId && (!docId || info.docId === docId)) cancelJob(info.id);
  }
}

export function findRunning(type: JobInfo["type"], docId: string): JobInfo | undefined {
  return [...jobs.values()].map((j) => j.info).find((i) => i.type === type && i.docId === docId && i.status === "running");
}

/** Run tasks with limited concurrency, stopping early when the signal aborts. */
export async function pool<T>(items: T[], limit: number, signal: AbortSignal, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !signal.aborted) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}
