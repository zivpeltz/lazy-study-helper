import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileQuestion, ChevronDown, Presentation } from "lucide-react";
import { api } from "../../lib/api";
import { cx, plural } from "../../lib/util";
import { EmptyState, Spinner } from "../ui";

/** Past exams, question by question, with the slides that cover each one. */
export function ExamsTab({ courseId }: { courseId: string }) {
  const q = useQuery({ queryKey: ["exams", courseId], queryFn: () => api.exams(courseId) });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!q.data) return <div className="py-16 grid place-items-center"><Spinner /></div>;
  const { exams, byDeck } = q.data;
  if (!exams.length) {
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card">
        <EmptyState icon={<FileQuestion className="size-7" />} title="No past exams yet">
          Add past exams to the course with the type <b>Exam</b>. Each one is split into questions, and each question is matched to the slides that cover it, so you can see which lectures the exams lean on. No AI call.
        </EmptyState>
      </div>
    );
  }
  const max = Math.max(1, ...byDeck.map((d) => d.questions));
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
      <div className="space-y-4">
        {exams.map((exam) => {
          const isOpen = open[exam.docId] ?? exams.length === 1;
          return (
            <section key={exam.docId} className="rounded-3xl bg-surface border border-line shadow-card">
              <button className="w-full flex items-center gap-3 p-5 text-start" onClick={() => setOpen({ ...open, [exam.docId]: !isOpen })}>
                <FileQuestion className="size-5 text-accent-ink" />
                <span className="font-semibold flex-1" dir="auto">{exam.title}</span>
                <span className="text-[13px] text-muted">{plural(exam.questions.length, "question")}</span>
                <ChevronDown className={cx("size-4 transition", isOpen && "rotate-180")} />
              </button>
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
        <h3 className="font-semibold">Most examined lectures</h3>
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
      </aside>
    </div>
  );
}
