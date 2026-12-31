// One question, with room to answer it and nothing else competing for attention.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Bot, Check, ChevronLeft, ChevronRight, Clock3, LayoutGrid } from "lucide-react";
import type { AnswerPatch, CourseDetail } from "../../lib/api";
import { cx, textDir } from "../../lib/util";
import { autoMark, guideMark, isAnswered, marksItself } from "../../../../shared/study/practice";
import { Markdown } from "../Markdown";
import { Button, IconButton } from "../ui";
import { Original, Peek } from "../homework/parts";
import { AnswerInput } from "./inputs";
import { FullAnswer, HelpCorner, MaterialDrawer, hasMaterial } from "./Help";
import type { ExamAnswer, ExamItem, HelpLevel } from "../../../../shared/types";

export const itemName = (i: ExamItem) => (i.part ? `${i.question} ${i.part}` : i.question);

interface Props {
  detail: CourseDetail;
  item: ExamItem;
  answer: ExamAnswer | undefined;
  answerNow: () => ExamAnswer | undefined;
  help: HelpLevel;
  at: number;
  total: number;
  aiReady: boolean;
  save: (patch: AnswerPatch) => void;
  mark: () => Promise<void>;
  /** By how many questions; null for the board. */
  go: (by: number | null) => void;
}

export function Question({ detail, item, answer, answerNow, help, at, total, aiReady, save, mark, go }: Props) {
  const [seen, setSeen] = useState(false);
  const checked = seen || Boolean(answer?.mark);
  // Open book: the material is there from the start, and counts as used.
  const [material, setMaterial] = useState(help === "open" && hasMaterial(item) && !checked);
  const openMaterial = () => {
    if (!checked && !answer?.opened?.includes("material")) save({ opened: "material" });
    setMaterial(true);
  };
  const last = at === total - 1;
  const next = () => go(last ? null : 1);

  const check = () => {
    const now = answerNow();
    const auto = autoMark(item, now);
    if (help === "open" && material && !answer?.opened?.includes("material")) save({ opened: "material" });
    save({ status: "done", ...(auto ? { mark: auto } : {}), ...(isAnswered(now) ? {} : { opened: "answer" as const }) });
    setSeen(true);
  };

  return (
    <div className="h-full flex relative">
      <div className="relative flex-1 min-w-0 flex flex-col">
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto px-5 pt-8 pb-28">
            <div className="flex items-center gap-2 text-[13.5px] text-muted">
              <h1 className="font-display text-2xl font-semibold text-ink" dir="auto">{itemName(item)}</h1>
              <span className="ms-2">{item.points} {item.points === 1 ? "point" : "points"}</span>
              <span className="ms-auto"><Peek where={item.where} name={`Question ${itemName(item)}`} /></span>
            </div>
            <div dir={textDir(`${item.stem}\n${item.asked}`)} className="mt-5 space-y-4">
              {item.stem && <Markdown noTerms className="text-[16.5px]!">{item.stem}</Markdown>}
              <Markdown noTerms className="text-[16.5px]!">{item.asked}</Markdown>
              {item.figure && item.where.length > 0 && <div className="rounded-2xl border border-line overflow-hidden bg-white"><Original where={item.where} /></div>}
            </div>
            {(!checked || isAnswered(answer) || marksItself(item.input)) && <div className="mt-7" dir={textDir(item.asked)}><AnswerInput item={item} answer={answer} save={save} checked={checked} /></div>}
            {checked ? (
              <Review item={item} answer={answer} aiReady={aiReady} save={save} mark={mark} onAgain={() => { setSeen(false); save({ mark: null, status: null }); }} />
            ) : (
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="primary" onClick={check}>{isAnswered(answer) ? "Check my answer" : "Show the answer"}</Button>
                {isAnswered(answer) && <Button icon={<Check className="size-4" />} onClick={() => { save({ status: "done" }); next(); }}>Done, check later</Button>}
                <Button variant="ghost" icon={<Clock3 className="size-4" />} onClick={() => { save({ status: "later" }); next(); }}>Not now</Button>
              </div>
            )}
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 pointer-events-none flex items-end justify-between p-4">
          <div className="pointer-events-auto flex items-center rounded-xl bg-surface border border-line shadow-card" dir="ltr">
            <IconButton label="Previous question" disabled={at === 0} onClick={() => go(-1)}><ChevronLeft className="size-5" /></IconButton>
            <IconButton label="All questions" onClick={() => go(null)}><LayoutGrid className="size-4" /></IconButton>
            <IconButton label="Next question" disabled={last} onClick={() => go(1)}><ChevronRight className="size-5" /></IconButton>
          </div>
          <div className="pointer-events-auto">
            {!checked && help !== "none" && <HelpCorner item={item} onOpen={(r) => r !== "material" && save({ opened: r })} onMaterial={openMaterial} />}
            {checked && hasMaterial(item) && !material && <Button onClick={openMaterial}>See the material</Button>}
          </div>
        </div>
      </div>
      {material && <MaterialDrawer detail={detail} item={item} onClose={() => setMaterial(false)} />}
    </div>
  );
}

/** After checking: the full answer, and how yours did. */
function Review({ item, answer, aiReady, save, mark, onAgain }: { item: ExamItem; answer: ExamAnswer | undefined; aiReady: boolean; save: Props["save"]; mark: Props["mark"]; onAgain: () => void }) {
  const [ticked, setTicked] = useState<number[]>([]);
  const ask = useMutation({ mutationFn: mark });
  const m = answer?.mark;
  const answered = isAnswered(answer);
  const tick = (i: number) => {
    const now = ticked.includes(i) ? ticked.filter((x) => x !== i) : [...ticked, i];
    setTicked(now);
    save({ mark: guideMark(item, now) });
  };
  const full = m && m.points >= item.points;
  return (
    <div className="mt-7 space-y-6 animate-rise">
      {m && (
        <div role="status" className={cx("rounded-2xl px-5 py-4", full ? "bg-good/12" : "bg-accent-soft/60")}>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <b className="text-lg tabular-nums">{m.points} of {item.points}</b>
            <span className="text-[13px] text-muted">{m.by === "ai" ? "the AI's estimate" : m.by === "self" ? "your own marking" : item.input.kind === "number" && !full ? `expected ${item.input.value} ${item.input.unit}`.trim() : "checked automatically"}</span>
            {!full && <button className="ms-auto min-h-8 text-[13px] font-semibold text-accent-ink hover:underline" onClick={() => save({ mark: { points: item.points, by: "self" } })}>Mine was right</button>}
          </div>
          {m.feedback && <Markdown noTerms className="text-[14.5px]! mt-1.5">{m.feedback}</Markdown>}
          {Boolean(m.missing?.length) && <p className="mt-1.5 text-[13.5px] text-ink-2" dir="auto">Missing: {m.missing!.join("; ")}</p>}
        </div>
      )}
      <section>
        <h2 className="font-semibold text-accent-ink mb-2">The full answer</h2>
        <div className="space-y-3"><FullAnswer item={item} /></div>
      </section>
      {answered && !marksItself(item.input) && item.guide.length > 0 && (
        <section>
          <h2 className="font-semibold text-accent-ink">What earns the points</h2>
          <p className="text-[13px] text-muted mt-0.5">Tick what your answer has, or let the AI mark it.</p>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {item.guide.map((g, i) => (
              <li key={i}>
                <label className="flex items-start gap-3 py-2.5 cursor-pointer">
                  <input type="checkbox" checked={ticked.includes(i)} onChange={() => tick(i)} className="mt-1 size-4 accent-[var(--accent)]" />
                  <Markdown noTerms className="text-[14.5px]! flex-1 min-w-0">{g.what}</Markdown>
                  <span className="text-[13px] text-muted tabular-nums">{g.points}</span>
                </label>
              </li>
            ))}
          </ul>
          {aiReady && <Button size="sm" className="mt-3" icon={<Bot className="size-4" />} loading={ask.isPending} onClick={() => { setTicked([]); ask.mutate(); }}>Have the AI mark it</Button>}
        </section>
      )}
      <Button variant="ghost" size="sm" onClick={onAgain}>Change my answer</Button>
    </div>
  );
}
