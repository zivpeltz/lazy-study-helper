import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

/** A comparison or a filled-in table, with the cells that decide it highlighted. */
export function TableView({ block: b }: { block: BlockOf<"table"> }) {
  return (
    <figure>
      {b.caption && <figcaption className="text-[12.5px] text-muted mb-1.5"><Markdown className="text-[12.5px]! text-muted!">{b.caption}</Markdown></figcaption>}
      <div className="overflow-x-auto rounded-xl border border-line-2">
        <table className="w-full border-collapse text-[13.5px]">
          <thead className="bg-bg-2">
            <tr>{b.columns.map((c, i) => <th key={i} scope="col" className="px-3 py-2 text-start font-semibold align-bottom"><Markdown className="text-[13px]!">{c}</Markdown></th>)}</tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {r.cells.map((c, n) => (
                  <td key={n} className={cx("px-3 py-2 align-top", c.mark && "bg-accent-soft font-semibold", n === 0 && "font-medium")}><Markdown className="text-[13.5px]!">{c.text}</Markdown></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
