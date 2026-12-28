// The shared study logic on its own: no disk, a fixed clock and a fixed random source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../../shared/study/bm25.ts";
import { buildMaterialIndex, pickChunks } from "../../shared/study/retrieve.ts";
import { buildSearchIndex, search, searchSlides, snippet } from "../../shared/study/search.ts";
import { dueCards, nextQuizRecord, quizQuestions, quizRound } from "../../shared/study/quiz.ts";
import type { CardState, GlossaryEntry } from "../../shared/types.ts";
import { chunks, docs, explanations, glossary, notes, pages } from "./course.ts";

const NOW = Date.parse("2026-03-01T12:00:00Z");
const byId = (id: string) => docs.find((d) => d.id === id)!;
const decks = ["graphs", "hebrew"].map((id) => ({ doc: byId(id), pages: pages[id], explanations: explanations[id] ?? [] }));
const material = buildMaterialIndex(["book", "notes2"].map((id) => ({ doc: byId(id), chunks: chunks[id] })));
const index = buildSearchIndex({
  decks,
  notes: Object.entries(notes).flatMap(([docId, n]) => Object.entries(n).map(([page, x]) => ({ docId, docTitle: byId(docId).title, page: Number(page), ...x }))),
  glossary,
});
const find = (q: string, limit?: number) => search(index, () => material, q, limit);

test("Hebrew words match with their prefixes, final letters and niqqud set aside", () => {
  assert.ok(tokenize("והעצים").includes(tokenize("עצים")[0]));
  assert.ok(tokenize("בשורש").includes("שורש"));
  assert.deepEqual(tokenize("שָׁלוֹם"), tokenize("שלום"));
  assert.deepEqual(tokenize("של את על"), []);
});

test("English words match across plurals and verb forms", () => {
  assert.deepEqual(tokenize("The trees"), tokenize("tree"));
  assert.deepEqual(tokenize("queries visited"), tokenize("query visit"));
});

test("search finds Hebrew slides, terms and material", () => {
  const hits = find("בשורש");
  assert.deepEqual(new Set(hits.map((h) => h.kind)), new Set(["slide", "term", "material"]));
  assert.ok(hits.some((h) => h.termId === "t-root"));
});

test("search ranks best first, keeps to the limit, and ignores empty queries", () => {
  const hits = find("search");
  assert.ok(hits.length > 2);
  assert.ok(hits.every((h, i) => !i || hits[i - 1].score >= h.score));
  assert.equal(find("search", 2).length, 2);
  for (const q of ["", "  ", "the of"]) assert.deepEqual(find(q), []);
});

test("an empty search doesn't load the written material", () => {
  search(index, () => assert.fail("loaded the material"), "the");
});

test("slide search returns slides only", () => {
  const hits = searchSlides(index, "queue stack", 5);
  assert.ok(hits.length);
  assert.ok(hits.every((h) => ["graphs", "hebrew"].includes(h.docId)));
});

test("a snippet shows the text around the match", () => {
  const text = `${"start ".repeat(60)}needle ${"end ".repeat(80)}`;
  const s = snippet(text, "needles");
  assert.ok(s.startsWith("…") && s.endsWith("…") && s.includes("needle"));
  assert.equal(snippet("short text", "missing"), "short text");
});

test("retrieval prefers the slide's section, and takes at most two passages from one place", () => {
  const plain = pickChunks(material, "search stack");
  const inSection = pickChunks(material, "search stack", { sectionId: "s2" });
  const score = (hits: typeof plain) => hits.find((h) => h.doc.id === "notes2")!.score;
  assert.ok(score(inSection) > score(plain));
  const samePage = ["a", "b", "c"].map((id) => ({ id, docId: "book", page: 1, pageEnd: 1, text: `queue ${id}${id}` }));
  assert.equal(pickChunks(buildMaterialIndex([{ doc: byId("book"), chunks: samePage }]), "queue").length, 2);
  assert.deepEqual(pickChunks(buildMaterialIndex([]), "queue"), []);
});

test("a quiz round depends only on the records and the random source", () => {
  const all = quizQuestions(decks);
  const ids = (random: () => number) => quizRound(all, {}, 10, random).questions.map((q) => q.id);
  const rising = () => { let x = 0; return () => (x += 0.1); };
  assert.deepEqual(ids(rising()), ["hebrew:1", "graphs:3", "graphs:2"]);
  assert.deepEqual(ids(() => 0), ["graphs:2", "graphs:3", "hebrew:1"]);
  assert.equal(quizRound(all, {}, 1, Math.random).total, 3);
});

test("a quiz answer makes a new record and leaves the old one alone", () => {
  const first = nextQuizRecord(undefined, false, NOW);
  assert.deepEqual(first, { right: 0, wrong: 1, lastAt: new Date(NOW).toISOString(), lastRight: false });
  assert.deepEqual(nextQuizRecord(first, true, NOW + 1000), { right: 1, wrong: 1, lastAt: new Date(NOW + 1000).toISOString(), lastRight: true });
  assert.equal(first.right, 0);
});

test("due cards: oldest first, at most 15 new ones, entries without a definition left out", () => {
  const state = (due: number): CardState => ({ interval: 1, ease: 2.5, reps: 1, lapses: 0, due: new Date(due).toISOString(), lastAt: "" });
  const many: GlossaryEntry[] = Array.from({ length: 20 }, (_, i) => ({ ...glossary[0], id: `n${i}` }));
  const r = dueCards([...glossary, ...many], { "t-queue": state(NOW), "t-stack": state(NOW - 1000), "t-root": state(NOW + 1) }, NOW);
  assert.deepEqual(r.cards.slice(0, 2).map((c) => c.entry.id), ["t-stack", "t-queue"]);
  assert.deepEqual([r.cards.length, r.due, r.fresh, r.total, r.nextDue], [17, 2, 20, 23, new Date(NOW + 1).toISOString()]);
});
