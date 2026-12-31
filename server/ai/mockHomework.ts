import { BLOCKS } from "../../shared/blocks/index.ts";

// The fake AI's homework: one exercise per layout, so every layout can be seen and tested.
type Raw = Record<string, unknown>;

export function mockHomework(props: Record<string, unknown>, text: string): Raw {
  const he = /Write everything in Hebrew/.test(text);
  const t = (en: string, hebrew: string) => (he ? hebrew : en);
  const blocks = [...text.matchAll(/^\[(\d+:b\d+)\]/gm)].map((m) => m[1]);
  const slide = /^S1:/m.test(text) ? ["S1"] : [];
  const hasSolution = /<solution file=/.test(text);
  const at = (i: number) => {
    const b = blocks[Math.min(i, blocks.length - 1)] ?? "";
    return { page: Number(b.split(":")[0]) || 1, first_block: b, last_block: b };
  };
  const part = (label: string, i: number, more: Raw = {}) => ({
    label,
    asked: t(`What does step ${label} give for $w_0 = ${i}$?`, `מה נותן צעד ${label} עבור $w_0 = ${i}$?`),
    answer: t(`It gives $w_1 = ${(i * 0.8).toFixed(1)}$: the gradient there is $2w$.`, `התוצאה היא $w_1 = ${(i * 0.8).toFixed(1)}$, כי הגרדיאנט שם הוא $2w$.`),
    key_idea: t("Step against the gradient.", "צועדים נגד כיוון הגרדיאנט."),
    source: hasSolution && i % 2 ? "solution" : "ai",
    ...at(i),
    uses: [],
    takes: "",
    options: [],
    ...more,
  });
  const empty = {
    proof: { claim: "", moves: [] },
    blueprint: { built: "", pieces: [], tricky: [], code_caption: "", code_language: "", code: "" },
    lab: { question: "", method: "", result: "", meaning: "" },
    argument: { prompt: "", position: "", points_for: [], points_against: [] },
    spec: { given: [], requirements: [], hand_in: [], traps: [] },
  };
  const ex = (n: number, layout: string, en: string, hebrew: string, more: Raw) => ({
    label: String(n),
    title: t(en, hebrew),
    topic: t("Optimization", "אופטימיזציה"),
    gist: t(`You worked through ${en.toLowerCase()}.`, `עברתם על ${hebrew}.`),
    layout,
    layout_reason: t("It matches how the exercise is built.", "זה מתאים למבנה התרגיל."),
    ...at(n),
    slide_ids: slide,
    parts: [part(String(n), n)],
    ...empty,
    ...more,
  });
  const choice = (label: string, i: number) =>
    part(label, i, {
      asked: t("What happens when $\\eta$ is far too large?", "מה קורה כאשר $\\eta$ גדול מדי?"),
      options: [
        { text: t("Slow convergence", "התכנסות איטית"), correct: false, why: t("That's the small learning rate.", "זה קורה כשקצב הלמידה קטן.") },
        { text: t("Overshoot", "חריגה מהמינימום"), correct: true, why: t("Each step jumps past the minimum.", "כל צעד קופץ מעבר למינימום.") },
      ],
    });
  const exercises = [
    ex(1, "cards", "Warm-up questions", "שאלות חימום", { parts: [part("a", 1), part("b", 2), part("c", 3)] }),
    ex(2, "staircase", "Running gradient descent", "הרצת מורד הגרדיאנט", {
      parts: [part("a", 1), part("b", 2, { uses: ["a"], takes: t("the first step", "את הצעד הראשון") }), part("c", 3, { uses: ["b"], takes: t("the new point", "את הנקודה החדשה") })],
    }),
    ex(3, "proof", "Convergence on a parabola", "התכנסות על פרבולה", {
      proof: {
        claim: t("Gradient descent on $w^2$ converges for $0 < \\eta < 1$.", "מורד הגרדיאנט על $w^2$ מתכנס עבור $0 < \\eta < 1$."),
        moves: [
          { move: t("Write one step: $w_{t+1} = (1 - 2\\eta) w_t$", "כותבים צעד אחד: $w_{t+1} = (1 - 2\\eta) w_t$"), why: "", trick: false },
          { move: t("Unroll it: $w_t = (1 - 2\\eta)^t w_0$", "פורשים: $w_t = (1 - 2\\eta)^t w_0$"), why: t("It's a geometric sequence.", "זו סדרה הנדסית."), trick: true },
          { move: t("The factor is below 1, so $w_t \\to 0$", "הגורם קטן מ-1, ולכן $w_t \\to 0$"), why: "", trick: false },
        ],
      },
    }),
    ex(4, "blueprint", "Writing the training loop", "כתיבת לולאת האימון", {
      blueprint: {
        built: t("A small trainer that fits a line.", "מאמן קטן שמתאים קו ישר."),
        pieces: [
          { name: "loader", role: t("Yields mini-batches", "מחזיר אצוות"), takes_from: [] },
          { name: "grad", role: t("Computes the gradient", "מחשב את הגרדיאנט"), takes_from: ["loader"] },
          { name: "loss", role: t("Tracks the error", "עוקב אחרי השגיאה"), takes_from: ["loader"] },
          { name: "update", role: t("Moves the weights", "מעדכן את המשקלים"), takes_from: ["grad"] },
        ],
        tricky: [t("Shuffle the data each epoch.", "לערבב את הנתונים בכל מעבר.")],
        code_caption: t("The update", "העדכון"),
        code_language: "python",
        code: "for x, y in loader:\n    w = w - eta * grad(w, x, y)",
      },
    }),
    ex(5, "sheet", "Multiple choice", "שאלות אמריקאיות", { parts: [choice("5.1", 1), choice("5.2", 2)] }),
    ex(6, "lab", "Measuring the learning rate", "מדידת קצב הלמידה", {
      lab: {
        question: t("How does $\\eta$ change the speed?", "איך $\\eta$ משפיע על המהירות?"),
        method: t("Trained with five values.", "אימנו עם חמישה ערכים."),
        result: t("0.1 was fastest; 1.1 diverged.", "0.1 היה המהיר ביותר; 1.1 התבדר."),
        meaning: t("There's a sweet spot just before divergence.", "יש ערך מיטבי ממש לפני ההתבדרות."),
      },
    }),
    ex(7, "argument", "Is SGD always better?", "האם SGD תמיד עדיף?", {
      argument: {
        prompt: t("Argue for or against using SGD everywhere.", "טענו בעד או נגד שימוש ב-SGD תמיד."),
        position: t("SGD wins on large data, not on small.", "SGD עדיף על נתונים גדולים, לא על קטנים."),
        points_for: [t("Cheaper steps", "צעדים זולים יותר")],
        points_against: [t("Noisy path", "מסלול רועש")],
      },
    }),
    ex(8, "spec", "The final trainer", "המאמן הסופי", {
      spec: {
        given: [t("A CSV of points", "קובץ CSV של נקודות")],
        requirements: [
          { what: t("Reads the file", "קורא את הקובץ"), detail: "" },
          { what: t("Stops when the gradient is small", "עוצר כשהגרדיאנט קטן"), detail: t("Below 0.001.", "מתחת ל-0.001.") },
        ],
        hand_in: [t("One zip", "קובץ zip אחד")],
        traps: [t("An empty file must not crash it.", "קובץ ריק לא אמור להפיל אותה.")],
      },
    }),
    // One part per block, so every block can be seen and tested.
    ex(9, "staircase", "Every kind of answer", "כל סוגי התשובות", { parts: BLOCKS.map((b, i) => part(`9.${i + 1}`, 1, { blocks: [{ type: b.type, ...b.sample }, { type: "hologram" }] })) }),
  ];
  const intro = {
    title: t("Practising gradient descent", "תרגול מורד הגרדיאנט"),
    what_happened: t("You ran **gradient descent** by hand, proved it converges, then coded and measured it.", "הרצתם **מורד גרדיאנט** ידנית, הוכחתם שהוא מתכנס, ואז תכנתתם ומדדתם."),
    taught: [
      { idea: t("The learning rate decides between slow, fast and divergent.", "קצב הלמידה קובע אם נתכנס לאט, מהר או בכלל לא."), slide_ids: slide },
      { idea: t("Mini-batches trade accuracy for speed.", "אצוות קטנות מוותרות על דיוק לטובת מהירות."), slide_ids: [] },
    ],
  };
  if ("plan" in props) {
    return { ...intro, plan: exercises.map((e) => ({ label: e.label, title: e.title, first_page: 1, last_page: 1, solution_first_page: 0, solution_last_page: 0, block_types: ["plot", "tree"] })) };
  }
  if ("what_happened" in props) return { ...intro, items: exercises };
  const asked = new Set([...text.matchAll(/^- (\d+): /gm)].map((m) => m[1]));
  return { items: exercises.filter((e) => asked.has(e.label)) };
}
