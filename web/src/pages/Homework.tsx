import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Brain, Check, ChevronDown, FileText, RefreshCw, Sparkles } from "lucide-react";
import { api, can, type CourseDetail } from "../lib/api";
import { keys, useJobs, useLocalStorage, useSettings } from "../lib/hooks";
import { cx, hueStyle, money, plural, provenanceLabel, textDir } from "../lib/util";
import { Button, EmptyState, IconButton, Menu, MenuItem, ProgressBar, Select, Spinner } from "../components/ui";
import { GlossaryProvider } from "../components/glossary";
import { Markdown } from "../components/Markdown";
import { ThemeToggle } from "../components/Shell";
import { HomeworkContext, Peek, SlideLinks } from "../components/homework/parts";
import { LAYOUT, exerciseDir } from "../components/homework/layouts";
import { layoutsFor } from "../../../shared/study/homework";
import type { DocRecord, HomeworkExercise, HomeworkLayout, HomeworkSummary, JobInfo } from "../../../shared/types";

/** A homework, exercise by exercise: what it was, what it taught, each question with its answer. */
export function HomeworkPage({ detail, doc }: { detail: CourseDetail; doc: DocRecord }) {
  const qc = useQueryClient();
  const courseId = detail.course.id;
  const aiReady = can.explain && Boolean(useSettings().data?.aiReady);
  const state = useQuery({ queryKey: keys.homework(courseId, doc.id), queryFn: () => api.homework(courseId, doc.id) });
  const job = useJobs().data?.find((j) => j.type === "summarize-homework" && j.docId === doc.id);
  const start = useMutation({
    mutationFn: () => api.summarizeHomework(courseId, doc.id),
    onSuccess: (j) => {
      qc.setQueryData<JobInfo[]>(keys.jobs, (old) => [j, ...(old ?? []).filter((x) => x.id !== j.id)]);
      qc.invalidateQueries({ queryKey: keys.jobs });
    },
  });
  const pair = useMutation({
    mutationFn: (solutionId: string | null) => api.updateDoc(courseId, doc.id, { solutionId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.homework(courseId, doc.id) });
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
    },
  });
  const [recall, setRecall] = useState(false);
  const running = job?.status === "running";
  const summary = state.data?.summary;
  const failed = job?.status === "error" ? (job.error ?? "Something went wrong. Try again.") : null;

  const solutionPicker = (
    <label className="inline-flex items-center gap-2 text-[13px] text-muted">
      Solution
      <Select
        value={state.data?.solutionId ?? ""}
        onChange={(v) => pair.mutate(v || null)}
        className="h-9 w-56"
        options={[
          { value: "", label: "None" },
          ...detail.docs.filter((d) => d.id !== doc.id && d.role !== "slides" && d.status === "ready").map((d) => ({ value: d.id, label: d.title })),
        ]}
      />
    </label>
  );

  return (
    <GlossaryProvider courseId={courseId}>
      <div style={hueStyle(detail.course.hue)} className="h-full flex flex-col">
        <header className="relative z-30 h-14 shrink-0 flex items-center gap-2 px-3 border-b border-line bg-surface/80 backdrop-blur-xl">
          <Link to={`/c/${courseId}`} aria-label="Back to the course" className="size-9 shrink-0 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2">
            <ArrowLeft className="size-[18px]" />
          </Link>
          <div className="min-w-0 leading-tight">
            <div className="text-[11.5px] text-muted truncate" dir="auto">{detail.course.name}</div>
            <div className="text-[14.5px] font-semibold truncate" dir="auto">{doc.title}</div>
          </div>
          <div className="ms-auto flex items-center gap-1">
            {summary && !running && (
              <Button size="sm" variant={recall ? "primary" : "ghost"} aria-pressed={recall} icon={<Brain className="size-4" />} title="Hide the answers and try to remember them" onClick={() => setRecall(!recall)}>
                <span className="max-sm:sr-only">Recall</span>
              </Button>
            )}
            <Link to={`/c/${courseId}/d/${doc.id}?p=1`}>
              <Button size="sm" variant="ghost" icon={<FileText className="size-4" />}><span className="max-sm:sr-only">Original</span></Button>
            </Link>
            {summary && !running && aiReady && (
              <IconButton label="Summarize again" onClick={() => confirm("Summarize this homework again? It replaces this summary and uses your AI.") && start.mutate()}>
                <RefreshCw className="size-[17px]" />
              </IconButton>
            )}
            <ThemeToggle />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          {state.isLoading ? (
            <div className="py-24 grid place-items-center"><Spinner /></div>
          ) : running ? (
            <div className="max-w-md mx-auto py-24 px-6 text-center">
              <Spinner className="size-7 mx-auto" />
              <p className="mt-4 font-medium">{job.message}</p>
              {job.total > 1 && <ProgressBar className="mt-4" value={(job.done / job.total) * 100} />}
              <p className="mt-2 text-sm text-muted">You can leave this page; it keeps going.</p>
              <Button size="sm" variant="ghost" className="mt-4" onClick={() => api.cancelJob(job.id).then(() => qc.invalidateQueries({ queryKey: keys.jobs }))}>Cancel</Button>
            </div>
          ) : !summary ? (
            <div className="max-w-xl mx-auto py-10">
              <EmptyState
                icon={<Sparkles className="size-6" />}
                title="Not summarized yet"
                action={can.explain && <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!aiReady} loading={start.isPending} onClick={() => start.mutate()}>Summarize</Button>}
              >
                Get what this homework was about, what it taught, and each question with its answer in short.
                {can.explain && !aiReady && <p className="mt-2">Set up an AI provider in <Link to="/settings" className="text-accent-ink underline">Settings</Link> first.</p>}
              </EmptyState>
              {failed && <p role="alert" className="text-center text-sm text-bad px-6 -mt-6 mb-6">{failed}</p>}
              {can.editCourse && (
                <div className="text-center px-6">
                  {solutionPicker}
                  <p className="text-[12.5px] text-muted mt-2">{state.data?.solutionId ? "Answers will come from this file." : "Without a solution file, the AI works the answers out and marks them as its own."}</p>
                </div>
              )}
            </div>
          ) : (
            <>
              {(state.data!.stale || failed) && (
                <div className="max-w-4xl mx-auto mt-6 px-4">
                  <div className="rounded-2xl bg-warn/12 border border-warn/30 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
                    <span className="flex-1 min-w-52" role={failed ? "alert" : undefined}>{failed ?? (state.data!.solutionId ? "The solution changed since this was written." : "This was written with a solution you've since removed.")}</span>
                    {aiReady && <Button size="sm" loading={start.isPending} onClick={() => start.mutate()}>Summarize again</Button>}
                  </div>
                </div>
              )}
              <Summary key={summary.createdAt} courseId={courseId} doc={doc} summary={summary} recall={recall} />
              <footer className="max-w-4xl mx-auto px-4 pb-16 flex flex-wrap items-center gap-x-4 gap-y-3 text-[12px] text-muted">
                {can.editCourse && solutionPicker}
                <span dir="ltr">{summary.usage.model} · {money(summary.usage.costUsd)}{summary.generatedBy && ` · ${provenanceLabel(summary.generatedBy)}`}</span>
              </footer>
            </>
          )}
        </div>
      </div>
    </GlossaryProvider>
  );
}

function Summary({ courseId, doc, summary, recall }: { courseId: string; doc: DocRecord; summary: HomeworkSummary; recall: boolean }) {
  const [params] = useSearchParams();
  const pages = useQuery({ queryKey: keys.doc(courseId, doc.id), queryFn: () => api.doc(courseId, doc.id) }).data?.pages ?? [];
  const [shown, setShown] = useState<Set<string>>(new Set());
  useEffect(() => setShown(new Set()), [recall]);
  // "Show as…" choices, kept for this version of the summary.
  const [chosen, setChosen] = useLocalStorage<Record<string, HomeworkLayout>>(`lsh-hw-layouts:${doc.id}:${summary.createdAt}`, {});
  const ctx = useMemo(() => ({ courseId, doc, pages, recall, shown, show: (id: string) => setShown((s) => new Set(s).add(id)) }), [courseId, doc, pages, recall, shown]);
  const layoutOf = (ex: HomeworkExercise) => layoutsFor(ex).find((l) => l === chosen[ex.id]) ?? ex.layout;
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const wanted = params.get("ex");
  useEffect(() => {
    if (wanted) document.getElementById(wanted)?.scrollIntoView({ block: "start" });
  }, [wanted]);
  const dir = textDir(`${summary.title} ${summary.whatHappened}`);

  return (
    <HomeworkContext.Provider value={ctx}>
      <div className="max-w-4xl mx-auto px-4 pt-10 pb-10">
        <section dir={dir}>
          <h1 className="font-display text-[32px] sm:text-[40px] font-semibold leading-[1.1] text-balance">{summary.title}</h1>
          <Markdown className="mt-4 text-[16px]! max-w-[68ch]">{summary.whatHappened}</Markdown>
          {summary.taught.length > 0 && (
            <>
              <h2 className="mt-8 font-semibold text-accent-ink">What it taught</h2>
              <ul className="mt-2 divide-y divide-line">
                {summary.taught.map((t, i) => (
                  <li key={i} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Markdown className="flex-1 min-w-60">{t.idea}</Markdown>
                    <SlideLinks slides={t.slides} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <nav aria-label="Exercises" dir={dir} className="mt-9 flex flex-wrap gap-2">
          {summary.exercises.map((ex) => {
            const { Icon, label } = LAYOUT[layoutOf(ex)];
            return (
              <button
                key={ex.id}
                onClick={() => goTo(ex.id)}
                style={{ flexGrow: Math.min(6, Math.max(1, ex.parts.length)) }}
                className="basis-36 min-h-24 text-start rounded-2xl border border-line bg-surface p-3.5 flex flex-col hover:border-accent hover:bg-accent-soft/40 transition"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display text-xl font-semibold truncate" dir="auto">{ex.label}</span>
                  <Icon className="size-4 shrink-0 text-accent" aria-label={label} />
                </span>
                <span className="mt-auto text-[13px] font-medium" dir="auto">{ex.topic || ex.title}</span>
                {ex.parts.length > 1 && <span className="text-[11.5px] text-muted" dir="ltr">{plural(ex.parts.length, "part")}</span>}
              </button>
            );
          })}
        </nav>

        <div className="mt-12 space-y-14">
          {summary.exercises.map((ex) => (
            <Exercise key={ex.id} ex={ex} layout={layoutOf(ex)} onLayout={(l) => setChosen({ ...chosen, [ex.id]: l })} />
          ))}
        </div>
      </div>
    </HomeworkContext.Provider>
  );
}

function Exercise({ ex, layout, onLayout }: { ex: HomeworkExercise; layout: HomeworkLayout; onLayout: (l: HomeworkLayout) => void }) {
  const { View, Icon, label } = LAYOUT[layout];
  const options = layoutsFor(ex);
  return (
    <section id={ex.id} dir={exerciseDir(ex)} className="scroll-mt-6" aria-label={`${ex.label}: ${ex.title}`}>
      <div className="flex items-start gap-4 border-t-2 border-ink pt-4">
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-2xl font-semibold leading-tight text-balance">
            <bdi className="text-accent-ink">{ex.label}</bdi> <bdi>{ex.title}</bdi>
          </h2>
          <Markdown className="mt-1.5 text-ink-2! max-w-[68ch]">{ex.gist}</Markdown>
        </div>
        {options.length > 1 ? (
          <Menu
            label={`Show ${ex.label} as`}
            trigger={
              <span title={ex.layoutReason || undefined} className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-bg-2 cursor-pointer whitespace-nowrap">
                <Icon className="size-4" /> <span className="max-sm:sr-only">{label}</span> <ChevronDown className="size-3.5" />
              </span>
            }
          >
            {(close) =>
              options.map((l) => (
                <MenuItem key={l} icon={<Check className={cx("size-4", l !== layout && "invisible")} />} onClick={() => { close(); onLayout(l); }}>
                  {LAYOUT[l].label}
                </MenuItem>
              ))
            }
          </Menu>
        ) : null}
      </div>
      <div className="mt-2 mb-5 flex flex-wrap items-center gap-2">
        <SlideLinks slides={ex.slides} />
        <Peek where={ex.where} name={`${ex.label} ${ex.title}`} />
      </div>
      <View ex={ex} />
    </section>
  );
}
