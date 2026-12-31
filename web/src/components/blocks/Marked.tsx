import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

/** A model answer, with the phrases that earn points underlined and numbered. */
export function MarkedView({ block }: { block: BlockOf<"marked"> }) {
  const earning = block.pieces.filter((p) => p.earns.trim());
  // Markdown makes paragraphs; here the pieces have to read as one.
  const inline = "inline! [&_p]:inline text-[14px]!";
  return (
    <div>
      <div className="leading-[1.9]" dir="auto">
        {block.pieces.map((p, i) => {
          const n = earning.indexOf(p) + 1;
          const edge = [/^\s/.test(p.text) ? " " : "", /\s$/.test(p.text) ? " " : ""];
          return (
            <span key={i}>
              {edge[0]}
              {n ? (
                <mark className="bg-good/15 text-ink rounded px-0.5 border-b-2 border-good">
                  <Markdown className={inline}>{p.text.trim()}</Markdown>
                  <sup className="ms-0.5 font-bold text-good">{n}</sup>
                </mark>
              ) : (
                <Markdown className={inline}>{p.text.trim()}</Markdown>
              )}
              {edge[1]}
            </span>
          );
        })}
      </div>
      <ol className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
        {earning.map((p, i) => <li key={i}><b className="text-good">{i + 1}</b> <bdi>{p.earns}</bdi></li>)}
      </ol>
    </div>
  );
}
