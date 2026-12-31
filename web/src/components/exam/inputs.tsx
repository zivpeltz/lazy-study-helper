// The ways to answer a question. To add one: its data in ExamInput (shared/types.ts), its view
// here, and, if it can be marked without AI, its rule in shared/study/practice.ts.
import { useState, type ComponentType, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { shuffled } from "../../../../shared/study/practice";
import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import { IconButton, Input } from "../ui";
import { useAutosave } from "./useAttempt";
import type { AnswerPatch } from "../../lib/api";
import type { ExamAnswer, ExamInput, ExamItem } from "../../../../shared/types";

interface InputProps<K extends ExamInput["kind"]> {
  item: ExamItem;
  input: Extract<ExamInput, { kind: K }>;
  answer: ExamAnswer | undefined;
  save: (patch: AnswerPatch) => void;
  /** Checked: show what was right, and stop taking changes. */
  checked: boolean;
}
type Kinds = "text" | "math" | "code";

const area = "w-full rounded-2xl bg-surface border border-line-2 p-4 text-[15px] leading-relaxed outline-none focus:border-accent focus:ring-4 focus:ring-[var(--accent-line)]/30 resize-y disabled:opacity-80";

function Written({ input, answer, save, checked }: InputProps<Kinds>) {
  const [text, setText] = useState(answer?.text ?? "");
  const flush = useAutosave(text, answer?.text ?? "", (v) => save({ text: v }));
  const code = input.kind === "code";
  const onTab = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Tab indents code; Escape first lets the keyboard leave the box.
    if (!code || e.key !== "Tab" || e.shiftKey || e.currentTarget.dataset.leave) return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b } = e.currentTarget;
    const el = e.currentTarget;
    setText(`${text.slice(0, a)}    ${text.slice(b)}`);
    requestAnimationFrame(() => el.setSelectionRange(a + 4, a + 4));
  };
  return (
    <div className="space-y-2">
      <textarea
        aria-label="Your answer"
        value={text}
        disabled={checked}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.dataset.leave = "1";
          onTab(e);
        }}
        onBlur={(e) => {
          delete e.currentTarget.dataset.leave;
          flush();
        }}
        rows={code ? 9 : 6}
        spellCheck={!code}
        dir={code ? "ltr" : "auto"}
        placeholder={input.kind === "math" ? "Your answer. Math goes between dollar signs: $x^2$" : "Your answer"}
        className={cx(area, code && "font-mono text-[13.5px]")}
      />
      {input.kind !== "code" && /\$[^$]+\$/.test(text) && <div className="rounded-2xl bg-surface-2 px-4 py-3"><Markdown noTerms className="text-[14.5px]!">{text}</Markdown></div>}
    </div>
  );
}

function NumberInput({ answer, save, checked }: InputProps<"number">) {
  const [text, setText] = useState(answer?.text ?? "");
  const flush = useAutosave(text, answer?.text ?? "", (v) => save({ text: v }));
  return <Input aria-label="Your answer" value={text} disabled={checked} onChange={(e) => setText(e.target.value)} onBlur={flush} dir="ltr" placeholder="A number, e.g. 0.25, 3/4 or 2e-3" className="h-12 w-72 max-w-full" />;
}

/** Picks, shown at once: what's saved comes back a moment later, which would flicker and lose quick clicks. */
function usePicks(initial: number[], save: (patch: AnswerPatch) => void) {
  const [picks, setPicks] = useState(initial);
  return [picks, (next: number[]) => { setPicks(next); save({ picks: next }); }] as const;
}

function Choice({ item, input, answer, save, checked }: InputProps<"choice">) {
  const many = input.options.filter((o) => o.correct).length > 1;
  const [picks, setPicks] = usePicks(answer?.picks ?? [], save);
  const pick = (i: number) => setPicks(many ? (picks.includes(i) ? picks.filter((p) => p !== i) : [...picks, i]) : [i]);
  return (
    <div role={many ? "group" : "radiogroup"} aria-label="Your answer" className="space-y-2">
      {many && <p className="text-[13px] text-muted">More than one may be right.</p>}
      {input.options.map((o, i) => {
        const on = picks.includes(i);
        return (
          <label
            key={i}
            className={cx(
              "flex gap-3 rounded-2xl border px-4 py-3 transition",
              checked ? (o.correct ? "border-good bg-good/12" : on ? "border-bad bg-bad/8" : "border-line bg-surface") : on ? "border-accent bg-accent-soft/60 cursor-pointer" : "border-line-2 bg-surface hover:border-accent/50 cursor-pointer",
            )}
          >
            <input type={many ? "checkbox" : "radio"} name={item.id} checked={on} disabled={checked} onChange={() => pick(i)} className="mt-1 size-4 accent-[var(--accent)]" />
            <Markdown noTerms className="text-[15px]! flex-1 min-w-0">{o.text}</Markdown>
            {checked && o.correct && <Check className="size-5 shrink-0 text-good" aria-label="Right answer" />}
          </label>
        );
      })}
    </div>
  );
}

function Order({ item, input, answer, save, checked }: InputProps<"order">) {
  const n = input.steps.length;
  const [order, setOrder] = usePicks(answer?.picks?.length === n ? answer.picks : shuffled(n, item.id), save);
  const move = (from: number, to: number) => {
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    setOrder(next);
  };
  return (
    <ol aria-label="Your answer" className="space-y-2">
      {order.map((step, i) => (
        <li key={step} className={cx("flex items-center gap-3 rounded-2xl border bg-surface ps-4 pe-2 py-2", checked ? (step === i ? "border-good" : "border-bad") : "border-line-2")}>
          <span className="w-5 text-[14px] font-bold text-muted tabular-nums">{i + 1}</span>
          <Markdown noTerms className="text-[15px]! flex-1 min-w-0">{input.steps[step]}</Markdown>
          {checked ? (
            step !== i && <span className="text-[13px] text-muted pe-2" dir="ltr">belongs at {step + 1}</span>
          ) : (
            <span className="flex">
              <IconButton label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></IconButton>
              <IconButton label={`Move step ${i + 1} down`} disabled={i === n - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></IconButton>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

const INPUTS: { [K in ExamInput["kind"]]: ComponentType<InputProps<K>> } = {
  text: Written as ComponentType<InputProps<"text" & Kinds>>,
  math: Written as ComponentType<InputProps<"math" & Kinds>>,
  code: Written as ComponentType<InputProps<"code" & Kinds>>,
  number: NumberInput,
  choice: Choice,
  order: Order,
};

export function AnswerInput(props: Omit<InputProps<never>, "input">) {
  const View = INPUTS[props.item.input.kind] as ComponentType<Omit<InputProps<never>, "input"> & { input: ExamInput }>;
  return <View {...props} input={props.item.input} />;
}
