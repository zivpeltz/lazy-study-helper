import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

/** Line by line, with the reason beside each step. Covered, the next line waits for your guess. */
export function DerivationView({ block }: { block: BlockOf<"derivation"> }) {
  const { lines } = block;
  const [upTo, setUpTo] = useState(lines.length);
  const covered = upTo < lines.length;
  return (
    <div className="rounded-xl bg-surface-2 border border-line px-4 py-3">
      <ol>
        {lines.slice(0, upTo).map((l, i) => (
          <li key={i} className="grid sm:grid-cols-[1fr_minmax(7rem,14rem)] gap-x-5 items-baseline py-1.5">
            <Markdown className="text-[14.5px]! min-w-0 overflow-x-auto">{l.math}</Markdown>
            {l.why && <Markdown className="text-[12.5px]! text-muted!">{l.why}</Markdown>}
          </li>
        ))}
      </ol>
      <div className="mt-1 flex gap-4 text-[12.5px] font-semibold text-accent-ink">
        {covered ? (
          <>
            <button className="min-h-8 inline-flex items-center gap-1.5 hover:underline" onClick={() => setUpTo(upTo + 1)}><Eye className="size-3.5" /> Next line</button>
            <button className="min-h-8 hover:underline" onClick={() => setUpTo(lines.length)}>Show all</button>
          </>
        ) : (
          <button className="min-h-8 inline-flex items-center gap-1.5 hover:underline" onClick={() => setUpTo(1)}><EyeOff className="size-3.5" /> Cover the steps</button>
        )}
      </div>
    </div>
  );
}
