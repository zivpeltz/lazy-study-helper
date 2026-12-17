import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleHelp, Check, X, Eye, Play, RotateCcw, ArrowRight } from "lucide-react";
import { api, type CourseDetail } from "../../lib/api";
import { cx, plural } from "../../lib/util";
import { Button, EmptyState, ProgressBar, Select, Spinner } from "../ui";
import { Markdown } from "../Markdown";
import type { QuizQuestion } from "../../../../shared/types";

type Scope = string; // "all" | "s:<sectionId>" | "d:<docId>"

/** Quiz yourself with the "check yourself" questions from the explanations: missed ones come back first. */
export function QuizTab({ data }: { data: CourseDetail }) {
  const courseId = data.course.id;
  const [scope, setScope] = useState<Scope>("all");
  const [size, setSize] = useState("10");
  const [round, setRound] = useState<{ questions: QuizQuestion[]; i: number; shown: boolean; typed: string; results: boolean[] } | null>(null);
  const scopeArg = scope.startsWith("s:") ? { sectionId: scope.slice(2) } : scope.startsWith("d:") ? { docId: scope.slice(2) } : {};
  const pool = useQuery({ queryKey: ["quiz-pool", courseId, scope], queryFn: () => api.quiz(courseId, { ...scopeArg, n: 1 }) });
  const start = useMutation({
    mutationFn: () => api.quiz(courseId, { ...scopeArg, n: Number(size) }),
    onSuccess: (r) => setRound({ questions: r.questions, i: 0, shown: false, typed: "", results: [] }),
  });
  const answer = useMutation({ mutationFn: ({ id, right }: { id: string; right: boolean }) => api.answerQuiz(courseId, id, right) });

  const decks = data.docs.filter((d) => d.role === "slides");
  const options = [
    { value: "all", label: "The whole course" },
    ...data.course.sections.filter((s) => decks.some((d) => d.sectionId === s.id)).map((s) => ({ value: `s:${s.id}`, label: `Section: ${s.title}` })),
    ...decks.map((d) => ({ value: `d:${d.id}`, label: `Deck: ${d.title}` })),
  ];

  if (!round) {
    const total = pool.data?.total ?? 0;
    const missed = pool.data ? Object.values(pool.data.records).filter((r) => !r.lastRight).length : 0;
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card p-6 max-w-2xl">
        <div className="flex items-start gap-3 mb-5">
          <div className="size-10 rounded-xl grid place-items-center bg-accent-soft text-accent-ink shrink-0"><CircleHelp className="size-5" /></div>
          <div>
            <h2 className="font-semibold text-[16px]">Quiz yourself</h2>
            <p className="text-[13px] text-muted mt-0.5">Questions from the "check yourself" part of each explained core slide. No AI call. Questions you missed come back first.</p>
          </div>
        </div>
        <div className="grid sm:grid-cols-[1fr_auto] gap-3">
          <Select value={scope} onChange={setScope} options={options} />
          <Select value={size} onChange={setSize} options={["5", "10", "20", "40"].map((n) => ({ value: n, label: `${n} questions` }))} />
        </div>
        <div className="flex items-center gap-3 mt-4">
          <Button variant="primary" icon={<Play className="size-4" />} disabled={!total} loading={start.isPending} onClick={() => start.mutate()}>
            Start
          </Button>
          <span className="text-[13px] text-muted">
            {pool.isLoading ? <Spinner className="size-4" /> : total ? `${plural(total, "question")} to draw from${missed ? `, ${missed} missed last time` : ""}` : "No questions yet: explain some slides first."}
          </span>
        </div>
      </div>
    );
  }

  const q = round.questions[round.i];
  const done = round.i >= round.questions.length;
  if (done) {
    const right = round.results.filter(Boolean).length;
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card max-w-2xl">
        <EmptyState
          icon={<Check className="size-7" />}
          title={`${right} of ${round.questions.length} right`}
          action={
            <>
              <Button variant="primary" icon={<RotateCcw className="size-4" />} loading={start.isPending} onClick={() => start.mutate()}>Another round</Button>
              <Button variant="ghost" onClick={() => setRound(null)}>Change scope</Button>
            </>
          }
        >
          {right === round.questions.length ? "All of them. Nice." : "The ones you missed come first in the next round."}
        </EmptyState>
      </div>
    );
  }

  const mark = (right: boolean) => {
    answer.mutate({ id: q.id, right });
    setRound({ ...round, i: round.i + 1, shown: false, typed: "", results: [...round.results, right] });
  };

  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center gap-3 text-[13px] text-muted">
        <span>Question {round.i + 1} of {round.questions.length}</span>
        <ProgressBar value={(round.i / round.questions.length) * 100} className="flex-1" />
        <button className="hover:text-ink" onClick={() => setRound(null)}>End</button>
      </div>
      <div className="rounded-3xl bg-surface border border-line shadow-card p-6 space-y-4" key={q.id}>
        <Link to={`/c/${courseId}/d/${q.docId}?p=${q.page}`} className="text-[12.5px] text-accent-ink hover:underline inline-flex items-center gap-1" dir="auto">
          {q.docTitle} · slide {q.page}: {q.slideTitle} <ArrowRight className="size-3.5" />
        </Link>
        <div className="text-[17px] font-medium leading-snug">
          <Markdown>{q.question}</Markdown>
        </div>
        <textarea
          value={round.typed}
          onChange={(e) => setRound({ ...round, typed: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !round.shown) {
              e.preventDefault();
              setRound({ ...round, shown: true });
            }
          }}
          rows={2}
          dir="auto"
          disabled={round.shown}
          placeholder="Answer in your head or type it here, then show the answer (Enter)"
          className="w-full rounded-2xl bg-surface-2 border border-line-2 p-3 text-[14px] outline-none focus:border-accent resize-y disabled:opacity-70"
        />
        {!round.shown ? (
          <Button icon={<Eye className="size-4" />} onClick={() => setRound({ ...round, shown: true })}>Show answer</Button>
        ) : (
          <div className="space-y-4 animate-rise">
            <div className="rounded-2xl bg-accent-soft/60 border border-line p-4 text-[14.5px]">
              <Markdown>{q.answer}</Markdown>
            </div>
            <div className="flex gap-2">
              <Button className={cx("flex-1")} icon={<X className="size-4" />} variant="danger" onClick={() => mark(false)}>Missed it</Button>
              <Button className="flex-1" icon={<Check className="size-4" />} variant="primary" onClick={() => mark(true)}>Got it</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
