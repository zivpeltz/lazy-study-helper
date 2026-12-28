import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, can } from "../../lib/api";
import { Link } from "react-router-dom";
import { Sparkles, RefreshCw, BookOpen, Eye, EyeOff, KeyRound, Lightbulb, AlertCircle, Coffee, Target, Quote, HelpCircle, Languages, ListOrdered, ChevronDown } from "lucide-react";
import { Markdown } from "../Markdown";
import { Badge, Button } from "../ui";
import { cx, money, provenanceLabel, textDir } from "../../lib/util";
import { keys } from "../../lib/hooks";
import type { SlideExplanation, SlideSequence } from "../../../../shared/types";
import type { MaterialTarget } from "./MaterialViewer";

interface Props {
  courseId: string;
  docId: string;
  page: number;
  explanation: SlideExplanation | null | undefined;
  loading: boolean;
  generating: boolean;
  error?: string;
  hasKey: boolean;
  hasMaterial: boolean;
  active: number | null;
  onPointer: (n: number | null, pin?: boolean) => void;
  onGenerate: (force?: boolean) => void;
  onOpenMaterial: (t: MaterialTarget) => void;
  /** Jump to another slide (sequence steps). */
  onGoTo?: (page: number) => void;
}

const IMPORTANCE = {
  core: { label: "Core idea", tone: "accent" as const, icon: Target },
  supporting: { label: "Supporting", tone: "neutral" as const, icon: Lightbulb },
  skippable: { label: "Safe to skip", tone: "good" as const, icon: Coffee },
};

export function ExplainPanel(p: Props) {
  const e = p.explanation;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [p.page]);

  if (!can.explain && !e && !p.loading) {
    return (
      <div className="p-6">
        <div className="rounded-3xl border border-dashed border-line-2 p-8 text-center">
          <Sparkles className="size-7 mx-auto text-accent mb-3" />
          <h3 className="font-display text-lg font-semibold">Not explained yet</h3>
          <p className="text-sm text-muted mt-1">Explain this slide on the computer, then export the course again.</p>
        </div>
      </div>
    );
  }

  if (can.explain && !p.hasKey && !e) {
    return (
      <div className="p-6">
        <div className="rounded-3xl border border-line bg-surface-2 p-6 text-center">
          <div className="mx-auto mb-3 size-12 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">
            <KeyRound className="size-6" />
          </div>
          <h3 className="font-display text-lg font-semibold">Connect an AI to get explanations</h3>
          <p className="text-sm text-muted mt-1.5">Use your Claude subscription, or a key from Anthropic, OpenAI, Google Gemini, OpenRouter, or a local model. Explanations are saved on this computer, so each slide is only done once.</p>
          <Link to="/settings">
            <Button variant="primary" className="mt-4">Open settings</Button>
          </Link>
        </div>
      </div>
    );
  }

  if (p.loading && !p.generating) return <Skeleton />;
  if (p.generating && !e) return <Skeleton progress={<GenProgressBar courseId={p.courseId} docId={p.docId} page={p.page} />} />;

  if (!e) {
    return (
      <div className="p-6">
        {p.error ? (
          <div className="rounded-2xl border border-bad/25 bg-bad/8 p-4 text-sm flex gap-3">
            <AlertCircle className="size-5 text-bad shrink-0" />
            <div>
              <div className="font-semibold text-bad">Couldn't explain this slide</div>
              <div className="text-ink-2 mt-1">{p.error}</div>
              <Button size="sm" className="mt-3" icon={<RefreshCw className="size-3.5" />} onClick={() => p.onGenerate()}>
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-line-2 p-8 text-center">
            <Sparkles className="size-7 mx-auto text-accent mb-3" />
            <h3 className="font-display text-lg font-semibold">Not explained yet</h3>
            <p className="text-sm text-muted mt-1">Get a plain-language explanation with pointers on the slide{p.hasMaterial ? " and references to your material" : ""}.</p>
            <Button variant="primary" className="mt-4" icon={<Sparkles className="size-4" />} onClick={() => p.onGenerate()}>
              Explain this slide
            </Button>
            <p className="text-xs text-muted mt-3">
              Tip: press <b>E</b> anytime
            </p>
          </div>
        )}
      </div>
    );
  }

  const imp = IMPORTANCE[e.importance] ?? IMPORTANCE.supporting;
  const citeByN = new Map(e.citations.map((c) => [c.n, c]));
  const citeLabel = (n: number) => {
    const c = citeByN.get(n);
    return c ? `p.${c.page}` : undefined;
  };
  const openCite = (n: number) => {
    const c = citeByN.get(n);
    if (c) p.onOpenMaterial({ courseId: p.courseId, docId: c.docId, page: c.page, pageEnd: c.pageEnd, quote: c.quote, title: c.docTitle });
  };

  return (
    <div ref={scroller} className="h-full overflow-y-auto">
      {p.generating && (
        <div className="sticky top-0 z-10 px-5 pt-4 pb-3 bg-surface/90 backdrop-blur border-b border-line">
          <GenProgressBar courseId={p.courseId} docId={p.docId} page={p.page} />
        </div>
      )}
      <div className={cx("p-5 space-y-5 stagger", p.generating && "opacity-60", fresh(e.createdAt) && "animate-arrive rounded-3xl")} key={`${e.page}-${e.createdAt}`}>
        {e.sequence && <SequenceStrip seq={e.sequence} page={p.page} onGoTo={p.onGoTo} />}
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mb-2.5">
            <Badge tone={imp.tone}>
              <imp.icon className="size-3" /> {imp.label}
            </Badge>
            {e.usedMaterial && e.citations.length > 0 && (
              <Badge tone="neutral">
                <BookOpen className="size-3" /> {e.citations.length} from your material
              </Badge>
            )}
            {can.explain && e.language?.mismatch && <TranslateTag courseId={p.courseId} docId={p.docId} page={p.page} expected={e.language.expected} />}
          </div>
          <h2 className="font-display text-[22px] font-semibold leading-snug" dir={textDir(e.slideTitle)}>
            {e.slideTitle}
          </h2>
        </div>

        <div className="rounded-2xl bg-accent-soft/70 border border-[var(--accent-line)]/25 px-4 py-3" dir={textDir(e.tldr)}>
          <div className="text-[11px] font-bold uppercase tracking-wider text-accent-ink mb-1">TL;DR</div>
          <Markdown className="!text-[15px] font-medium">{e.tldr}</Markdown>
        </div>

        {e.stub ? can.explain && (
          <Button size="sm" icon={<Sparkles className="size-3.5" />} onClick={() => p.onGenerate(true)}>
            Explain anyway
          </Button>
        ) : (
          <Markdown activePointer={p.active} onPointer={p.onPointer} onCitation={openCite} citationLabel={citeLabel}>
            {e.explanation}
          </Markdown>
        )}

        {e.sequence && p.page > e.sequence.first && <SequenceWhole courseId={p.courseId} docId={p.docId} seq={e.sequence} />}

        {e.pointers.length > 0 && (
          <Section title="Look here" icon={<Eye className="size-3.5" />}>
            <div className="space-y-1.5">
              {e.pointers.map((ptr) => (
                <button
                  key={ptr.n}
                  onMouseEnter={() => p.onPointer(ptr.n)}
                  onMouseLeave={() => p.onPointer(null)}
                  onClick={() => p.onPointer(ptr.n, true)}
                  className={cx(
                    "w-full text-start flex gap-3 rounded-xl px-3 py-2.5 border transition",
                    p.active === ptr.n ? "border-accent bg-accent-soft/60" : "border-line hover:border-line-2 hover:bg-surface-2",
                  )}
                  dir={textDir(`${ptr.label} ${ptr.note}`)}
                >
                  <span className="chip-ptr !m-0 shrink-0 mt-0.5">{ptr.n}</span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold">{ptr.label}</span>
                    <span className="block text-[13px] text-ink-2 mt-0.5">{ptr.note}</span>
                  </span>
                </button>
              ))}
            </div>
          </Section>
        )}

        {e.citations.length > 0 && (
          <Section title="From your material" icon={<BookOpen className="size-3.5" />}>
            <div className="space-y-2">
              {e.citations.map((c) => (
                <button
                  key={c.n}
                  onClick={() => openCite(c.n)}
                  className="w-full text-start rounded-xl border border-line hover:border-accent/50 hover:bg-surface-2 p-3 transition group"
                >
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    <span className="chip-cite !m-0">{c.n}</span>
                    <span className="font-semibold text-ink-2 truncate" dir="auto">{c.docTitle}</span>
                    <span className="shrink-0">· p.{c.page === c.pageEnd ? c.page : `${c.page}–${c.pageEnd}`}</span>
                    <span className="ml-auto text-accent-ink opacity-0 group-hover:opacity-100 touch:opacity-100 transition shrink-0">Open →</span>
                  </div>
                  {c.heading && <div className="text-[11.5px] text-muted mt-1 truncate" dir={textDir(c.heading)}>{c.heading}</div>}
                  <div className="mt-2 flex gap-2 text-[13px]" dir={textDir(c.quote)}>
                    <Quote className="size-3.5 text-accent shrink-0 mt-0.5" />
                    <span className="italic text-ink-2">{c.quote}</span>
                  </div>
                  {c.note && <div className="text-[12.5px] text-muted mt-1.5" dir={textDir(c.note)}>{c.note}</div>}
                </button>
              ))}
            </div>
          </Section>
        )}

        {e.keyTerms.length > 0 && (
          <Section title="Key terms" icon={<Lightbulb className="size-3.5" />}>
            <dl className="grid gap-2">
              {e.keyTerms.map((k) => (
                <div key={k.term} className="rounded-xl bg-surface-2 border border-line px-3 py-2" dir={textDir(`${k.term} ${k.definition}`)}>
                  <dt className="text-[13px] font-semibold">{k.term}</dt>
                  <dd className="text-[13px] text-ink-2 mt-0.5">
                    <Markdown className="!text-[13px] !leading-relaxed" noTerms>{k.definition}</Markdown>
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        {e.checkYourself && <CheckYourself q={e.checkYourself} key={e.page} />}

        <div className="flex items-center justify-between pt-2 pb-1 border-t border-line">
          <span
            className="text-[11.5px] text-muted"
            title={[
              e.generatedBy ? `Written by ${e.generatedBy.model} (${provenanceLabel(e.generatedBy)})` : "",
              e.translatedBy ? `Translated by ${e.translatedBy.model} (${provenanceLabel(e.translatedBy)})` : "",
              `${e.usage.inputTokens + e.usage.cacheReadTokens + e.usage.cacheWriteTokens} in · ${e.usage.outputTokens} out`,
            ]
              .filter(Boolean)
              .join("\n")}
          >
            {e.sharedFrom ? `Shared from ${e.sharedFrom.courseName} · ` : ""}
            {e.generatedBy?.model ?? e.usage.model} · {new Date(e.createdAt).toLocaleDateString()}
            {e.usage.costUsd ? ` · ${money(e.usage.costUsd)}` : ""}
          </span>
          {can.explain && (
            <Button size="sm" variant="ghost" loading={p.generating} icon={<RefreshCw className="size-3.5" />} onClick={() => p.onGenerate(true)}>
              Regenerate
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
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

function CheckYourself({ q }: { q: { question: string; answer: string } }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="rounded-2xl border border-line bg-gradient-to-br from-surface-2 to-surface p-4">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted mb-2">
        <HelpCircle className="size-3.5" /> Check yourself
      </div>
      <Markdown className="!text-[14px] font-medium">{q.question}</Markdown>
      {shown ? (
        <div className="mt-3 pt-3 border-t border-line animate-rise">
          <Markdown className="!text-[13.5px]">{q.answer}</Markdown>
        </div>
      ) : null}
      <button onClick={() => setShown((s) => !s)} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-ink hover:underline">
        {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        {shown ? "Hide answer" : "Reveal answer"}
      </button>
    </div>
  );
}

function Skeleton({ progress }: { progress?: React.ReactNode }) {
  return (
    <div className="p-5 space-y-4">
      {progress ?? (
        <div className="flex items-center gap-2 text-sm text-accent-ink font-medium">
          <Sparkles className="size-4 animate-pulse" /> Loading
        </div>
      )}
      <div className="shimmer h-7 w-3/4" />
      <div className="shimmer h-16 w-full rounded-2xl" />
      <div className="space-y-2.5 pt-2">
        {[100, 94, 97, 70, 0, 92, 85, 60].map((w, i) => (w ? <div key={i} className="shimmer h-3.5" style={{ width: `${w}%` }} /> : <div key={i} className="h-2" />))}
      </div>
      <div className="shimmer h-14 w-full rounded-xl" />
      <div className="shimmer h-14 w-full rounded-xl" />
    </div>
  );
}

/** Explanations generated in the last few seconds get a little "arrived" glow. */
function fresh(createdAt: string): boolean {
  return Date.now() - new Date(createdAt).getTime() < 8000;
}

const PHASES = {
  overview: { label: "Skimming the whole lecture first (only once per deck)", from: 0, to: 30, tau: 25 },
  reading: { label: "Looking at the slide and your course material", from: 30, to: 38, tau: 4 },
  thinking: { label: "Thinking it through", from: 38, to: 55, tau: 15 },
  writing: { label: "Writing the explanation", from: 55, to: 98, tau: 0 },
} as const;

/** Live progress of the explanation being written for this slide. */
function GenProgressBar({ courseId, docId, page }: { courseId: string; docId: string; page: number }) {
  const q = useQuery({
    queryKey: ["gen-progress", courseId, docId, page],
    queryFn: () => api.genProgress(courseId, docId, page),
    refetchInterval: 500,
  });
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  const best = useRef(2);
  const phaseStart = useRef<{ phase: string; at: number }>({ phase: "", at: Date.now() });

  const g = q.data;
  const phase = g?.phase ?? "reading";
  if (phaseStart.current.phase !== phase) phaseStart.current = { phase, at: Date.now() };
  const ph = PHASES[phase];
  let pct: number;
  if (phase === "writing" && g) {
    pct = ph.from + (ph.to - ph.from) * Math.min(1, g.chars / Math.max(1, g.expected));
  } else {
    // No measurable progress in this phase: ease towards its end, never reaching it.
    const secs = (Date.now() - phaseStart.current.at) / 1000;
    pct = ph.from + (ph.to - ph.from) * (1 - Math.exp(-secs / Math.max(1, ph.tau)));
  }
  best.current = Math.max(best.current, pct);
  const shown = best.current;
  const elapsed = g ? Math.round((Date.now() - g.startedAt) / 1000) : 0;

  return (
    <div className="animate-rise">
      <div className="flex items-center gap-2 text-[13px] text-accent-ink font-medium mb-2">
        <Sparkles className="size-4 animate-float" />
        <span className="truncate">{ph.label}</span>
        <span className="inline-flex gap-0.5">
          <span className="typing-dot">.</span>
          <span className="typing-dot [animation-delay:.2s]">.</span>
          <span className="typing-dot [animation-delay:.4s]">.</span>
        </span>
        <span className="ml-auto text-[11.5px] text-muted tabular-nums">
          {Math.round(shown)}%{elapsed > 0 ? ` · ${elapsed}s` : ""}
        </span>
      </div>
      <div className="h-2 rounded-full bg-bg-2 overflow-hidden ring-1 ring-line">
        <div className="h-full rounded-full bg-accent progress-live transition-[width] duration-500 ease-out" style={{ width: `${shown}%` }} />
      </div>
    </div>
  );
}

/** This explanation isn't in the course's language: say so, and offer to translate it
 *  (keeps the pointers, citations and math; cheaper than explaining the slide again). */
function TranslateTag({ courseId, docId, page, expected }: { courseId: string; docId: string; page: number; expected: string }) {
  const qc = useQueryClient();
  const tr = useMutation({
    meta: { inlineError: true }, // shown next to the button, not as a toast
    mutationFn: () => api.translateExplanation(courseId, docId, page),
    onSuccess: (res) => {
      qc.setQueryData(keys.explanation(courseId, docId, page), res);
      qc.invalidateQueries({ queryKey: keys.glossary(courseId) });
    },
  });
  return (
    <span className="inline-flex items-center gap-1 ml-auto">
      <span title={`This explanation isn't in ${expected}, the course's explanation language. You can change the language in the course settings.`}>
        <Badge tone="warn">
          <Languages className="size-3" /> Not in {expected}
        </Badge>
      </span>
      <button
        onClick={() => tr.mutate()}
        disabled={tr.isPending}
        title={`Translate this explanation into ${expected}. Pointers, citations and math stay as they are.`}
        className="h-6 px-2 rounded-lg text-[12px] font-semibold text-accent-ink hover:bg-accent-soft disabled:opacity-60 inline-flex items-center gap-1"
      >
        {tr.isPending ? (
          <>
            <RefreshCw className="size-3 animate-spin" /> Translating…
          </>
        ) : (
          "Translate"
        )}
      </button>
      {tr.isError && <span className="text-[11.5px] text-bad">{(tr.error as Error).message}</span>}
    </span>
  );
}

/** Where this slide sits in a step-by-step sequence; click a step to go there. */
function SequenceStrip({ seq, page, onGoTo }: { seq: SlideSequence; page: number; onGoTo?: (page: number) => void }) {
  const steps = Array.from({ length: seq.last - seq.first + 1 }, (_, i) => seq.first + i);
  return (
    <div className="rounded-2xl border border-line bg-surface-2 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[12px] text-muted mb-2">
        <ListOrdered className="size-3.5 shrink-0" />
        <span className="truncate" dir="auto">
          Slides {seq.first}–{seq.last} · <b className="text-ink-2 font-semibold">{seq.title}</b>
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {steps.map((n) => (
          <button
            key={n}
            onClick={() => onGoTo?.(n)}
            title={n === seq.first ? "The whole sequence is explained here" : `Step ${n - seq.first + 1}`}
            className={cx(
              "h-7 min-w-7 px-1.5 rounded-lg text-[12px] font-semibold tabular-nums transition",
              n === page ? "bg-accent text-white" : "bg-surface border border-line text-ink-2 hover:border-accent/50",
            )}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

/** On a later step: the sequence's full explanation (written on its first slide), folded away. */
function SequenceWhole({ courseId, docId, seq }: { courseId: string; docId: string; seq: SlideSequence }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: keys.explanation(courseId, docId, seq.first), queryFn: () => api.explanation(courseId, docId, seq.first), enabled: open });
  return (
    <div className="rounded-2xl border border-line">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-4 py-2.5 text-[13px] font-semibold text-ink-2 hover:bg-surface-2 rounded-2xl">
        <ListOrdered className="size-4 text-accent" />
        The whole sequence (explained on slide {seq.first})
        <ChevronDown className={cx("size-4 ml-auto transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-4 pb-4">
          {q.data ? <Markdown noTerms>{q.data.explanation.replace(/\[\[[pc]\d+\]\]/g, "")}</Markdown> : <div className="text-sm text-muted">Loading…</div>}
        </div>
      )}
    </div>
  );
}
