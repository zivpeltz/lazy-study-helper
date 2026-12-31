// How each block is drawn. Its data and rules are in shared/blocks/; see define.ts there.
import { Component, type ComponentType, type ReactNode } from "react";
import { DerivationView } from "./Derivation";
import { CalculationView } from "./Calculation";
import { PlotView } from "./Plot";
import { MarkedView } from "./Marked";
import { MentionView } from "./Mention";
import { TableView } from "./Table";
import { TraceView } from "./Trace";
import { TreeView } from "./Tree";
import { Markdown } from "../Markdown";
import type { Block, BlockOf, BlockType } from "../../../../shared/blocks";

const VIEWS: { [T in BlockType]: ComponentType<{ block: BlockOf<T> }> } = {
  text: ({ block }) => <Markdown className="text-[14px]!">{block.body}</Markdown>,
  derivation: DerivationView,
  calculation: CalculationView,
  plot: PlotView,
  marked: MarkedView,
  mention: MentionView,
  table: TableView,
  trace: TraceView,
  tree: TreeView,
};

/** One block failing to draw never takes the answer down with it. */
class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Blocks({ blocks }: { blocks: Block[] | undefined }) {
  if (!blocks?.length) return null;
  return (
    <div className="space-y-4 py-1">
      {blocks.map((block, i) => {
        // A summary from a newer version may hold a block this one doesn't know.
        const View = VIEWS[block.type] as ComponentType<{ block: Block }> | undefined;
        return View ? <Safe key={i}><div data-block={block.type} className="min-w-0"><View block={block} /></div></Safe> : null;
      })}
    </div>
  );
}
