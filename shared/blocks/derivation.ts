import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const derivation = defineBlock({
  type: "derivation",
  subject: "maths",
  when: "algebra, a limit, an integral or a recurrence worked line by line, where the steps are the point.",
  data: z.object({
    lines: list(z.object({ math: text.describe("The whole line, in LaTeX with $...$."), why: text.describe("What was done to get here, in a few words. Empty on the first line.") })),
  }),
  clean: (d) => {
    const lines = d.lines.filter((l) => l.math.trim());
    return lines.length >= 2 ? { lines } : null;
  },
  sample: {
    lines: [
      { math: "$L(w) = (w - 3)^2$" },
      { math: "$L'(w) = 2(w - 3)$", why: "chain rule" },
      { math: "$2(w - 3) = 0 \\Rightarrow w = 3$", why: "set it to zero" },
    ],
  },
});
