import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const marked = defineBlock({
  type: "marked",
  subject: "text",
  when: "a written answer: a good one in full, showing which phrase earns which point.",
  data: z.object({
    pieces: list(z.object({ text: text.describe("The next stretch of the answer. Together the pieces read as one text."), earns: text.describe("The point this phrase makes, in 2-6 words. Empty for connecting text.") })),
  }),
  clean: (d) => {
    const pieces = d.pieces.filter((p) => p.text);
    return pieces.some((p) => p.earns.trim()) ? { pieces } : null;
  },
  sample: {
    pieces: [
      { text: "Mini-batches estimate the gradient from a few examples, " },
      { text: "so each step is much cheaper", earns: "cost per step" },
      { text: ", but " },
      { text: "the estimate is noisy", earns: "the price: noise" },
      { text: "." },
    ],
  },
});
