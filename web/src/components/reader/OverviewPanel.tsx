import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Compass, Sparkles, BookOpen, ListOrdered, GraduationCap, RefreshCw, AlertCircle } from "lucide-react";
import { api, can } from "../../lib/api";
import { keys } from "../../lib/hooks";
import { Markdown } from "../Markdown";
import { Button, Spinner } from "../ui";
import { money, cx, textDir } from "../../lib/util";
import type { MaterialTarget } from "./MaterialViewer";

export function OverviewPanel({
  courseId,
  docId,
  page,
  hasKey,
  onGo,
  onOpenMaterial,
}: {
  courseId: string;
  docId: string;
  page: number;
  hasKey: boolean;
  onGo: (page: number) => void;
  onOpenMaterial: (t: MaterialTarget) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: keys.overview(courseId, docId),
    queryFn: () => api.overview(courseId, docId),
  });
  const gen = useMutation({
    meta: { inlineError: true }, // shown next to the button, not as a toast
    mutationFn: (force: boolean) => api.makeOverview(courseId, docId, force),
    onSuccess: (o) => qc.setQueryData(keys.overview(courseId, docId), o),
  });
  const o = q.data;

  if (q.isLoading) return <div className="grid place-items-center h-40"><Spinner /></div>;
  if (!o) {
    return (
      <div className="p-6">
        <div className="rounded-3xl border border-dashed border-line-2 p-8 text-center">
          <Compass className="size-7 mx-auto text-accent mb-3" />
          <h3 className="font-display text-lg font-semibold">Lecture overview</h3>
          <p className="text-sm text-muted mt-1">The big picture before you dive in: what this lecture is about, key concepts, and which pages of your material go with it.</p>
          {gen.error && (
            <div className="mt-4 text-sm text-bad flex items-center justify-center gap-1.5">
              <AlertCircle className="size-4" /> {(gen.error as Error).message}
            </div>
          )}
          {can.explain && <Button variant="primary" className="mt-4" disabled={!hasKey} loading={gen.isPending} icon={<Sparkles className="size-4" />} onClick={() => gen.mutate(false)}>
            {gen.isPending ? "Reading the whole lecture…" : "Generate overview"}
          </Button>}
        </div>
      </div>
    );
  }

  const currentPart = [...o.outline].reverse().find((p) => p.page <= page);

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-5 space-y-6 animate-rise">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-accent-ink mb-1.5">This lecture</div>
          <h2 className="font-display text-2xl font-semibold leading-tight" dir={textDir(o.title)}>{o.title}</h2>
        </div>
        <Markdown>{o.summary}</Markdown>

        {o.outline.length > 0 && (
          <Block icon={<ListOrdered className="size-3.5" />} title="Parts">
            <ol className="space-y-1">
              {o.outline.map((p, i) => (
                <li key={i}>
                  <button
                    onClick={() => onGo(p.page)}
                    className={cx(
                      "w-full text-start flex items-center gap-3 rounded-xl px-3 py-2 transition",
                      currentPart === p ? "bg-accent-soft text-accent-ink" : "hover:bg-surface-2",
                    )}
                    dir={textDir(p.title)}
                  >
                    <span className="text-xs tabular-nums text-muted w-10 shrink-0">p.{p.page}</span>
                    <span className="text-[13.5px] font-medium">{p.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </Block>
        )}

        {o.keyConcepts.length > 0 && (
          <Block icon={<Sparkles className="size-3.5" />} title="Key concepts">
            <div className="grid gap-2">
              {o.keyConcepts.map((k) => (
                <div key={k.term} className="rounded-xl bg-surface-2 border border-line px-3 py-2.5" dir={textDir(`${k.term} ${k.explanation}`)}>
                  <div className="text-[13.5px] font-semibold">{k.term}</div>
                  <Markdown className="!text-[13px] text-ink-2 mt-0.5">{k.explanation}</Markdown>
                </div>
              ))}
            </div>
          </Block>
        )}

        {o.prerequisites.length > 0 && (
          <Block icon={<GraduationCap className="size-3.5" />} title="You should already know">
            <div className="prose-study !text-[13.5px]">
              <ul>
                {o.prerequisites.map((p) => (
                  <li key={p} dir={textDir(p)}>{p}</li>
                ))}
              </ul>
            </div>
          </Block>
        )}

        <Block icon={<BookOpen className="size-3.5" />} title="Read alongside">
          {o.relevantMaterial.length ? (
            <div className="space-y-2">
              {o.relevantMaterial.map((r, i) => (
                <button
                  key={i}
                  onClick={() => onOpenMaterial({ courseId, docId: r.docId, page: r.fromPage, pageEnd: r.toPage, title: r.docTitle })}
                  className="w-full text-left rounded-xl border border-line hover:border-accent/50 hover:bg-surface-2 p-3 transition"
                >
                  <div className="text-[13px] font-semibold" dir="auto">
                    {r.docTitle} <span className="text-muted font-normal">· pp. {r.fromPage}–{r.toPage}</span>
                  </div>
                  <div className="text-[12.5px] text-muted mt-0.5" dir="auto">{r.why}</div>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted">No matching written material. {can.explain && "Add a book or summary on the course page and regenerate."}</p>
          )}
        </Block>

        <div className="flex items-center justify-between pt-2 border-t border-line">
          <span className="text-[11.5px] text-muted">{o.usage.model}{o.usage.costUsd ? ` · ${money(o.usage.costUsd)}` : ""}</span>
          {can.explain && (
            <Button size="sm" variant="ghost" loading={gen.isPending} icon={<RefreshCw className="size-3.5" />} onClick={() => gen.mutate(true)}>
              Regenerate
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Block({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted mb-2">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}
