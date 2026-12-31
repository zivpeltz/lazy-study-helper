import { BLOCKS } from "../../shared/blocks/index.ts";

// The fake AI's exam: one part per kind of input.
export function mockExam(props: Record<string, unknown>, text: string): unknown {
  const he = /Write everything in Hebrew/.test(text);
  const t = (en: string, hebrew: string) => (he ? hebrew : en);
  const blocks = [...text.matchAll(/^\[(\d+:b\d+)\]/gm)].map((m) => m[1]);
  const slide = /^S1:/m.test(text) ? ["S1"] : [];
  const source = /<solution file=/.test(text) ? "solution" : "ai";
  const part = (label: string, input: string, asked: string, more: object = {}) => ({
    label,
    asked,
    points: 5,
    input,
    options: [],
    number: "",
    unit: "",
    order: [],
    nudge: t("What would make you stop?", "מתי הייתם עוצרים?"),
    first_step: t("Write down the update rule.", "כתבו את כלל העדכון."),
    key_idea: t("The gradient is zero at a minimum.", "הגרדיאנט מתאפס במינימום."),
    slide_ids: slide,
    answer: t("The steps shrink as the gradient does.", "הצעדים קטנים יחד עם הגרדיאנט."),
    blocks: [],
    source,
    guide: [
      { what: t("Mentions the gradient", "מזכיר את הגרדיאנט"), points: 3 },
      { what: t("Says it goes to zero", "אומר שהוא שואף לאפס"), points: 2 },
    ],
    ...more,
  });
  const q = (label: string, i: number, stem: string, parts: object[], figure = false) => ({
    label,
    stem,
    topic: t("Gradient descent", "מורד הגרדיאנט"),
    page: 1,
    first_block: blocks[i] ?? "",
    last_block: blocks[i] ?? "",
    has_figure: figure,
    parts,
  });
  const items = [
    q("1", 1, t("Let $L(w) = w^2$.", "נתון $L(w) = w^2$."), [
      part("a", "text", t("Why do the steps get smaller?", "מדוע הצעדים קטנים?")),
      part("b", "number", t("What is $w_1$ for $w_0 = 1$ and $\\eta = 0.1$?", "מהו $w_1$ עבור $w_0 = 1$ ו-$\\eta = 0.1$?"), { number: "0.8", answer: "$w_1 = 0.8$" }),
    ]),
    q("2", 2, "", [
      part("", "choice", t("What happens when the step is far too large?", "מה קורה כשהצעד גדול מדי?"), {
        options: [
          { text: t("It converges slowly", "ההתכנסות איטית"), correct: false },
          { text: t("It diverges", "אין התכנסות"), correct: true },
        ],
      }),
    ], true),
    q("3", 3, "", [
      part("", "order", t("Put one training step in order.", "סדרו צעד אימון אחד."), {
        order: [t("Take a batch", "לוקחים אצווה"), t("Compute the gradient", "מחשבים גרדיאנט"), t("Update the weights", "מעדכנים משקלים")],
      }),
    ]),
    q("4", 4, "", [part("", "math", t("Derive the best $w$.", "מצאו את $w$ הטוב ביותר."), { blocks: BLOCKS.filter((b) => b.type === "derivation").map((b) => ({ type: b.type, ...b.sample })) })]),
    q("5", 5, "", [part("", "code", t("Write the update.", "כתבו את העדכון."))]),
  ];
  const intro = { instructions: t("Closed book.", "ללא חומר עזר."), minutes: 90, rule: "" };
  if ("plan" in props) {
    return { ...intro, plan: items.map((i) => ({ label: i.label, title: i.label, first_page: 1, last_page: 1, solution_first_page: 0, solution_last_page: 0, block_types: ["derivation"] })) };
  }
  if ("minutes" in props) return { ...intro, items };
  const asked = new Set([...text.matchAll(/^- (\d+): /gm)].map((m) => m[1]));
  return { items: items.filter((i) => asked.has(i.label)) };
}

export function mockMarks(text: string): unknown {
  return { marks: [...text.matchAll(/<question id="([^"]+)" points="([\d.]+)"/g)].map((m) => ({ id: m[1], points: Number(m[2]) - 1, feedback: "You saw why the steps shrink. Say what the gradient tends to.", missing: ["the limit"] })) };
}
