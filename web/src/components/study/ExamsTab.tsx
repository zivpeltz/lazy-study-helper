import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileQuestion, ChevronDown, Plus, Presentation } from "lucide-react";
import { api, can } from "../../lib/api";
import { keys, useJobs } from "../../lib/hooks";
import { ACCEPT, cx, plural } from "../../lib/util";
import { Button, EmptyState, Spinner } from "../ui";

function AddExam({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const add = useMutation({
    mutationFn: async (files: File[]) => {
      const r = await api.upload(courseId, files, "exam", null);
      if (r.errors.length) throw new Error(r.errors.map((e) => `${e.name}: ${e.error}`).join("\n"));
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: keys.jobs });
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
    },
  });
  if (!can.upload) return null;
  return (
    <>
      <input ref={input} type="file" multiple accept={ACCEPT} aria-label="Exam files" className="sr-only" tabIndex={-1} onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length) add.mutate(files); e.target.value = ""; }} />
      <Button icon={<Plus className="size-4" />} loading={add.isPending} onClick={() => input.current?.click()}>Add exam</Button>
    </>
  );
}

/** Past exams: practise one, or see which slides each question leans on. */
export function ExamsTab({ courseId }: { courseId: string }) {
  const q = useQuery({ queryKey: ["exams", courseId], queryFn: () => api.exams(courseId) });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const processing = (useJobs().data ?? []).filter((j) => j.courseId === courseId && j.type === "process-doc" && j.status === "running");
  if (!q.data) return <div className="py-16 grid place-items-center"><Spinner /></div>;
  const { exams, byDeck } = q.data;
  if (!exams.length) {
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card">
        <EmptyState icon={<FileQuestion className="size-7" />} title="No past exams yet" action={<AddExam courseId={courseId} />}>
          Add past exams, and their solutions if you have them, to practise them here at your own pace. {processing.length > 0 && <b>Reading {plural(processing.length, "file")}…</b>}
        </EmptyState>
      </div>
    );
  }
  const max = Math.max(1, ...byDeck.map((d) => d.questions));
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <AddExam courseId={courseId} />
          {processing.length > 0 && <span className="text-[13px] text-muted inline-flex items-center gap-2"><Spinner className="size-4" /> Reading {plural(processing.length, "file")}…</span>}
        </div>
        {exams.map((exam) => {
          const isOpen = Boolean(open[exam.docId]); // closed at first: it shows what each question is about
          return (
            <section key={exam.docId} className="rounded-3xl bg-surface border border-line shadow-card">
              <div className="flex flex-wrap items-center gap-3 p-5">
                <FileQuestion className="size-5 text-accent-ink" />
                <span className="font-semibold flex-1 min-w-40" dir="auto">{exam.title}</span>
                <button aria-expanded={isOpen} className="min-h-9 px-2 rounded-lg inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink hover:bg-bg-2" onClick={() => setOpen({ ...open, [exam.docId]: !isOpen })}>
                  Questions and their slides <ChevronDown className={cx("size-4 transition", isOpen && "rotate-180")} />
                </button>
                <Link to={`/c/${courseId}/d/${exam.docId}`}><Button size="sm" variant="primary">Practise</Button></Link>
              </div>
              {isOpen && (
                <ol className="px-5 pb-5 space-y-3">
                  {exam.questions.map((qq, i) => (
                    <li key={`${qq.n}-${i}`} className="rounded-2xl border border-line bg-surface-2 p-4">
                      <div className="flex items-baseline gap-2">
                        <span className="font-bold text-accent-ink">Q{qq.n}</span>
                        <Link to={`/c/${courseId}/d/${exam.docId}?p=${qq.page}`} className="text-[12px] text-muted hover:underline">page {qq.page}</Link>
                      </div>
                      <p className="text-[13.5px] text-ink-2 mt-1 whitespace-pre-line line-clamp-6" dir="auto">{qq.text}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {qq.matches.length ? (
                          qq.matches.map((m) => (
                            <Link
                              key={`${m.docId}-${m.page}`}
                              to={`/c/${courseId}/d/${m.docId}?p=${m.page}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-accent-soft text-accent-ink text-[12px] font-medium hover:brightness-95"
                              dir="auto"
                            >
                              <Presentation className="size-3.5" /> {m.docTitle} · {m.page}: {m.slideTitle}
                            </Link>
                          ))
                        ) : (
                          <span className="text-[12px] text-muted">No slide matched this question.</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>
      <aside className="rounded-3xl bg-surface border border-line shadow-card p-5 lg:sticky lg:top-24">
        {/* Closed at first, like the questions: it gives away what the exams are about. */}
        <details>
          <summary className="font-semibold cursor-pointer">Most examined lectures</summary>
          <p className="text-[12.5px] text-muted mt-0.5">How many exam questions each deck covers.</p>
          <ul className="mt-4 space-y-3">
            {byDeck.map((d) => (
              <li key={d.docId}>
                <Link to={`/c/${courseId}/d/${d.docId}`} className="flex justify-between text-[13px] hover:text-accent-ink" dir="auto">
                  <span className="truncate">{d.title}</span>
                  <span className="text-muted shrink-0 ms-2">{d.questions}</span>
                </Link>
                <div className="h-1.5 mt-1 rounded-full bg-bg-2 overflow-hidden">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${(d.questions / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[11.5px] text-muted mt-4">Matched by keywords: a good guide, not a guarantee.</p>
        </details>
      </aside>
    </div>
  );
}
