import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bot, Check, Clock3, Coffee, FileText, PencilLine, Sparkles } from "lucide-react";
import { api, can, type CourseDetail } from "../lib/api";
import { keys, useJobs, useSettings } from "../lib/hooks";
import { cx, hueStyle, money, plural, provenanceLabel } from "../lib/util";
import { attemptItems, byTopic, helpUsed, isAnswered, tally, toRetry, type HelpUsed } from "../../../shared/study/practice";
import { Button, EmptyState, Modal, PageImage, ProgressBar, Segmented, Select, Spinner } from "../components/ui";
import { ThemeToggle } from "../components/Shell";
import { Markdown } from "../components/Markdown";
import { HomeworkContext } from "../components/homework/parts";
import { Question, itemName } from "../components/exam/Question";
import { useAttempt } from "../components/exam/useAttempt";
import type { DocRecord, ExamAnswer, ExamAttempt, ExamItem, ExamPaper, HelpLevel, HomeworkSlide, JobInfo } from "../../../shared/types";

/** Practising a past exam at your own pace: a board of its questions, then one at a time. What a
 *  question is about, and everything else that could help, stays hidden until it's asked for. */
export function ExamPage({ detail, doc }: { detail: CourseDetail; doc: DocRecord }) {
  const qc = useQueryClient();
  const courseId = detail.course.id;
  const [params, setParams] = useSearchParams();
  const aiReady = can.explain && Boolean(useSettings().data?.aiReady);
  const state = useQuery({ queryKey: keys.exam(courseId, doc.id), queryFn: () => api.exam(courseId, doc.id), staleTime: Infinity });
  const pages = useQuery({ queryKey: keys.doc(courseId, doc.id), queryFn: () => api.doc(courseId, doc.id) }).data?.pages;
  const job = useJobs().data?.find((j) => j.type === "prepare-exam" && j.docId === doc.id);
  const { save, setHelp, restart, mark, answerNow } = useAttempt(courseId, doc.id);
  const prepare = useMutation({
    mutationFn: () => api.prepareExam(courseId, doc.id),
    onSuccess: (j) => {
      qc.setQueryData<JobInfo[]>(keys.jobs, (old) => [j, ...(old ?? []).filter((x) => x.id !== j.id)]);
      qc.invalidateQueries({ queryKey: keys.jobs });
    },
  });
  const pair = useMutation({
    mutationFn: (solutionId: string | null) => api.updateDoc(courseId, doc.id, { solutionId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.exam(courseId, doc.id) });
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
    },
  });
  const ctx = useMemo(() => ({ courseId, doc, pages: pages ?? [], recall: false, shown: new Set<string>(), show: () => {} }), [courseId, doc, pages]);

  const running = job?.status === "running";
  const failed = job?.status === "error" ? (job.error ?? "Something went wrong. Try again.") : null;
  const paper = state.data?.paper;
  const attempt = state.data?.attempt ?? null;
  const help = attempt?.help ?? "ask";
  const items = paper ? attemptItems(paper.items, attempt) : [];
  const at = items.findIndex((i) => i.id === params.get("q"));
  const results = params.get("view") === "results";
  const open = (next: Record<string, string>) => setParams(next);

  const again = () => confirm("Prepare this exam again? It uses your AI, and your answers so far are set aside.") && prepare.mutate();
  const solutionPicker = can.editCourse && (
    <label className="inline-flex items-center gap-2 text-[13px] text-muted">
      Solution
      <Select
        value={state.data?.solutionId ?? ""}
        onChange={(v) => pair.mutate(v || null)}
        className="h-9 w-56"
        options={[{ value: "", label: "None" }, ...detail.docs.filter((d) => d.id !== doc.id && d.role !== "slides" && d.status === "ready").map((d) => ({ value: d.id, label: d.title }))]}
      />
    </label>
  );

  return (
    <div style={hueStyle(detail.course.hue)} className="h-full flex flex-col">
      <header className="relative z-30 h-14 shrink-0 flex items-center gap-2 px-3 border-b border-line bg-surface/80 backdrop-blur-xl">
        <Link to={at >= 0 || results ? `/c/${courseId}/d/${doc.id}` : `/c/${courseId}/study?tab=exams`} aria-label={at >= 0 || results ? "All questions" : "Past exams"} className="size-9 shrink-0 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2">
          <ArrowLeft className="size-[18px]" />
        </Link>
        <div className="min-w-0 leading-tight">
          <div className="text-[11.5px] text-muted truncate" dir="auto">{detail.course.name}</div>
          <div className="text-[14.5px] font-semibold truncate" dir="auto">{doc.title}</div>
        </div>
        <div className="ms-auto flex items-center gap-1">
          <Link to={`/c/${courseId}/d/${doc.id}?p=1`}><Button size="sm" variant="ghost" icon={<FileText className="size-4" />}><span className="max-sm:sr-only">Original</span></Button></Link>
          <ThemeToggle />
        </div>
      </header>

      <HomeworkContext.Provider value={ctx}>
        <main className="flex-1 min-h-0 overflow-y-auto">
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
          ) : !paper ? (
            <div className="max-w-xl mx-auto py-10">
              <EmptyState
                icon={<PencilLine className="size-6" />}
                title="Practise this exam"
                action={can.explain && <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!aiReady} loading={prepare.isPending} onClick={() => prepare.mutate()}>Get it ready</Button>}
              >
                The AI goes through the exam once and sets up its questions, with help and answers that stay hidden until you ask.
                {can.explain && !aiReady && <p className="mt-2">Set up an AI provider in <Link to="/settings" className="text-accent-ink underline">Settings</Link> first.</p>}
              </EmptyState>
              {failed && <p role="alert" className="text-center text-sm text-bad px-6 -mt-6 mb-6">{failed}</p>}
              <div className="text-center px-6">{solutionPicker}<p className="text-[12.5px] text-muted mt-2">{state.data?.solutionId ? "Answers will come from this file." : "Without a solution file, the AI works the answers out and marks them as its own."}</p></div>
            </div>
          ) : at >= 0 ? (
            <Question
              key={items[at].id}
              detail={detail}
              item={items[at]}
              answer={attempt?.answers[items[at].id]}
              answerNow={() => answerNow(items[at].id)}
              help={help}
              at={at}
              total={items.length}
              aiReady={aiReady}
              save={(p) => save(items[at].id, p)}
              mark={() => mark([items[at].id])}
              go={(by) => open(by === null ? {} : { q: items[at + by].id })}
            />
          ) : results ? (
            <Results paper={paper} items={items} attempt={attempt} aiReady={aiReady} mark={mark} onOpen={(id) => open({ q: id })} onAgain={(only) => restart(only).then(() => open({}), () => {})} />
          ) : (
            <div className="max-w-3xl mx-auto px-5 pt-9 pb-16">
              {(state.data!.stale || failed) && (
                <div className="mb-7 rounded-2xl bg-warn/12 border border-warn/30 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
                  <span className="flex-1 min-w-52" role={failed ? "alert" : undefined}>{failed ?? "The solution changed since this was prepared."}</span>
                  {aiReady && <Button size="sm" loading={prepare.isPending} onClick={again}>Prepare again</Button>}
                </div>
              )}
              <Board detail={detail} paper={paper} items={items} attempt={attempt} help={help} onHelp={setHelp} onOpen={(id) => open({ q: id })} onResults={() => open({ view: "results" })} />
              <footer className="mt-14 flex flex-wrap items-center gap-x-4 gap-y-3 text-[12px] text-muted">
                {solutionPicker}
                <span dir="ltr">{paper.usage.model} · {money(paper.usage.costUsd)}{paper.generatedBy && ` · ${provenanceLabel(paper.generatedBy)}`}</span>
                {aiReady && !state.data!.stale && <button className="underline hover:text-ink" onClick={again}>Prepare again</button>}
              </footer>
            </div>
          )}
        </main>
      </HomeworkContext.Provider>
    </div>
  );
}

type Status = "new" | "started" | "later" | "done";
const statusOf = (a: ExamAnswer | undefined): Status => (a?.status ?? (isAnswered(a) ? "started" : "new"));
const STATUS: Record<Status, string> = { new: "not started", started: "started", later: "for later", done: "done" };

const HELP: { value: HelpLevel; label: string; says: string }[] = [
  { value: "none", label: "No help", says: "The help button is gone. Turn it back on any time." },
  { value: "ask", label: "Ask me first", says: "Help is one button away, and shows nothing until you choose what." },
  { value: "open", label: "Open book", says: "The course material sits beside each question from the start." },
];

function Board({ detail, paper, items, attempt, help, onHelp, onOpen, onResults }: { detail: CourseDetail; paper: ExamPaper; items: ExamItem[]; attempt: ExamAttempt | null; help: HelpLevel; onHelp: (h: HelpLevel) => void; onOpen: (id: string) => void; onResults: () => void }) {
  const [warm, setWarm] = useState(false);
  const answers = attempt?.answers ?? {};
  const questions = [...new Set(items.map((i) => i.question))].map((q) => ({ q, parts: items.filter((i) => i.question === q) }));
  const next = items.find((i) => statusOf(answers[i.id]) === "started") ?? items.find((i) => statusOf(answers[i.id]) === "new") ?? items.find((i) => statusOf(answers[i.id]) === "later");
  const any = items.some((i) => answers[i.id]);
  return (
    <>
      <h1 className="font-display text-[34px] font-semibold leading-tight">{attempt?.only ? "Another go" : "Take your time"}</h1>
      <p className="mt-2 text-ink-2 max-w-[60ch]">
        {plural(items.length, "thing")} to answer, in any order. No clock, and nothing is lost if you stop.
        {paper.minutes && ` (In the exam room it's ${paper.minutes} minutes.)`}
      </p>
      {(paper.rule || paper.instructions) && <Markdown noTerms className="mt-3 text-[14px]! text-muted!">{[paper.rule, paper.instructions].filter(Boolean).join("\n\n")}</Markdown>}

      <div className="mt-6 flex flex-wrap gap-2">
        {next && <Button variant="primary" onClick={() => onOpen(next.id)}>{any ? "Carry on" : "Start"}</Button>}
        {any && <Button variant={next ? "secondary" : "primary"} onClick={onResults}>See how it went</Button>}
        <Button variant="ghost" icon={<Coffee className="size-4" />} onClick={() => setWarm(true)}>Warm up</Button>
      </div>

      <ul className="mt-9 grid gap-3 sm:grid-cols-2">
        {questions.map(({ q, parts }) => (
          <li key={q} className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-xl font-semibold" dir="auto">{q}</h2>
              <span className="text-[13px] text-muted">{plural(parts.reduce((n, p) => n + p.points, 0), "point")}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {parts.map((p) => {
                const s = statusOf(answers[p.id]);
                return (
                  <button
                    key={p.id}
                    onClick={() => onOpen(p.id)}
                    aria-label={`Question ${itemName(p)}, ${STATUS[s]}`}
                    className={cx(
                      "min-w-12 h-11 px-3 rounded-xl border-2 inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold transition hover:border-accent",
                      s === "done" ? "border-good/50 bg-good/12" : s === "started" ? "border-accent bg-accent-soft" : s === "later" ? "border-dashed border-line-2 text-muted" : "border-line-2",
                    )}
                  >
                    {(p.part || s === "new") && <span dir="auto">{p.part || "Open"}</span>}
                    {s === "done" ? <Check className="size-4 text-good" /> : s === "started" ? <PencilLine className="size-4 text-accent-ink" /> : s === "later" ? <Clock3 className="size-4" /> : null}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      <section className="mt-9">
        <h2 className="font-semibold mb-2">Help while you work</h2>
        <Segmented value={help} onChange={onHelp} options={HELP.map(({ value, label }) => ({ value, label }))} />
        <p className="mt-2 text-[13px] text-muted">{HELP.find((h) => h.value === help)!.says}</p>
      </section>
      <WarmUp open={warm} onClose={() => setWarm(false)} detail={detail} items={items} />
    </>
  );
}

/** The whole exam's slides in course order, so they don't say which question they're for. */
function WarmUp({ open, onClose, detail, items }: { open: boolean; onClose: () => void; detail: CourseDetail; items: ExamItem[] }) {
  const slides = useMemo(() => {
    const sure = items.filter((i) => !i.slidesWeak);
    const all = new Map<string, HomeworkSlide>();
    for (const i of sure.length ? sure : items) for (const s of i.slides) all.set(`${s.docId}:${s.page}`, s);
    const sections = detail.course.sections.map((s) => s.id);
    const place = (s: HomeworkSlide) => {
      const d = detail.docs.find((x) => x.id === s.docId);
      return d ? [d.sectionId ? sections.indexOf(d.sectionId) : sections.length, d.order, s.page] : null;
    };
    return [...all.values()]
      .flatMap((s) => { const at = place(s); return at ? [{ s, at }] : []; })
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.s.page - b.s.page)
      .map((x) => x.s);
  }, [detail, items]);
  return (
    <Modal open={open} onClose={onClose} wide title="Warm up" subtitle="Slides the whole exam draws on, in course order. They don't say which question they're for.">
      {slides.length ? (
        <ul className="grid sm:grid-cols-2 gap-4 max-h-[65vh] overflow-y-auto">
          {slides.map((s) => (
            <li key={`${s.docId}-${s.page}`}>
              <Link to={`/c/${detail.course.id}/d/${s.docId}?p=${s.page}`} className="block group">
                <div className="relative rounded-xl overflow-hidden border border-line bg-white group-hover:border-accent" style={{ aspectRatio: String(detail.docs.find((d) => d.id === s.docId)?.aspect ?? 16 / 9) }}>
                  <PageImage courseId={detail.course.id} docId={s.docId} page={s.page} width={640} loading="lazy" className="absolute inset-0 size-full object-contain" />
                </div>
                <div className="mt-1.5 text-[13.5px] font-medium" dir="auto">{s.title}</div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No slides in this course match the exam yet.</p>
      )}
    </Modal>
  );
}

const USED: Record<HelpUsed, string> = { alone: "on your own", nudge: "with a nudge", material: "with real help" };

function Results({ paper, items, attempt, aiReady, mark, onOpen, onAgain }: { paper: ExamPaper; items: ExamItem[]; attempt: ExamAttempt | null; aiReady: boolean; mark: (ids: string[]) => Promise<void>; onOpen: (id: string) => void; onAgain: (only?: string[]) => void }) {
  const answers = attempt?.answers ?? {};
  const unmarked = items.filter((i) => isAnswered(answers[i.id]) && !answers[i.id].mark);
  const total = tally(items, answers);
  const topics = byTopic(items, answers);
  const retry = toRetry(items, answers);
  const ask = useMutation({ mutationFn: () => mark(unmarked.map((i) => i.id)) });
  const worked = items.filter((i) => answers[i.id]);
  return (
    <div className="max-w-2xl mx-auto px-5 pt-9 pb-16">
      <h1 className="font-display text-[34px] font-semibold leading-tight">How it went</h1>
      {total.max > 0 ? (
        <p className="mt-2 text-lg"><b className="tabular-nums">{total.points} of {total.max}</b> points on what's been marked so far.</p>
      ) : (
        <p className="mt-2 text-ink-2">Nothing is marked yet. Open a question to check it yourself{aiReady ? ", or have the AI mark what you wrote" : ""}.</p>
      )}
      {paper.rule && <p className="mt-1 text-[13.5px] text-muted" dir="auto">{paper.rule}</p>}
      {unmarked.length > 0 && aiReady && <Button className="mt-4" icon={<Bot className="size-4" />} loading={ask.isPending} onClick={() => ask.mutate()}>Have the AI mark {plural(unmarked.length, "answer")}</Button>}

      {topics.length > 0 && (
        <section className="mt-9">
          <h2 className="font-semibold">By topic</h2>
          <ul className="mt-3 space-y-3">
            {topics.map((t) => (
              <li key={t.topic}>
                <div className="flex justify-between gap-4 text-[14px]"><span dir="auto">{t.topic || "Other"}</span><span className="text-muted tabular-nums">{t.points} of {t.max}</span></div>
                <ProgressBar className="mt-1" value={(t.points / (t.max || 1)) * 100} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {worked.length > 0 && (
        <section className="mt-9">
          <h2 className="font-semibold">By question</h2>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {worked.map((i) => (
              <li key={i.id}>
                <button onClick={() => onOpen(i.id)} className="w-full min-h-11 flex items-center gap-4 text-start text-[14px] hover:bg-bg-2 px-1">
                  <b className="min-w-12" dir="auto">{itemName(i)}</b>
                  <span className="text-muted flex-1">{isAnswered(answers[i.id]) || answers[i.id].opened ? USED[helpUsed(answers[i.id])] : "not answered"}</span>
                  <span className="tabular-nums">{answers[i.id].mark ? `${answers[i.id].mark!.points} of ${i.points}` : <span className="text-muted">not marked</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-8 flex flex-wrap gap-2">
        {retry.length > 0 && <Button variant="primary" onClick={() => onAgain(retry.map((i) => i.id))}>Another go at {plural(retry.length, "question")}</Button>}
        <Button onClick={() => confirm("Start the whole exam again? Your answers so far are set aside.") && onAgain()}>Start over</Button>
      </div>
    </div>
  );
}
