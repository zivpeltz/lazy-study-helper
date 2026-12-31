import { z } from "zod";
import { defineBlock, list, text } from "./define.ts";
import { parseExpr } from "./expr.ts";

const num = z.number();

export const plot = defineBlock({
  type: "plot",
  subject: "maths",
  when: "the shape of a function or a few measured points explains the answer. At most 3 curves.",
  data: z.object({
    title: text.describe("What the plot shows."),
    x_label: text,
    y_label: text,
    x_min: num.default(0),
    x_max: num.default(1),
    curves: list(
      z.object({
        label: text,
        formula: text.describe("In x, e.g. x^2 - 3*x, with + - * / ^ ( ) and sin cos tan exp ln log log2 sqrt abs tanh sigmoid relu. Empty when giving points."),
        points: list(z.object({ x: num, y: num })).describe("Known data points, never invented. Empty when giving a formula."),
      }),
    ),
    marks: list(z.object({ x: num, y: num, label: text })).describe("Points worth noticing: a root, a minimum, a crossing."),
  }),
  clean: (d) => {
    const curves = d.curves.filter((c) => (c.formula.trim() ? parseExpr(c.formula) : c.points.length >= 2)).slice(0, 3);
    const xs = curves.flatMap((c) => (c.formula.trim() ? [] : c.points.map((p) => p.x)));
    const x_min = Math.min(d.x_min, ...xs);
    const x_max = Math.max(d.x_max, ...xs);
    return curves.length && x_max > x_min ? { ...d, curves, x_min, x_max, marks: d.marks.filter((m) => m.x >= x_min && m.x <= x_max) } : null;
  },
  sample: {
    title: "The loss and where it is smallest",
    x_label: "w",
    y_label: "L(w)",
    x_min: -1,
    x_max: 7,
    curves: [{ label: "loss", formula: "(x - 3)^2 + 1" }, { label: "slope at 5", formula: "4x - 15" }],
    marks: [{ x: 3, y: 1, label: "minimum" }],
  },
});
