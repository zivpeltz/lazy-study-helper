// Homework summaries: pairing files with their solutions, and settling what the AI returns.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { guessSolution, layoutsFor, partDepths, pieceColumns, solutionFor, solutionOwners } from "../../shared/study/homework.ts";
import type { DocRecord, HomeworkPart, PageInfo } from "../../shared/types.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lsh-hw-"));
process.env.LSH_DATA_DIR = data;
process.env.LSH_MOCK_AI = "1"; // the fake AI, never a real one
const { homeworkState, summarizeHomework, toExercise } = await import("../../server/ai/homework.ts");
const { toPlaces } = await import("../../server/ai/paper.ts");
const { homeworkExerciseSchema } = await import("../../server/ai/schemas.ts");
after(() => fs.rmSync(data, { recursive: true, force: true }));

const doc = (title: string, more: Partial<DocRecord> = {}): DocRecord => ({
  id: title, courseId: "c", sectionId: "s1", role: "homework", title, originalName: title, ext: ".pdf", status: "ready", pageCount: 1, kind: "pdf", hasText: true, createdAt: "", order: 0, ...more,
});
const match = (hw: string, ...others: (string | DocRecord)[]) => guessSolution(doc(hw), others.map((o) => (typeof o === "string" ? doc(o) : o)))?.title ?? null;

test("a homework is matched with its solution by name", () => {
  assert.equal(match("HW3", "HW2_sol", "HW3_sol", "HW4_sol"), "HW3_sol");
  assert.equal(match("HW3.pdf", "hw03-solutions.pdf"), "hw03-solutions.pdf");
  assert.equal(match("Assignment 2 2024", "Solution to assignment 2"), "Solution to assignment 2");
  assert.equal(match("תרגיל בית 3", "פתרון תרגיל 2", "פתרון תרגיל 3"), "פתרון תרגיל 3");
  assert.equal(match("תרגיל 4", "תרגיל 4 - פתרון"), "תרגיל 4 - פתרון");
});

test("a file that isn't the solution isn't matched", () => {
  assert.equal(match("HW3", "HW4", "HW3 notes"), null);
  assert.equal(match("HW3", "HW13_sol"), null);
  assert.equal(match("HW3_sol", "HW3 answers"), null); // already a solution
  assert.equal(match("HW3", doc("HW3_sol", { status: "error" })), null);
  assert.equal(match("HW3", doc("Lecture 3 solutions", { role: "slides" })), null);
  assert.equal(match("HW3", doc("Quiz 3 solution", { sectionId: "s2" })), null);
  assert.equal(match("HW3", doc("HW3 solution", { sectionId: "s2" })), "HW3 solution");
});

test("the user's choice of solution wins over the name", () => {
  const docs = [doc("HW3_sol"), doc("Other")];
  assert.equal(solutionFor(doc("HW3"), docs)?.id, "HW3_sol");
  assert.equal(solutionFor(doc("HW3", { solutionId: null }), docs), null);
  assert.equal(solutionFor(doc("HW3", { solutionId: "Other" }), docs)?.id, "Other");
  assert.equal(solutionFor(doc("HW3", { solutionId: "deleted" }), docs)?.id, "HW3_sol");
  assert.equal(solutionOwners([doc("HW3"), ...docs]).get("HW3_sol")?.id, "HW3");
});

const pages: PageInfo[] = [0, 1, 2].map((index) => ({
  index, width: 595, height: 842, text: "x",
  blocks: [{ id: "b1", x: 0, y: 0.1, w: 1, h: 0.1, text: "x" }, { id: "b2", x: 0, y: 0.5, w: 1, h: 0.1, text: "x" }],
}));
const raw = (more: object) => homeworkExerciseSchema.parse({ label: "1", page: 1, parts: [{ label: "a", asked: "Why?", answer: "Because." }], ...more });
const settle = (more: object) => toExercise(raw(more), 0, { pages, slides: new Map([["S1", { docId: "d", docTitle: "D", page: 2, title: "T" }]]) });

test("a place in the original can run over pages, and falls back to the whole page", () => {
  const round = (p: ReturnType<typeof toPlaces>) => p.map((x) => [x.page, Number(x.top.toFixed(2)), Number(x.bottom.toFixed(2))]);
  assert.deepEqual(round(toPlaces(pages, 1, "1:b1", "1:b2")), [[1, 0.09, 0.61]]);
  assert.deepEqual(round(toPlaces(pages, 1, "1:b2", "3:b1")), [[1, 0.49, 1], [2, 0, 1], [3, 0, 0.21]]);
  assert.deepEqual(round(toPlaces(pages, 2, "", "")), [[2, 0, 1]]);
  assert.deepEqual(round(toPlaces(pages, 1, "2:b1", "1:b1")), [[2, 0, 1]]); // backwards
  assert.deepEqual(toPlaces(pages, 9, "9:b1", "9:b2"), []);
});

test("a layout the data can't fill becomes cards", () => {
  assert.equal(settle({ layout: "proof", proof: { claim: "", moves: [] } }).layout, "cards");
  assert.equal(settle({ layout: "sheet" }).layout, "cards");
  assert.equal(settle({ layout: "staircase" }).layout, "cards"); // one part
  assert.equal(settle({ layout: "hologram" }).layout, "cards");
  assert.equal(settle({ layout: "lab", lab: "broken" }).layout, "cards");
  assert.equal(settle({ layout: "proof", proof: { claim: "P", moves: [{ move: "m" }] } }).layout, "proof");
});

test("links the AI made up are dropped", () => {
  const ex = settle({ slide_ids: ["S1", "S99"], parts: [{ label: "a", asked: "q", answer: "r", uses: ["b", "z"] }, { label: "b", asked: "q", answer: "r", uses: ["a"] }] });
  assert.deepEqual(ex.slides.map((s) => s.page), [2]);
  assert.deepEqual(ex.parts.map((p) => p.uses), [[], ["a"]]);
  assert.deepEqual(layoutsFor(ex), ["cards", "staircase"]);
});

test("steps and pieces are placed by what they build on", () => {
  const part = (label: string, uses: string[]) => ({ label, uses }) as HomeworkPart;
  assert.deepEqual(partDepths([part("a", []), part("b", ["a"]), part("c", ["a"]), part("d", ["c", "a"])]), [0, 1, 1, 2]);
  const names = (ps: { name: string; from: string[] }[]) => pieceColumns(ps).map((c) => c.map((p) => p.name));
  assert.deepEqual(names([{ name: "out", from: ["mid"] }, { name: "in", from: [] }, { name: "mid", from: ["in"] }]), [["in"], ["mid"], ["out"]]);
  assert.equal(names([{ name: "x", from: ["y"] }, { name: "y", from: ["x"] }]).flat().length, 2); // a circle still ends
});

test("long homework is read in steps, and comes out whole and in order", async () => {
  const dir = path.join(data, "courses", "c");
  const put = (file: string, body: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(body));
  };
  put("course.json", { id: "c", uid: "u", name: "ML", hue: 1, explanationLanguage: "English", sections: [], createdAt: "", updatedAt: "" });
  put("docs/hw/doc.json", doc("HW9", { id: "hw", kind: "text" }));
  put("docs/hw/pages.json", [{ ...pages[0], text: "Question 1. Why? ".repeat(1200) }]);
  const steps: string[] = [];
  let cost = 0;
  const s = await summarizeHomework("c", "hw", { onProgress: (_d, _t, m) => steps.push(m), onCost: (c) => (cost += c) });
  assert.equal(steps.length, 4); // the structure, then 9 exercises three at a time
  assert.deepEqual(s.exercises.map((e) => [e.id, e.label]), [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`ex${n}`, String(n)]));
  assert.ok(Math.abs(s.usage.costUsd - cost) < 1e-9);
  assert.deepEqual(homeworkState("c", "hw"), { summary: s, solutionId: null, stale: false });

  // A solution that turns up later makes it out of date.
  put("docs/sol/doc.json", doc("HW9 solution", { id: "sol", kind: "text" }));
  const later = homeworkState("c", "hw");
  assert.deepEqual([later.solutionId, later.stale], ["sol", true]);
});
