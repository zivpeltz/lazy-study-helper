import { useState } from "react";
import { Check } from "lucide-react";
import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

/** What a full answer has to cover: tick what yours did. */
export function MentionView({ block }: { block: BlockOf<"mention"> }) {
  const [had, setHad] = useState<Set<number>>(new Set());
  const toggle = (i: number) => {
    const next = new Set(had);
    if (!next.delete(i)) next.add(i);
    setHad(next);
  };
  return (
    <div>
      <div className="text-[12.5px] font-semibold text-ink-2 mb-1.5">Did yours mention these? {had.size > 0 && <bdi>{had.size} of {block.points.length}</bdi>}</div>
      <ul className="space-y-1.5">
        {block.points.map((p, i) => (
          <li key={i}>
            <button role="checkbox" aria-checked={had.has(i)} onClick={() => toggle(i)} className={cx("w-full text-start flex gap-2.5 rounded-xl px-3 py-2 transition", had.has(i) ? "bg-good/12" : "bg-surface-2 hover:bg-bg-2")}>
              <span className={cx("mt-0.5 size-5 shrink-0 rounded-md border-2 grid place-items-center", had.has(i) ? "bg-good border-good text-white" : "border-line-2")}>{had.has(i) && <Check className="size-3.5" />}</span>
              <span className="min-w-0">
                <Markdown noTerms className="text-[14px]! font-medium">{p.point}</Markdown>
                {p.detail && <Markdown noTerms className="text-[13px]! text-muted!">{p.detail}</Markdown>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
