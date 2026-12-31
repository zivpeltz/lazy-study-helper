// Blocks, and marking and keeping practice exams.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BLOCKS, blocksJsonSchema, blocksText, sampleBlocks, toBlocks } from "../../shared/blocks/index.ts";
import { parseExpr } from "../../shared/blocks/expr.ts";
import { autoMark, byTopic, guideMark, helpUsed, readNumber, shuffled, tally, toRetry } from "../../shared/study/practice.ts";
import type { ExamInput, ExamItem, PageInfo } from "../../shared/types.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lsh-exam-"));
process.env.LSH_DATA_DIR = data;
process.env.LSH_MOCK_AI = "1"; // the fake AI, never a real one
const { examState, markExam, prepareExam, toItems } = await import("../../server/ai/exam.ts");
const { saveAnswer, setHelp, startAttempt } = await import("../../server/store/attempts.ts");
const { examQuestionSchema } = await import("../../server/ai/schemas.ts");
after(() => fs.rmSync(data, { recursive: true, force: true }));

test("every block's sample survives checking, and is searchable", () => {
  assert.deepEqual(sampleBlocks().map((b) => b.type), BLOCKS.map((b) => b.type));
  for (const b of sampleBlocks()) assert.ok(blocksText([b]).length > 5, b.type);
});

test("broken, empty and unknown blocks are left out, never thrown", () => {
  assert.deepEqual(toBlocks(null), []);
  assert.deepEqual(toBlocks([null, 3, {}, { type: "hologram" }]), []);
  for (const b of BLOCKS) {
    assert.deepEqual(toBlocks([{ type: b.type }]), [], `${b.type} without data`);
    const broken = Object.fromEntries(Object.keys(b.data.shape).map((k) => [k, 7]));
    assert.deepEqual(toBlocks([{ type: b.type, ...broken }]), [], `${b.type} with the wrong data`);
  }
});

test("the block format is one structured outputs accept", () => {
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.type === "object") {
      assert.equal(o.additionalProperties, false);
      assert.deepEqual([...(o.required as string[])].sort(), Object.keys(o.properties as object).sort());
    }
    Object.values(o).forEach(walk);
  };
  walk(blocksJsonSchema());
});

test("plot formulas are worked out without running them as code", () => {
  assert.equal(parseExpr("(x - 3)^2 + 1")!(5), 5);
  assert.equal(parseExpr("2x")!(4), 8);
  assert.equal(parseExpr("-x^2")!(3), -9);
  assert.equal(parseExpr("constructor(x)"), null);
  assert.equal(parseExpr("x +"), null);
});

test("numbers are read the way people write them", () => {
  const cases: [string, number | null][] = [["0.8", 0.8], ["1,200", 1200], ["0,5", 0.5], ["3/4", 0.75], ["2e-3", 0.002], ["1.2 * 10^3", 1200], ["1.2 ms", 1.2], ["−4", -4], ["none", null], ["", null], ["1/0", null]];
  for (const [s, n] of cases) {
    const got = readNumber(s);
    assert.ok(n === null ? got === null : got !== null && Math.abs(got - n) < 1e-9, `${s} → ${got}`);
  }
});

const item = (input: ExamInput, more: Partial<ExamItem> = {}): ExamItem => ({
  id: "q1-1", question: "1", part: "", stem: "", asked: "?", figure: false, where: [], points: 10, input, topic: "T", nudge: "", firstStep: "", keyIdea: "", slides: [], slidesWeak: false, readings: [], answer: "A", source: "ai", guide: [], ...more,
});

test("choices, numbers and orderings mark themselves; writing doesn't", () => {
  const one = item({ kind: "choice", options: [{ text: "a", correct: false }, { text: "b", correct: true }] });
  assert.equal(autoMark(one, { picks: [1] } as never)?.points, 10);
  assert.equal(autoMark(one, { picks: [0] } as never)?.points, 0);
  const two = item({ kind: "choice", options: [{ text: "a", correct: true }, { text: "b", correct: true }, { text: "c", correct: false }] });
  assert.equal(autoMark(two, { picks: [0] } as never)?.points, 5);
  assert.equal(autoMark(two, { picks: [0, 1, 2] } as never)?.points, 5); // ticking everything isn't knowing
  const num = item({ kind: "number", value: 0.8, unit: "" });
  assert.equal(autoMark(num, { text: "4/5" } as never)?.points, 10);
  assert.equal(autoMark(num, { text: "0.85" } as never)?.points, 0);
  const order = item({ kind: "order", steps: ["a", "b", "c"] });
  assert.equal(autoMark(order, { picks: [0, 1, 2] } as never)?.points, 10);
  assert.equal(autoMark(order, { picks: [1, 0, 2] } as never)?.points, 0);
  assert.equal(autoMark(item({ kind: "text" }), { text: "because" } as never), null);
  assert.equal(autoMark(one, undefined), null);
});

test("steps are mixed the same way each time, and never come out solved", () => {
  for (let n = 2; n < 9; n++) for (const id of ["q1-1", "q2-1", "q7-3"]) {
    const s = shuffled(n, id);
    assert.deepEqual(s, shuffled(n, id));
    assert.deepEqual([...s].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
    assert.ok(s.some((v, i) => v !== i));
  }
});

test("ticking the guide gives points out of what the question is worth", () => {
  const i = item({ kind: "text" }, { guide: [{ what: "a", points: 3 }, { what: "b", points: 1 }] });
  assert.equal(guideMark(i, [0, 1]).points, 10);
  assert.equal(guideMark(i, [0]).points, 7.5);
  assert.equal(guideMark(i, []).points, 0);
});

test("results add up by topic, and what needed help comes back", () => {
  const items = [item({ kind: "text" }, { id: "a", topic: "X" }), item({ kind: "text" }, { id: "b", topic: "Y" }), item({ kind: "text" }, { id: "c", topic: "Y" }), item({ kind: "text" }, { id: "d", topic: "Z" })];
  const answers = {
    a: { text: "x", mark: { points: 10, by: "self" } },
    b: { text: "x", mark: { points: 4, by: "ai" } },
    c: { text: "x", mark: { points: 10, by: "ai" }, opened: ["material"] },
  } as never;
  assert.deepEqual(tally(items, answers), { points: 24, max: 30 });
  assert.deepEqual(byTopic(items, answers).map((t) => [t.topic, t.points, t.max]), [["Y", 14, 20], ["X", 10, 10]]);
  assert.deepEqual(toRetry(items, answers).map((i) => i.id), ["b", "c"]);
  assert.equal(helpUsed({ opened: ["nudge", "topic"] } as never), "nudge");
});

const page: PageInfo = { index: 0, width: 595, height: 842, text: "x", blocks: [{ id: "b1", x: 0, y: 0.1, w: 1, h: 0.1, text: "x" }] };
const settle = (part: object, more: object = {}) =>
  toItems(examQuestionSchema.parse({ label: "1", page: 1, parts: [{ asked: "Why?", answer: "Because.", ...part }], ...more }), 0, { pages: [page], links: () => ({ slides: [], slidesWeak: true, readings: [] }) })[0];

test("a question the AI set up badly still becomes one you can answer", () => {
  assert.equal(settle({ input: "choice", options: [{ text: "a", correct: false }, { text: "b", correct: false }] }).input.kind, "text");
  assert.equal(settle({ input: "number", number: "about right" }).input.kind, "text");
  assert.equal(settle({ input: "order", order: ["a", "b"] }).input.kind, "text");
  assert.equal(settle({ input: "telepathy" }).input.kind, "text");
  assert.deepEqual(settle({ input: "number", number: 0.8 }).input, { kind: "number", value: 0.8, unit: "" });
  assert.equal(settle({ guide: [{ what: "a", points: 2 }, { what: "b", points: 3 }] }).points, 5);
  assert.equal(settle({}).points, 1);
  assert.equal(settle({ asked: "" }, { stem: "Prove it." }).asked, "Prove it.");
});

test("an exam is prepared, practised, marked and picked up where it was left", async () => {
  const dir = path.join(data, "courses", "c");
  const put = (file: string, body: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(body));
  };
  const doc = (id: string, title: string, role = "exam") => ({ id, courseId: "c", sectionId: null, role, title, originalName: title, ext: ".pdf", status: "ready", pageCount: 1, kind: "text", hasText: true, createdAt: "", order: 0 });
  put("course.json", { id: "c", uid: "u", name: "ML", hue: 1, explanationLanguage: "English", sections: [], createdAt: "", updatedAt: "" });
  put("docs/ex/doc.json", doc("ex", "Exam 2024"));
  put("docs/ex/pages.json", [{ ...page, text: "Question 1. Why?" }]);
  put("docs/sol/doc.json", doc("sol", "Exam 2024 solution"));
  put("docs/sol/pages.json", [{ ...page, text: "Question 1. The secret answer is gradient." }]);

  const paper = await prepareExam("c", "ex");
  assert.equal(paper.solutionId, "sol");
  assert.deepEqual(paper.items.map((i) => i.input.kind), ["text", "number", "choice", "order", "math", "code"]);
  for (const i of paper.items) {
    assert.equal(i.guide.reduce((n, g) => n + g.points, 0), i.points);
    assert.ok(i.readings.every((r) => r.docId !== "sol" && r.docId !== "ex"), "an exam file is never offered as material");
  }

  assert.equal(examState("c", "ex").attempt, null);
  setHelp("c", paper, "none");
  saveAnswer("c", paper, "q1-1", { text: "They shrink" });
  saveAnswer("c", paper, "q1-1", { opened: "nudge" });
  saveAnswer("c", paper, "q1-1", { opened: "nudge", status: "done" });
  saveAnswer("c", paper, "q1-2", { text: "1", mark: { points: 99, by: "self" } });
  assert.throws(() => saveAnswer("c", paper, "q9-9", { text: "x" }), /No such question/);
  let a = examState("c", "ex").attempt!;
  assert.equal(a.help, "none");
  assert.deepEqual([a.answers["q1-1"].text, a.answers["q1-1"].opened, a.answers["q1-1"].status], ["They shrink", ["nudge"], "done"]);
  assert.equal(a.answers["q1-2"].mark!.points, 5); // never above what it's worth

  a = await markExam("c", "ex", ["q1-1", "q4-1"]); // the second has no answer
  assert.deepEqual([a.answers["q1-1"].mark!.by, a.answers["q1-1"].mark!.points], ["ai", 4]);
  assert.equal(a.answers["q4-1"], undefined);
  await assert.rejects(markExam("c", "ex", ["q4-1"]), /no answer/);

  const again = startAttempt("c", paper, { only: ["q1-1", "nope"] });
  assert.deepEqual([again.only, again.help, again.answers], [["q1-1"], "none", {}]);
  put("ai/ex/exam.json", { ...paper, createdAt: "later" });
  assert.equal(examState("c", "ex").attempt, null); // its questions may have changed
});

test("attempts stay out of an exported course and go with a deleted exam", async () => {
  const { deleteDoc } = await import("../../server/store/courses.ts");
  const file = path.join(data, "courses", "c", "attempts", "ex.json");
  assert.ok(fs.existsSync(file));
  assert.match(fs.readFileSync(new URL("../../server/store/share.ts", import.meta.url), "utf8"), /attempts/);
  deleteDoc("c", "ex");
  assert.ok(!fs.existsSync(file));
});
