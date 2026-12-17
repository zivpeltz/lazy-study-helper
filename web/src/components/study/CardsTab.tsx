import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Play, RotateCcw, ArrowRight } from "lucide-react";
import { api } from "../../lib/api";
import { cx, plural } from "../../lib/util";
import { Button, EmptyState, Kbd, ProgressBar, Spinner } from "../ui";
import { Markdown } from "../Markdown";
import { TermName } from "../glossary";
import { intervalLabel } from "../../../../shared/srs";
import type { CardGrade, CardState, GlossaryEntry } from "../../../../shared/types";

type Card = { entry: GlossaryEntry; state: CardState | null };

const GRADES: { grade: CardGrade; label: string; key: string; cls: string }[] = [
  { grade: "again", label: "Again", key: "1", cls: "bg-bad/10 text-bad border-bad/20" },
  { grade: "hard", label: "Hard", key: "2", cls: "bg-warn/10 text-warn border-warn/20" },
  { grade: "good", label: "Good", key: "3", cls: "bg-good/10 text-good border-good/20" },
  { grade: "easy", label: "Easy", key: "4", cls: "bg-accent-soft text-accent-ink border-transparent" },
];

/** Flashcards from the course dictionary, scheduled with spaced repetition. */
export function CardsTab({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["cards", courseId], queryFn: () => api.cards(courseId) });
  const [session, setSession] = useState<{ queue: Card[]; i: number; flipped: boolean; done: number } | null>(null);
  const review = useMutation({ mutationFn: ({ id, grade }: { id: string; grade: CardGrade }) => api.reviewCard(courseId, id, grade) });
  const reset = useMutation({ mutationFn: () => api.resetStudy(courseId, "cards"), onSuccess: () => qc.invalidateQueries({ queryKey: ["cards", courseId] }) });

  const card = session?.queue[session.i];
  const grade = (g: CardGrade) => {
    if (!session || !card) return;
    review.mutate({ id: card.entry.id, grade: g });
    // "Again" comes back at the end of this session.
    const queue = g === "again" ? [...session.queue, { ...card, state: null }] : session.queue;
    setSession({ queue, i: session.i + 1, flipped: false, done: session.done + (g === "again" ? 0 : 1) });
  };

  useEffect(() => {
    if (!session || !card) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!session.flipped) setSession({ ...session, flipped: true });
      } else if (session.flipped) {
        const g = GRADES.find((x) => x.key === e.key);
        if (g) grade(g.grade);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!q.data) return <div className="py-16 grid place-items-center"><Spinner /></div>;
  const d = q.data;

  if (!session || !card) {
    const finished = session && !card;
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card max-w-2xl">
        <EmptyState
          icon={<Layers className="size-7" />}
          title={finished ? `Done: ${plural(session.done, "card")} reviewed` : d.cards.length ? `${d.due} due · ${Math.min(d.fresh, d.cards.length - d.due)} new` : d.total ? "Nothing due right now" : "No flashcards yet"}
          action={
            d.cards.length && !finished ? (
              <Button variant="primary" icon={<Play className="size-4" />} onClick={() => setSession({ queue: d.cards, i: 0, flipped: false, done: 0 })}>
                Start ({d.cards.length})
              </Button>
            ) : finished ? (
              <Button variant="primary" icon={<RotateCcw className="size-4" />} onClick={() => { setSession(null); q.refetch(); }}>Back</Button>
            ) : undefined
          }
        >
          {d.total
            ? `${plural(d.total, "card")}, one for each term in the course dictionary. Each answer decides when a card comes back: missed ones in minutes, known ones in days, then weeks.`
            : "Cards come from the course dictionary, which fills up as slides are explained."}
          {!d.cards.length && d.nextDue && <p className="mt-2">Next card is due {new Date(d.nextDue).toLocaleString()}.</p>}
        </EmptyState>
        {d.total > 0 && !session && (
          <p className="-mt-8 pb-6 text-center">
            <button className="text-[12px] text-muted hover:text-bad underline" onClick={() => confirm("Forget all flashcard progress for this course?") && reset.mutate()}>Reset progress</button>
          </p>
        )}
      </div>
    );
  }

  const src = card.entry.sources[0];
  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center gap-3 text-[13px] text-muted">
        <span>{session.i + 1} / {session.queue.length}</span>
        <ProgressBar value={(session.i / session.queue.length) * 100} className="flex-1" />
        <button className="hover:text-ink" onClick={() => setSession({ ...session, i: session.queue.length })}>End</button>
      </div>
      <button
        type="button"
        onClick={() => !session.flipped && setSession({ ...session, flipped: true })}
        className={cx("w-full text-start rounded-3xl bg-surface border border-line shadow-card p-8 min-h-64 flex flex-col transition", !session.flipped && "hover:border-accent/50 cursor-pointer")}
        key={`${card.entry.id}-${session.i}`}
      >
        <div className="font-display text-3xl font-semibold text-center my-auto" dir="auto">
          <TermName text={card.entry.term} />
        </div>
        {card.entry.aliases.length > 0 && <div className="text-center text-muted text-sm mt-1" dir="auto">{card.entry.aliases.join(" · ")}</div>}
        {session.flipped ? (
          <div className="mt-6 pt-5 border-t border-line animate-rise text-[15.5px] leading-relaxed" dir="auto">
            <Markdown noTerms>{card.entry.definition}</Markdown>
          </div>
        ) : (
          <div className="text-center text-[13px] text-muted mt-6">Recall what it means, then flip <Kbd>Space</Kbd></div>
        )}
      </button>
      {session.flipped && (
        <div className="space-y-2 animate-rise">
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map((g) => (
              <button key={g.grade} onClick={() => grade(g.grade)} className={cx("h-14 rounded-2xl border font-semibold text-[14px] flex flex-col items-center justify-center hover:brightness-95 transition", g.cls)}>
                {g.label}
                <span className="text-[11px] font-medium opacity-75">{intervalLabel(card.state, g.grade)} · {g.key}</span>
              </button>
            ))}
          </div>
          {src && (
            <Link to={`/c/${courseId}/d/${src.docId}?p=${src.page}`} className="text-[12.5px] text-accent-ink hover:underline inline-flex items-center gap-1">
              See it on its slide <ArrowRight className="size-3.5" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
