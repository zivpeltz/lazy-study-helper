import { z } from "zod";
import { defineBlock, flag, list, text } from "./define.ts";

export const table = defineBlock({
  type: "table",
  subject: "any",
  when: "comparing two or more things by the differences that matter, or a table the question asks to fill in.",
  data: z.object({
    caption: text,
    columns: list(z.string()).describe("Headings, including the first column's."),
    rows: list(z.object({ cells: list(z.object({ text: text, mark: flag.describe("True on the few cells that decide the answer.") })) })),
  }),
  clean: (d) => {
    const width = d.columns.length;
    const rows = d.rows
      .filter((r) => r.cells.some((c) => c.text.trim()))
      .map((r) => ({ cells: Array.from({ length: width }, (_, i) => r.cells[i] ?? { text: "", mark: false }) }));
    return width >= 2 && rows.length ? { ...d, rows } : null;
  },
  sample: {
    caption: "Two ways to take a step",
    columns: ["", "Full gradient", "Mini-batch"],
    rows: [
      { cells: [{ text: "Cost per step" }, { text: "$O(n)$" }, { text: "$O(b)$", mark: true }] },
      { cells: [{ text: "Path" }, { text: "smooth" }, { text: "noisy" }] },
    ],
  },
});
