import { z } from "zod";
import { defineBlock, text } from "./define.ts";

export const textBlock = defineBlock({
  type: "text",
  subject: "any",
  when: "a sentence or two between other blocks, when they need connecting.",
  data: z.object({ body: text.describe("Markdown.") }),
  clean: (d) => (d.body.trim() ? d : null),
  sample: { body: "The gradient points uphill, so we step the other way." },
});
