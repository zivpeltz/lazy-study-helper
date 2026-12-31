// Generates a small sample course (a slide deck, a textbook chapter, and a homework and an exam with their solutions) for trying the app.
// Usage: npx tsx scripts/make-sample.ts [outDir]
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const out = path.resolve(process.argv[2] ?? "sample");
fs.mkdirSync(out, { recursive: true });

async function slides() {
  const pdf = await PDFDocument.create();
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const W = 960;
  const H = 540;
  const deck: { title: string; bullets?: string[]; code?: string[]; plot?: boolean }[] = [
    { title: "Lecture 3: Gradient Descent", bullets: ["Intro to Machine Learning", "Spring semester"] },
    {
      title: "Recap: the loss function",
      bullets: ["Model: f(x; w) = w0 + w1 x", "Loss: L(w) = (1/n) * sum_i (f(x_i; w) - y_i)^2", "Goal: find w that minimizes L(w)"],
    },
    {
      title: "The update rule",
      bullets: ["Start from an initial guess w(0)", "Repeat: w(t+1) = w(t) - eta * grad L(w(t))", "eta is the learning rate", "Stop when the gradient is close to zero"],
    },
    { title: "Learning rate matters", bullets: ["Too small: slow convergence", "Too large: overshoot / divergence"], plot: true },
    {
      title: "In code",
      code: ["w = init()", "for t in range(T):", "    g = grad(L, w)", "    w = w - eta * g", "    if norm(g) < tol: break"],
    },
    { title: "Stochastic gradient descent", bullets: ["Use a random mini-batch to estimate the gradient", "Much cheaper per step, noisier path", "Standard choice for large datasets"] },
    { title: "Questions?", bullets: [] },
  ];
  for (const s of deck) {
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 90, width: W, height: 90, color: rgb(0.13, 0.2, 0.42) });
    page.drawText(s.title, { x: 48, y: H - 60, size: 34, font: bold, color: rgb(1, 1, 1) });
    let y = H - 150;
    for (const b of s.bullets ?? []) {
      page.drawText(`•  ${b}`, { x: 60, y, size: 24, font: reg, color: rgb(0.1, 0.1, 0.12) });
      y -= 52;
    }
    if (s.code) {
      page.drawRectangle({ x: 56, y: H - 140 - s.code.length * 36 - 20, width: 560, height: s.code.length * 36 + 30, color: rgb(0.95, 0.95, 0.97) });
      s.code.forEach((line, i) => page.drawText(line, { x: 76, y: H - 170 - i * 36, size: 22, font: mono, color: rgb(0.1, 0.1, 0.3) }));
    }
    if (s.plot) {
      // Two loss curves: zig-zag (too large) and smooth (good)
      const ox = 560;
      const oy = 90;
      page.drawLine({ start: { x: ox, y: oy }, end: { x: ox + 340, y: oy }, thickness: 2 });
      page.drawLine({ start: { x: ox, y: oy }, end: { x: ox, y: oy + 240 }, thickness: 2 });
      let prev = { x: ox, y: oy + 220 };
      for (let i = 1; i <= 30; i++) {
        const p = { x: ox + i * 11, y: oy + 20 + 200 * Math.exp(-i / 6) };
        page.drawLine({ start: prev, end: p, thickness: 3, color: rgb(0.1, 0.5, 0.3) });
        prev = p;
      }
      prev = { x: ox, y: oy + 220 };
      for (let i = 1; i <= 30; i++) {
        const p = { x: ox + i * 11, y: oy + 120 + (i % 2 ? 90 : -60) * (1 + i / 40) * 0.6 };
        page.drawLine({ start: prev, end: p, thickness: 2, color: rgb(0.8, 0.2, 0.2) });
        prev = p;
      }
    }
  }
  fs.writeFileSync(path.join(out, "Lecture 3 - Gradient Descent.pdf"), await pdf.save());
}

async function book() {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const pages: { heading: string; paras: string[] }[] = [
    {
      heading: "Chapter 4. Optimization",
      paras: [
        "Most learning algorithms are posed as optimization problems: we define a loss function that measures how badly a model with parameters w fits the training data, and we search for the parameters that make this loss as small as possible.",
        "For linear regression with squared error the minimizer can be written in closed form, but for almost every other model it cannot. We therefore turn to iterative methods that improve a guess step by step.",
      ],
    },
    {
      heading: "4.1 Gradient descent",
      paras: [
        "The gradient of the loss points in the direction of steepest increase. Gradient descent takes a small step in the opposite direction: w(t+1) = w(t) - eta * grad L(w(t)). The step size eta is called the learning rate.",
        "If the learning rate is too small, progress is slow and many iterations are needed. If it is too large, the iterates overshoot the minimum and may oscillate or even diverge. In practice eta is tuned on a validation set or decayed over time.",
        "A common stopping rule is to halt when the norm of the gradient falls below a tolerance, since at a minimum of a smooth function the gradient is zero.",
      ],
    },
    {
      heading: "4.2 Stochastic and mini-batch gradient descent",
      paras: [
        "Computing the full gradient requires a pass over the entire training set. Stochastic gradient descent instead estimates the gradient from a single random example, or from a small random mini-batch.",
        "Each step is far cheaper, and although the path towards the minimum is noisy, the method usually reaches a good solution much faster in wall-clock time. This is why mini-batch SGD is the standard choice for training on large datasets.",
      ],
    },
  ];
  for (const p of pages) {
    const page = pdf.addPage([595, 842]);
    page.drawText(p.heading, { x: 60, y: 770, size: 20, font: bold });
    let y = 730;
    for (const para of p.paras) {
      const words = para.split(" ");
      let line = "";
      for (const w of words) {
        if (reg.widthOfTextAtSize(`${line} ${w}`, 12) > 475) {
          page.drawText(line.trim(), { x: 60, y, size: 12, font: reg });
          y -= 17;
          line = "";
        }
        line += ` ${w}`;
      }
      page.drawText(line.trim(), { x: 60, y, size: 12, font: reg });
      y -= 30;
    }
  }
  fs.writeFileSync(path.join(out, "Textbook - Chapter 4 Optimization.pdf"), await pdf.save());
}

/** Plain pages of text: a homework, an exam, or a solution. */
async function sheet(name: string, pages: string[][]) {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    lines.forEach((line, i) => page.drawText(line, { x: 60, y: 770 - i * 44, size: 13, font: reg }));
  }
  fs.writeFileSync(path.join(out, name), await pdf.save());
}

await slides();
await book();
await sheet("HW3.pdf", [
  ["Homework 3: gradient descent", "Question 1. Run the update rule w(t+1) = w(t) - eta * grad L(w(t)) from w = 1.", "a. What is the learning rate doing here?", "b. When does the gradient get close to zero?", "Question 2. Write the training loop."],
  ["c. Use a random mini-batch to estimate the gradient.", "Question 3. What happens when the learning rate is too large?"],
]);
await sheet("HW3_sol.pdf", [["Homework 3: solution", "Question 1. w = 0.8, then 0.64.", "Question 3. It overshoots and diverges."]]);
await sheet("Exam 2024.pdf", [
  ["Final exam 2024. Closed book. 90 minutes.", "Question 1. Let L(w) = w^2. a. Why do the steps get smaller? b. What is w1 for w0 = 1 and eta = 0.1?", "Question 2. What happens when the step is far too large?", "Question 3. Put one training step in order.", "Question 4. Derive the best w.", "Question 5. Write the update."],
]);
await sheet("Exam 2024 solution.pdf", [["Final exam 2024: solution", "Question 1. b. 0.8", "Question 2. It diverges."]]);
console.log(`Sample course written to ${out}`);
