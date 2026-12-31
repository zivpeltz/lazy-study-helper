import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const tree = defineBlock({
  type: "tree",
  subject: "code",
  when: "a parse tree, a syntax tree, recursion calls, or anything else that branches.",
  data: z.object({
    caption: text,
    nodes: list(z.object({ id: text, parent: text.describe("The parent's id. Empty for the root."), label: text, note: text.describe("May be empty.") })).describe("Children in order, left to right."),
  }),
  clean: (d) => {
    const nodes = d.nodes.filter((n, i) => n.id && n.label.trim() && d.nodes.findIndex((m) => m.id === n.id) === i);
    // Keep what hangs from a root: a node in a circle, or under a missing parent, has no place.
    const kept = new Set(nodes.filter((n) => !n.parent).map((n) => n.id));
    for (let grew = true; grew; ) {
      grew = false;
      for (const n of nodes) if (!kept.has(n.id) && kept.has(n.parent)) grew = Boolean(kept.add(n.id));
    }
    const reachable = nodes.filter((n) => kept.has(n.id));
    return reachable.length >= 2 ? { ...d, nodes: reachable } : null;
  },
  sample: {
    caption: "How $w - \\eta g$ is parsed",
    nodes: [
      { id: "1", label: "minus" },
      { id: "2", parent: "1", label: "w" },
      { id: "3", parent: "1", label: "times", note: "binds tighter than minus" },
      { id: "4", parent: "3", label: "eta" },
      { id: "5", parent: "3", label: "g" },
    ],
  },
});
