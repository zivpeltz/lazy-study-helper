// The ways an exercise can be drawn. The AI picks one per exercise and only fills in data;
// everything about how it looks is here.
import { useEffect, useState, type ComponentType } from "react";
import { AlertTriangle, ArrowRight, Check, ClipboardCheck, CornerDownRight, FlaskConical, Footprints, GalleryVerticalEnd, KeyRound, Link2, ListChecks, Minus, Plus, RotateCcw, Scale, Workflow, X } from "lucide-react";
import { useLocalStorage } from "../../lib/hooks";
import { cx, textDir } from "../../lib/util";
import { Markdown } from "../Markdown";
import { partDepths, pieceColumns } from "../../../../shared/study/homework";
import { Blocks } from "../blocks";
import { Answer, KeyIdea, Peek, Source, useHomework } from "./parts";
import type { HomeworkExercise, HomeworkLayout, HomeworkPart } from "../../../../shared/types";

type LayoutProps = { ex: HomeworkExercise };
const small = "text-[14px]!";
const partId = (ex: HomeworkExercise, i: number) => `${ex.id}.${i}`;
const partName = (ex: HomeworkExercise, p: HomeworkPart) => (p.label && p.label !== ex.label ? `${ex.label} ${p.label}` : ex.label);

function Label({ children }: { children: string }) {
  return <span className="shrink-0 min-w-8 h-8 px-2 grid place-items-center rounded-lg bg-accent-soft text-accent-ink text-[13px] font-bold tabular-nums" dir="auto">{children}</span>;
}

// ---------- cards: question in front, answer behind ----------

function Cards({ ex }: LayoutProps) {
  return (
    <div className={cx("grid gap-3", ex.parts.length > 1 && "sm:grid-cols-2")}>
      {ex.parts.map((p, i) => <FlipCard key={i} ex={ex} part={p} />)}
    </div>
  );
}

function FlipCard({ ex, part }: { ex: HomeworkExercise; part: HomeworkPart }) {
  const { recall } = useHomework();
  const [flipped, setFlipped] = useState(false);
  useEffect(() => setFlipped(false), [recall]);
  return (
    <article className={cx("min-w-0 flex flex-col rounded-2xl border p-4 min-h-40 transition-colors", flipped ? "bg-accent-soft/50 border-[var(--accent-line)]" : "bg-surface-2 border-line", flipped && part.blocks && "sm:col-span-full")}>
      <div className="flex items-center gap-2">
        <Label>{part.label}</Label>
        <span className="text-[11.5px] font-semibold text-muted" dir="ltr">{flipped ? "Answer" : "Question"}</span>
        <span className="ms-auto">{flipped ? <Source source={part.source} /> : <Peek where={part.where} name={partName(ex, part)} compact />}</span>
      </div>
      <div key={String(flipped)} className="hw-flip flex-1 py-3 space-y-3">
        {flipped ? (
          <>
            <Markdown className={small}>{part.answer}</Markdown>
            <Blocks blocks={part.blocks} />
            <KeyIdea>{part.keyIdea}</KeyIdea>
          </>
        ) : (
          <Markdown className={small}>{part.asked}</Markdown>
        )}
      </div>
      <button
        onClick={() => setFlipped(!flipped)}
        className="self-start min-h-8 px-2 -mx-2 rounded-lg inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-accent-ink hover:bg-accent-soft transition"
      >
        <RotateCcw className="size-3.5" /> {flipped ? "Back to the question" : "Flip to the answer"}
      </button>
    </article>
  );
}

// ---------- staircase: parts that build on each other ----------

function Staircase({ ex }: LayoutProps) {
  const depth = partDepths(ex.parts);
  return (
    <ol className="space-y-3">
      {ex.parts.map((p, i) => (
        <li key={i} className="hw-step relative rounded-2xl border border-line bg-surface-2 p-4" style={{ ["--step" as string]: Math.min(depth[i], 5) }}>
          {p.uses.length > 0 && (
            <div className="mb-2 flex items-start gap-1.5 text-[12.5px] font-medium text-accent-ink">
              <CornerDownRight className="size-4 shrink-0 rtl:-scale-x-100" />
              <span><b dir="auto">{p.uses.join(", ")}</b>{p.takes && <> → <bdi>{p.takes}</bdi></>}</span>
            </div>
          )}
          <PartBody ex={ex} part={p} id={partId(ex, i)} />
        </li>
      ))}
    </ol>
  );
}

function PartBody({ ex, part, id }: { ex: HomeworkExercise; part: HomeworkPart; id: string }) {
  return (
    <div className="flex gap-3">
      <Label>{part.label}</Label>
      <div className="flex-1 min-w-0 space-y-2.5">
        <div className="flex items-start gap-2">
          <Markdown className={cx(small, "flex-1 min-w-0 font-medium")}>{part.asked}</Markdown>
          <Peek where={part.where} name={partName(ex, part)} compact />
        </div>
        <Answer id={id} className="space-y-2.5">
          <Markdown className={small}>{part.answer}</Markdown>
          <Blocks blocks={part.blocks} />
          <KeyIdea>{part.keyIdea}</KeyIdea>
          <Source source={part.source} />
        </Answer>
      </div>
    </div>
  );
}

/** The plain questions and answers, under a layout that tells the exercise its own way. */
function AsAsked({ ex }: LayoutProps) {
  if (!ex.parts.length) return null;
  return (
    <details className="group mt-5 border-t border-line pt-3">
      <summary className="cursor-pointer min-h-8 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-2 hover:text-accent-ink list-none">
        <Plus className="size-4 group-open:hidden" /><Minus className="size-4 hidden group-open:block" /> The question and answer, as asked
      </summary>
      <div className="mt-3 space-y-5">
        {ex.parts.map((p, i) => <PartBody key={i} ex={ex} part={p} id={partId(ex, i)} />)}
      </div>
    </details>
  );
}

// ---------- proof: the claim, then the moves as a chain ----------

function Proof({ ex }: LayoutProps) {
  const proof = ex.proof!;
  return (
    <>
      <div className="rounded-2xl bg-accent-soft/60 px-5 py-4 text-center">
        <Markdown className="text-[16px]! font-medium">{proof.claim}</Markdown>
      </div>
      <Answer id={`${ex.id}.proof`} className="mt-4">
        <ol className="relative">
          {proof.moves.map((m, i) => (
            <li key={i} className="hw-link relative ps-11 pb-5">
              <span className={cx("absolute start-0 top-0 size-7 rounded-full grid place-items-center border-2 bg-surface", m.trick ? "border-warn text-[oklch(0.5_0.12_75)] dark:text-warn" : "border-[var(--accent-line)] text-accent-ink")}>
                {m.trick ? <KeyRound className="size-3.5" /> : <Link2 className="size-3.5" />}
              </span>
              <div className={cx(m.trick && "rounded-xl bg-warn/10 border border-warn/30 px-4 py-3")}>
                {m.trick && <div className="text-[12px] font-semibold text-[oklch(0.5_0.12_75)] dark:text-warn mb-1">The step that makes it work</div>}
                <Markdown className={small}>{m.move}</Markdown>
                {m.why && <Markdown className="text-[13px]! text-muted! mt-1">{m.why}</Markdown>}
              </div>
            </li>
          ))}
          <li className="ps-11 relative text-muted">
            <span className="absolute start-0 top-0 size-7 grid place-items-center text-lg" aria-label="End of proof">∎</span>
            <span className="inline-flex min-h-7 items-center"><Source source={ex.parts.every((p) => p.source === "solution") ? "solution" : "ai"} /></span>
          </li>
        </ol>
      </Answer>
      <AsAsked ex={ex} />
    </>
  );
}

// ---------- blueprint: what was built, from which pieces ----------

function Blueprint({ ex }: LayoutProps) {
  const b = ex.blueprint!;
  const cols = pieceColumns(b.pieces);
  return (
    <>
      <Markdown>{b.built}</Markdown>
      <Answer id={`${ex.id}.blueprint`} className="mt-4 space-y-4">
        <div className="hw-grid rounded-2xl border border-[var(--accent-line)] p-4 overflow-x-auto">
          <div className="flex flex-col md:flex-row md:items-stretch gap-3 md:min-w-max">
            {cols.map((col, i) => (
              <div key={i} className="contents">
                {i > 0 && <ArrowRight className="self-center shrink-0 size-5 text-accent rotate-90 md:rotate-0 md:rtl:rotate-180" />}
                <div className="flex flex-col justify-center gap-3">
                  {col.map((p) => (
                    <div key={p.name} className="md:w-52 rounded-xl border-2 border-accent/60 bg-surface px-3 py-2.5">
                      <div className="font-mono text-[13.5px] font-semibold text-accent-ink break-words"><bdi>{p.name}</bdi></div>
                      <Markdown className="text-[13px]! mt-0.5">{p.role}</Markdown>
                      {p.from.length > 0 && <div className="mt-1.5 text-[11.5px] text-muted"><bdi>uses {p.from.join(", ")}</bdi></div>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {b.tricky.length > 0 && (
          <ul className="space-y-2">
            {b.tricky.map((t, i) => (
              <li key={i} className="flex gap-2.5">
                <AlertTriangle className="size-4 mt-1 shrink-0 text-warn" />
                <Markdown className={cx(small, "flex-1 min-w-0")}>{t}</Markdown>
              </li>
            ))}
          </ul>
        )}
        {b.code && (
          <figure>
            {b.code.caption && <figcaption className="text-[12.5px] text-muted mb-1.5" dir="auto">{b.code.caption}</figcaption>}
            <div className="prose-study"><pre dir="ltr"><code>{b.code.text}</code></pre></div>
          </figure>
        )}
      </Answer>
      <AsAsked ex={ex} />
    </>
  );
}

// ---------- answer sheet: multiple choice ----------

function Sheet({ ex }: LayoutProps) {
  const { recall, shown, show } = useHomework();
  return (
    <ol className="divide-y divide-line border-y border-line">
      {ex.parts.map((p, i) => {
        const id = partId(ex, i);
        const marked = !recall || shown.has(id);
        return (
          <li key={i} className="py-4 flex gap-3">
            <Label>{p.label}</Label>
            <div className="flex-1 min-w-0">
              <div className="flex items-start gap-2">
                <Markdown className={cx(small, "flex-1 min-w-0 font-medium")}>{p.asked}</Markdown>
                <Peek where={p.where} name={partName(ex, p)} compact />
              </div>
              <ul className="mt-2.5 grid gap-1.5 md:grid-cols-2">
                {p.options.map((o, n) => {
                  const right = marked && o.correct;
                  return (
                    <li key={n} className={cx("flex gap-2.5 rounded-xl px-3 py-2", right ? "bg-good/12" : "bg-surface-2")}>
                      <span className={cx("mt-0.5 size-5 shrink-0 rounded-full border-2 grid place-items-center", right ? "bg-good border-good text-white" : "border-line-2")}>
                        {right && <Check className="size-3.5" aria-label="Right answer" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Markdown className={small}>{o.text}</Markdown>
                        {marked && o.why && <Markdown className="text-[12.5px]! text-muted! mt-0.5">{o.why}</Markdown>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2.5">
                {marked ? (
                  <div className="space-y-2"><Blocks blocks={p.blocks} /><KeyIdea>{p.keyIdea}</KeyIdea><Source source={p.source} /></div>
                ) : (
                  <button onClick={() => show(id)} className="min-h-8 text-[13px] font-semibold text-accent-ink hover:underline">Mark the right answer</button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- lab notebook ----------

function Lab({ ex }: LayoutProps) {
  const lab = ex.lab!;
  const row = (name: string, body: string, strong?: boolean) =>
    body && (
      <div className="hw-ruled grid sm:grid-cols-[8.5rem_1fr] gap-x-5 gap-y-1 py-3.5">
        <div className="text-[13px] font-semibold text-accent-ink">{name}</div>
        <Markdown className={cx(small, strong && "font-semibold")}>{body}</Markdown>
      </div>
    );
  return (
    <>
      <div className="border-s-4 border-accent/40 ps-5">
        {row("Question", lab.question)}
        {row("What you did", lab.method)}
        <Answer id={`${ex.id}.lab`}>
          {row("Result", lab.result, true)}
          {row("What it means", lab.meaning)}
        </Answer>
      </div>
      <AsAsked ex={ex} />
    </>
  );
}

// ---------- argument map ----------

function Argument({ ex }: LayoutProps) {
  const a = ex.argument!;
  const side = (points: string[], pro: boolean) =>
    points.length > 0 && (
      <ul className="flex-1 space-y-2">
        {points.map((t, i) => (
          <li key={i} className={cx("flex gap-2.5 rounded-xl px-3.5 py-2.5", pro ? "bg-good/10" : "bg-bad/8")}>
            {pro ? <Plus className="size-4 mt-1 shrink-0 text-good" aria-label="For" /> : <X className="size-4 mt-1 shrink-0 text-bad" aria-label="Against" />}
            <Markdown className={cx(small, "flex-1 min-w-0")}>{t}</Markdown>
          </li>
        ))}
      </ul>
    );
  return (
    <>
      <Markdown className="text-ink-2!">{a.prompt}</Markdown>
      <Answer id={`${ex.id}.argument`} className="mt-4">
        <div className="mx-auto max-w-xl rounded-2xl border-2 border-accent/50 bg-surface px-5 py-4 text-center font-medium">
          <Markdown>{a.position}</Markdown>
        </div>
        <div className="mx-auto w-px h-5 bg-line-2" />
        <div className="flex flex-col sm:flex-row gap-3">{side(a.pro, true)}{side(a.con, false)}</div>
      </Answer>
      <AsAsked ex={ex} />
    </>
  );
}

// ---------- spec board: an assignment that is a list of demands ----------

function Spec({ ex }: LayoutProps) {
  const { doc } = useHomework();
  const s = ex.spec!;
  const [met, setMet] = useLocalStorage<number[]>(`lsh-hw-spec:${doc.id}:${ex.id}:${s.requirements.length}`, []);
  const side = (title: string, items: string[], warn?: boolean) =>
    items.length > 0 && (
      <div>
        <h3 className="text-[13px] font-semibold text-accent-ink">{title}</h3>
        <ul className="mt-1.5 space-y-1.5">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2">
              {warn ? <AlertTriangle className="size-4 mt-1 shrink-0 text-warn" /> : <Minus className="size-4 mt-1 shrink-0 text-muted" />}
              <Markdown className="text-[13.5px]! flex-1 min-w-0">{t}</Markdown>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <>
      <div className="grid md:grid-cols-[1.6fr_1fr] gap-x-8 gap-y-6">
        <div>
          <h3 className="text-[13px] font-semibold text-accent-ink">What it has to do <bdi className="text-muted font-medium">{met.length} of {s.requirements.length}</bdi></h3>
          <ul className="mt-1.5 divide-y divide-line border-y border-line">
            {s.requirements.map((r, i) => {
              const on = met.includes(i);
              return (
                <li key={i}>
                  <button role="checkbox" aria-checked={on} onClick={() => setMet(on ? met.filter((x) => x !== i) : [...met, i])} className="w-full text-start flex gap-3 py-2.5 hover:bg-surface-2">
                    <span className={cx("mt-0.5 size-5 shrink-0 rounded-md border-2 grid place-items-center", on ? "bg-good border-good text-white" : "border-line-2")}>{on && <Check className="size-3.5" />}</span>
                    <span className="min-w-0">
                      <Markdown noTerms className={cx(small, on && "text-muted!")}>{r.what}</Markdown>
                      {r.detail && <Markdown noTerms className="text-[13px]! text-muted!">{r.detail}</Markdown>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="space-y-5">{side("What you're given", s.given)}{side("What to hand in", s.submit)}{side("Easy to get wrong", s.traps, true)}</div>
      </div>
      <AsAsked ex={ex} />
    </>
  );
}

export const LAYOUT: Record<HomeworkLayout, { label: string; Icon: typeof Check; View: ComponentType<LayoutProps> }> = {
  cards: { label: "Cards", Icon: GalleryVerticalEnd, View: Cards },
  staircase: { label: "Staircase", Icon: Footprints, View: Staircase },
  proof: { label: "Proof chain", Icon: Link2, View: Proof },
  blueprint: { label: "Blueprint", Icon: Workflow, View: Blueprint },
  sheet: { label: "Answer sheet", Icon: ListChecks, View: Sheet },
  lab: { label: "Lab notebook", Icon: FlaskConical, View: Lab },
  argument: { label: "Argument map", Icon: Scale, View: Argument },
  spec: { label: "Spec board", Icon: ClipboardCheck, View: Spec },
};

/** Which way the exercise runs, from its own words. */
export const exerciseDir = (ex: HomeworkExercise) => textDir([ex.title, ex.gist, ...ex.parts.flatMap((p) => [p.asked, p.answer])].join("\n"));
