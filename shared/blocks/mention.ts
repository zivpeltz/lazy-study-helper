import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const mention = defineBlock({
  type: "mention",
  subject: "text",
  when: "an open question where a full answer has to cover several points.",
  data: z.object({ points: list(z.object({ point: text.describe("In a few words."), detail: text.describe("One sentence.") })) }),
  clean: (d) => {
    const points = d.points.filter((p) => p.point.trim());
    return points.length >= 2 ? { points } : null;
  },
  sample: { points: [{ point: "Cheaper steps", detail: "Each one reads only a batch." }, { point: "Noisy path", detail: "The batch is only a sample." }] },
});
