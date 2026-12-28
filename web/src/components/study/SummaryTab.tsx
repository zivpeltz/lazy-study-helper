import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollText, RefreshCw, Sparkles, ArrowRight, AlertCircle } from "lucide-react";
import { api, can, type CourseDetail } from "../../lib/api";
import { useSettings } from "../../lib/hooks";
import { money, plural } from "../../lib/util";
import { Button, EmptyState, Spinner } from "../ui";
import { Markdown } from "../Markdown";

export const summaryKey = (courseId: string) => ["summary", courseId] as const;

/** The course so far: an overview, the threads that run through it, and what each lecture adds. */
export function SummaryTab({ data }: { data: CourseDetail }) {
  const courseId = data.course.id;
  const qc = useQueryClient();
  const aiReady = Boolean(useSettings().data?.aiReady);
  const q = useQuery({ queryKey: summaryKey(courseId), queryFn: () => api.summary(courseId) });
  const update = useMutation({
    mutationFn: (rebuild: boolean) => api.updateSummary(courseId, rebuild),
    onSuccess: (d) => qc.setQueryData(summaryKey(courseId), d),
  });
  const titles = new Map(data.docs.map((d) => [d.id, d.title]));
  const deckLink = (docId: string) => `/c/${courseId}/d/${docId}`;

  if (!q.data) return <div className="py-16 grid place-items-center"><Spinner /></div>;
  const { summary, pending, missingOverview } = q.data;
  const err = update.error as Error | null;

  const updateButton = can.explain && (
    <Button variant="primary" icon={<Sparkles className="size-4" />} loading={update.isPending} disabled={!aiReady || !pending.length} onClick={() => update.mutate(false)}>
      {summary ? `Add ${plural(pending.length, "new lecture")}` : "Build the summary"}
    </Button>
  );

  if (!summary) {
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card">
        <EmptyState icon={<ScrollText className="size-7" />} title="A summary that grows with the course" action={pending.length ? updateButton : undefined}>
          {!can.explain
            ? "This course doesn't have a summary yet. Build one on the computer, then export the course again."
            : pending.length
            ? `Built from the lecture overviews (${plural(pending.length, "lecture")} so far), not the slides, so it's one small AI call. Each time you add lectures, only the new ones are read.`
            : "The summary is built from the lecture overviews. Open a slide deck (or use Explain all) to make its overview first."}
          {can.explain && !aiReady && <p className="mt-2">Set up an AI provider in Settings first.</p>}
          {err && <p className="mt-2 text-bad">{err.message}</p>}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {can.explain && (pending.length > 0 || missingOverview.length > 0 || err) && (
        <div className="rounded-2xl border border-line bg-surface-2 p-4 flex flex-wrap items-center gap-3 text-sm">
          <div className="flex-1 min-w-60 space-y-1">
            {pending.length > 0 && (
              <p>
                <b>{plural(pending.length, "lecture")}</b> new or changed since this summary: <span dir="auto">{pending.map((p) => p.title).join(", ")}</span>.
              </p>
            )}
            {missingOverview.length > 0 && (
              <p className="text-muted text-[13px]">
                {plural(missingOverview.length, "deck")} without a lecture overview yet (open {missingOverview.length === 1 ? "it" : "them"} to make one):{" "}
                {missingOverview.map((m, i) => (
                  <span key={m.docId}>
                    {i > 0 && ", "}
                    <Link to={deckLink(m.docId)} className="text-accent-ink hover:underline" dir="auto">{m.title}</Link>
                  </span>
                ))}
              </p>
            )}
            {err && <p className="text-bad flex items-center gap-1.5"><AlertCircle className="size-4" /> {err.message}</p>}
          </div>
          {pending.length > 0 && updateButton}
        </div>
      )}

      <section className="rounded-3xl bg-surface border border-line shadow-card p-6">
        <h2 className="font-display text-2xl font-semibold mb-3">The course so far</h2>
        <div className="prose-study">
          <Markdown>{summary.overview}</Markdown>
        </div>
      </section>

      {summary.themes.length > 0 && (
        <section>
          <h2 className="font-display text-xl font-semibold mb-3">Threads through the course</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {summary.themes.map((t) => (
              <div key={t.name} className="rounded-2xl bg-surface border border-line shadow-card p-4">
                <div className="font-semibold" dir="auto">{t.name}</div>
                <p className="text-[13.5px] text-ink-2 mt-1" dir="auto">{t.description}</p>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {t.docIds.map((id) => (
                    <Link key={id} to={deckLink(id)} className="px-2 py-0.5 rounded-full bg-accent-soft text-accent-ink text-[12px] font-medium hover:brightness-95" dir="auto">
                      {titles.get(id) ?? "Lecture"}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="font-display text-xl font-semibold mb-3">Lecture by lecture</h2>
        <ol className="relative border-s-2 border-line ms-3 space-y-4">
          {summary.units.map((u, i) => (
            <li key={u.docId} className="ps-6 relative">
              <span className="absolute -start-[13px] top-1 size-6 rounded-full bg-accent text-white text-[12px] font-bold grid place-items-center dark:text-[oklch(0.18_0.02_265)]">{i + 1}</span>
              <div className="rounded-2xl bg-surface border border-line shadow-card p-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold" dir="auto">{u.title}</span>
                  <Link to={deckLink(u.docId)} className="text-[12.5px] text-accent-ink hover:underline inline-flex items-center gap-1" dir="auto">
                    {titles.get(u.docId) ?? "Open"} <ArrowRight className="size-3.5" />
                  </Link>
                </div>
                <div className="text-[14px] text-ink-2 mt-1.5">
                  <Markdown>{u.gist}</Markdown>
                </div>
                {u.buildsOn.length > 0 && (
                  <div className="text-[12px] text-muted mt-2" dir="auto">
                    Builds on: {u.buildsOn.map((id) => summary.units.find((x) => x.docId === id)?.title ?? titles.get(id) ?? "an earlier lecture").join(" · ")}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
        <span>
          Updated {new Date(summary.updatedAt).toLocaleDateString()} · {summary.generatedBy?.model ?? summary.usage.model}
          {summary.usage.costUsd ? ` · ${money(summary.usage.costUsd)} in all` : ""}
        </span>
        {can.explain && <Button size="sm" variant="ghost" className="ml-auto" icon={<RefreshCw className="size-3.5" />} loading={update.isPending} disabled={!aiReady} onClick={() => confirm("Rewrite the whole summary from every lecture overview?") && update.mutate(true)}>
          Rebuild from scratch
        </Button>}
      </div>
    </div>
  );
}
