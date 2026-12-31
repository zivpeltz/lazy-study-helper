import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import type { BlockOf } from "../../../../shared/blocks";

type Node = BlockOf<"tree">["nodes"][number];

/** A tree that folds branch by branch. */
export function TreeView({ block: b }: { block: BlockOf<"tree"> }) {
  return (
    <figure className="rounded-xl bg-surface-2 border border-line px-4 py-3 overflow-x-auto">
      {b.caption && <figcaption className="mb-2"><Markdown className="text-[12.5px]! text-muted!">{b.caption}</Markdown></figcaption>}
      <ul className="space-y-1.5">{b.nodes.filter((n) => !n.parent).map((n) => <Branch key={n.id} node={n} nodes={b.nodes} />)}</ul>
    </figure>
  );
}

function Branch({ node, nodes }: { node: Node; nodes: Node[] }) {
  const [open, setOpen] = useState(true);
  const children = nodes.filter((n) => n.parent === node.id);
  return (
    <li>
      <div className="flex items-center gap-2">
        {children.length > 0 ? (
          <button aria-expanded={open} aria-label={open ? "Fold this branch" : "Unfold this branch"} onClick={() => setOpen(!open)} className="size-6 shrink-0 grid place-items-center rounded-md border border-line-2 bg-surface text-muted hover:text-accent-ink hover:border-accent">
            <ChevronDown className={cx("size-3.5 transition", !open && "-rotate-90 rtl:rotate-90")} />
          </button>
        ) : (
          <span className="size-6 shrink-0 grid place-items-center"><span className="size-1.5 rounded-full bg-accent" /></span>
        )}
        <Markdown className="text-[14px]! font-medium whitespace-nowrap">{node.label}</Markdown>
        {node.note && <Markdown className="text-[12.5px]! text-muted!">{node.note}</Markdown>}
      </div>
      {open && children.length > 0 && <ul className="hw-branch ms-3 ps-5 mt-1.5 space-y-1.5">{children.map((c) => <Branch key={c.id} node={c} nodes={nodes} />)}</ul>}
    </li>
  );
}
