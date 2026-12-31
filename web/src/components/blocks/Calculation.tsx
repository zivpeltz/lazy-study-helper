import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

/** Formula, the numbers, the numbers put in, the result. */
export function CalculationView({ block: b }: { block: BlockOf<"calculation"> }) {
  return (
    <div className="rounded-xl bg-surface-2 border border-line px-4 py-3 space-y-3">
      <Markdown className="text-[15px]!">{b.formula}</Markdown>
      {b.values.length > 0 && (
        <dl className="grid grid-cols-[auto_auto_1fr] gap-x-4 gap-y-1 text-[13.5px] items-baseline">
          {b.values.map((v, i) => (
            <div key={i} className="contents">
              <dt><Markdown className="text-[13.5px]!">{v.symbol}</Markdown></dt>
              <dd className="font-medium"><Markdown className="text-[13.5px]!">{v.value}</Markdown></dd>
              <dd className="text-muted min-w-0" dir="auto">{v.meaning}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {b.substituted && <Markdown className="text-[14.5px]!">{b.substituted}</Markdown>}
        <Markdown className="text-[15px]! font-semibold rounded-lg bg-accent-soft px-3 py-1">{b.result}</Markdown>
      </div>
      {b.check && <Markdown className="text-[12.5px]! text-muted!">{b.check}</Markdown>}
    </div>
  );
}
