import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";

export const calculation = defineBlock({
  type: "calculation",
  subject: "maths",
  when: "a formula with numbers put in, especially with units.",
  data: z.object({
    formula: text.describe("In LaTeX with $...$."),
    values: list(z.object({ symbol: text.describe("LaTeX with $...$."), value: text.describe("With its unit."), meaning: text })),
    substituted: text.describe("The formula with the numbers in it."),
    result: text.describe("With its unit."),
    check: text.describe("A quick reason the size of the result makes sense. May be empty."),
  }),
  clean: (d) => (d.formula.trim() && d.result.trim() ? { ...d, values: d.values.filter((v) => v.symbol.trim()) } : null),
  sample: {
    formula: "$t = \\frac{L}{R}$",
    values: [
      { symbol: "$L$", value: "12,000 bits", meaning: "packet size" },
      { symbol: "$R$", value: "10 Mbps", meaning: "link rate" },
    ],
    substituted: "$t = \\frac{12000}{10^7}$",
    result: "1.2 ms",
    check: "A 1 Mbps link would take ten times longer.",
  },
});
