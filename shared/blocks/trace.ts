import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const trace = defineBlock({
  type: "trace",
  subject: "code",
  when: "running an algorithm, a parser or a protocol by hand: the state after each step.",
  data: z.object({
    caption: text,
    columns: list(z.string()).describe("What makes up the state, e.g. Stack, Input."),
    steps: list(z.object({ did: text.describe("What happened in this step, in a few words."), state: list(z.string()).describe("One value per column, after the step.") })),
  }),
  clean: (d) => {
    const steps = d.steps.filter((s) => s.state.length || s.did.trim()).map((s) => ({ did: s.did, state: d.columns.map((_, i) => s.state[i] ?? "") }));
    return d.columns.length && steps.length >= 2 ? { ...d, steps } : null;
  },
  sample: {
    caption: "Gradient descent from $w = 5$",
    columns: ["$w$", "gradient"],
    steps: [
      { did: "Start", state: ["5", "4"] },
      { did: "Step by $0.25 \\cdot 4$", state: ["4", "2"] },
      { did: "Step again", state: ["3.5", "1"] },
    ],
  },
});
