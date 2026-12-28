// The study tools as the server runs them, reading a course from disk. The expected answers in
// expected/server-study.json were recorded before the logic moved to shared/study/, so they catch
// any change in results. Record them again (only after a change that is meant) with LSH_RECORD=1.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COURSE_ID, writeCourse } from "./course.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lsh-unit-"));
process.env.LSH_DATA_DIR = data; // read when the server's config is first imported, below
const EXPECTED = path.join(import.meta.dirname, "expected", "server-study.json");
const DAY = 86_400_000;
const past = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const card = (due: string) => ({ interval: 1, ease: 2.5, reps: 1, lapses: 0, due, lastAt: past(9) });

writeCourse(data);
const { searchCourse, searchSlides } = await import("../../server/study/search.ts");
const { retrieve } = await import("../../server/retrieval/retrieve.ts");
const { quizQuestions, quizRound, dueCards } = await import("../../server/study/quiz.ts");
const { examMap } = await import("../../server/study/exams.ts");
const { getStudy, recordQuiz } = await import("../../server/store/study.ts");

before(() => assert.ok(data.startsWith(os.tmpdir())));
after(() => fs.rmSync(data, { recursive: true, force: true }));

test("search, retrieval, exam matching and quiz questions give the recorded answers", () => {
  const round = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === "score" ? Number((x as number).toFixed(6)) : x)));
  const actual = round({
    search: Object.fromEntries(["queue", "breadth first search", "trees", "חיפוש בעץ", "בשורש", "the", "", "zebra"].map((q) => [q, searchCourse(COURSE_ID, q)])),
    limited: searchCourse(COURSE_ID, "search", 2),
    slides: searchSlides(COURSE_ID, "search with a stack or a queue"),
    retrieve: retrieve(COURSE_ID, "search queue stack vertices").map((r) => ({ id: r.chunk.id, doc: r.doc.id, score: r.score })),
    retrieveSection: retrieve(COURSE_ID, "search stack", { sectionId: "s2" }).map((r) => ({ id: r.chunk.id, score: r.score })),
    retrieveRange: retrieve(COURSE_ID, "search stack", { ranges: [{ docId: "book", fromPage: 9, toPage: 12 }], k: 2 }).map((r) => ({ id: r.chunk.id, score: r.score })),
    exams: examMap(COURSE_ID),
    quiz: quizQuestions(COURSE_ID),
    quizDeck: quizQuestions(COURSE_ID, { docId: "graphs" }).map((q) => q.id),
    quizSection: quizQuestions(COURSE_ID, { sectionId: "s2" }).map((q) => q.id),
  });
  if (process.env.LSH_RECORD) {
    fs.mkdirSync(path.dirname(EXPECTED), { recursive: true });
    fs.writeFileSync(EXPECTED, `${JSON.stringify(actual, null, 1)}\n`);
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(EXPECTED, "utf8")));
});

test("a quiz answer is recorded on disk and counted", () => {
  writeCourse(data);
  recordQuiz(COURSE_ID, "graphs:2", false);
  const r = recordQuiz(COURSE_ID, "graphs:2", true);
  assert.deepEqual({ right: r.right, wrong: r.wrong, lastRight: r.lastRight }, { right: 1, wrong: 1, lastRight: true });
  assert.ok(Math.abs(Date.parse(r.lastAt) - Date.now()) < 5000);
  assert.deepEqual(getStudy(COURSE_ID).quiz["graphs:2"], r);
});

test("a quiz round asks missed questions, then new ones, then known ones", () => {
  writeCourse(data, { quiz: { "graphs:2": { right: 3, wrong: 0, lastAt: past(1), lastRight: true }, "hebrew:1": { right: 0, wrong: 1, lastAt: past(1), lastRight: false } } });
  for (let i = 0; i < 20; i++) assert.deepEqual(quizRound(COURSE_ID, {}, 10).questions.map((q) => q.id), ["hebrew:1", "graphs:3", "graphs:2"]);
  const one = quizRound(COURSE_ID, {}, 0);
  assert.equal(one.questions.length, 1);
  assert.equal(one.total, 3);
});

test("cards due now come first, then new ones; later ones are only counted", () => {
  const later = new Date(Date.now() + 5 * DAY).toISOString();
  writeCourse(data, { cards: { "t-stack": card(later), "t-root": card(past(2)) } });
  const r = dueCards(COURSE_ID);
  assert.deepEqual(r.cards.map((c) => c.entry.id), ["t-root", "t-queue"]);
  assert.deepEqual({ due: r.due, fresh: r.fresh, total: r.total, nextDue: r.nextDue }, { due: 1, fresh: 1, total: 3, nextDue: later });
});
