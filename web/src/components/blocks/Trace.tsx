import { useState } from "react";
import { ChevronLeft, ChevronRight, Rows3 } from "lucide-react";
import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import { IconButton } from "../ui";
import type { BlockOf } from "../../../../shared/blocks";

/** An algorithm run, one step at a time, with what changed picked out. */
export function TraceView({ block: b }: { block: BlockOf<"trace"> }) {
  const [at, setAt] = useState(0);
  const [all, setAll] = useState(false);
  const last = b.steps.length - 1;
  const changed = (step: number, col: number) => step > 0 && b.steps[step].state[col] !== b.steps[step - 1].state[col];
  const step = b.steps[at];
  return (
    <div className="rounded-xl bg-surface-2 border border-line px-4 py-3">
      {b.caption && <Markdown className="text-[12.5px]! text-muted! mb-2">{b.caption}</Markdown>}
      {all ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="text-start text-muted"><th scope="col" className="text-start py-1 pe-4 font-semibold">Step</th>{b.columns.map((c, i) => <th key={i} scope="col" className="text-start py-1 pe-4 font-semibold"><Markdown className="text-[13px]!">{c}</Markdown></th>)}</tr></thead>
            <tbody>
              {b.steps.map((s, i) => (
                <tr key={i} className="border-t border-line align-top">
                  <td className="py-1.5 pe-4"><Markdown className="text-[13px]!">{s.did}</Markdown></td>
                  {s.state.map((v, n) => <td key={n} className={cx("py-1.5 pe-4", changed(i, n) && "font-semibold text-accent-ink")}><Markdown className="text-[13px]!">{v}</Markdown></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div aria-live="polite">
          <Markdown className="text-[14px]! font-medium">{step.did}</Markdown>
          <dl className="mt-2.5 flex flex-wrap gap-2">
            {b.columns.map((c, n) => (
              <div key={n} className={cx("min-w-24 max-w-full rounded-lg border px-3 py-2 transition-colors", changed(at, n) ? "border-accent bg-accent-soft" : "border-line bg-surface")}>
                <dt className="text-[12px] text-muted"><Markdown className="text-[12px]! text-muted!">{c}</Markdown></dt>
                <dd className="font-medium overflow-x-auto"><Markdown className="text-[14px]!">{step.state[n] || "–"}</Markdown></dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div className="mt-3 flex items-center gap-1" dir="ltr">
        {!all && (
          <>
            <IconButton label="Previous step" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft className="size-5" /></IconButton>
            <input type="range" min={0} max={last} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Step" className="flex-1 min-w-0 accent-[var(--accent)]" />
            <IconButton label="Next step" disabled={at === last} onClick={() => setAt(at + 1)}><ChevronRight className="size-5" /></IconButton>
            <span className="text-[12px] text-muted tabular-nums w-12 text-end">{at + 1} / {last + 1}</span>
          </>
        )}
        <button onClick={() => setAll(!all)} className="ms-auto min-h-9 px-2 inline-flex items-center gap-1.5 rounded-lg text-[12.5px] font-semibold text-accent-ink hover:bg-accent-soft whitespace-nowrap">
          <Rows3 className="size-3.5" /> {all ? "Step by step" : "All"}
        </button>
      </div>
    </div>
  );
}
