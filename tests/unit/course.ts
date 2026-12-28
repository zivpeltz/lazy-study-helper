// A small generated course for the unit tests: two decks (English and Hebrew), a book chapter,
// an exam, notes and a dictionary. `writeCourse` puts it on disk the way the server stores it.
import fs from "node:fs";
import path from "node:path";
import type { Chunk, DocRecord, DocRole, GlossaryEntry, PageInfo, SlideExplanation, SlideNote, StudyState } from "../../shared/types.ts";

export const COURSE_ID = "course1";
const AT = "2026-01-01T00:00:00.000Z";

const doc = (id: string, role: DocRole, title: string, pageCount: number, order: number, sectionId: string | null): DocRecord => ({
  id, courseId: COURSE_ID, sectionId, role, title, originalName: `${title}.pdf`, ext: ".pdf", status: "ready", pageCount, kind: "pdf", hasText: true, createdAt: AT, order,
});
const page = (index: number, text: string): PageInfo => ({ index, width: 960, height: 540, text, blocks: [] });
const explanation = (docId: string, n: number, slideTitle: string, tldr: string, body: string, check: SlideExplanation["checkYourself"]): SlideExplanation => ({
  docId, page: n, slideTitle, tldr, explanation: body, importance: "core", pointers: [], citations: [], keyTerms: [], checkYourself: check,
  usage: { model: "mock", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 }, createdAt: AT, usedMaterial: false,
});
const term = (id: string, name: string, aliases: string[], definition: string, docId: string, p: number): GlossaryEntry => ({ id, term: name, aliases, definition, sources: [{ docId, page: p }], updatedAt: AT });

export const docs: DocRecord[] = [
  doc("graphs", "slides", "Lecture 1 - Graphs", 3, 0, "s1"),
  doc("hebrew", "slides", "הרצאה 2 - עצים", 2, 1, "s2"),
  doc("book", "reading", "Algorithms book", 9, 2, null),
  doc("notes2", "reading", "Trees summary", 2, 3, "s2"),
  { ...doc("broken", "slides", "Broken deck", 0, 4, "s1"), status: "error" },
  doc("exam", "exam", "Exam 2024", 1, 5, null),
];

export const pages: Record<string, PageInfo[]> = {
  graphs: [
    page(0, "Graphs\nVertices and edges"),
    page(1, "Breadth first search\nVisits the vertices level by level using a queue"),
    page(2, "Depth first search\nGoes deep with a stack, then backtracks"),
  ],
  hebrew: [page(0, "עצים בינאריים\nלכל צומת לכל היותר שני בנים"), page(1, "חיפוש בעץ\nהחיפוש יורד מהשורש אל העלים")],
  exam: [page(0, "Question 1\nRun breadth first search from vertex A and show the queue.\nQuestion 2\nExplain how depth first search backtracks with a stack.")],
};

export const explanations: Record<string, SlideExplanation[]> = {
  graphs: [
    explanation("graphs", 1, "What a graph is", "A graph is **vertices** joined by edges.", "Think of a road map [[p1]].\n- cities are vertices\n- roads are edges", null),
    explanation("graphs", 2, "BFS", "BFS explores in rings.", "It keeps a *queue* [[c1]], so the distance $d(v)$ is right the first time.", { question: "Why a queue?", answer: "First in, first out keeps the levels in order." }),
    explanation("graphs", 3, "DFS", "DFS follows one path to its end.", "A stack remembers where to return.", { question: "What does DFS use?", answer: "A stack." }),
  ],
  hebrew: [explanation("hebrew", 1, "עץ בינארי", "לכל צומת עד שני בנים.", "העץ מתחיל בשורש ומסתיים בעלים.", { question: "כמה בנים יש לצומת?", answer: "לכל היותר שניים." })],
};

export const chunks: Record<string, Chunk[]> = {
  book: [
    { id: "b1", docId: "book", page: 1, pageEnd: 2, heading: "Searching graphs", text: "Breadth first search uses a queue to visit vertices in order of distance." },
    { id: "b2", docId: "book", page: 2, pageEnd: 2, heading: "Queues", text: "A queue holds the vertices waiting for the search." },
    { id: "b3", docId: "book", page: 3, pageEnd: 3, heading: "Search order", text: "The search visits each vertex once; the queue never holds one twice." },
    { id: "b4", docId: "book", page: 8, pageEnd: 9, heading: "Stacks", text: "Depth first search keeps a stack of vertices." },
  ],
  notes2: [{ id: "n1", docId: "notes2", page: 1, pageEnd: 1, text: "סיכום על עצים: החיפוש בעץ מתחיל בשורש. Search a tree from its root with a stack." }],
};

export const notes: Record<string, Record<string, SlideNote>> = {
  graphs: { "2": { text: "Remember: the queue is what makes BFS shortest-path", updatedAt: AT } },
};

export const glossary: GlossaryEntry[] = [
  term("t-queue", "Queue", ["תור"], "First in, first out list.", "graphs", 2),
  term("t-stack", "Stack", [], "Last in, **first** out list.", "graphs", 3),
  term("t-root", "שורש", ["Root"], "הצומת העליון בעץ.", "hebrew", 1),
  term("t-empty", "Unfinished", [], " ", "hebrew", 2),
];

export function writeCourse(dataDir: string, study: Partial<StudyState> = {}): void {
  const dir = path.join(dataDir, "courses", COURSE_ID);
  const put = (file: string, data: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  };
  const sections = [{ id: "s1", title: "Graphs", kind: "lecture", createdAt: AT }, { id: "s2", title: "Trees", kind: "lecture", createdAt: AT }];
  put("course.json", { id: COURSE_ID, uid: "uid1", name: "Algorithms", hue: 200, explanationLanguage: "auto", sections, createdAt: AT, updatedAt: AT });
  for (const d of docs) put(`docs/${d.id}/doc.json`, d);
  for (const [id, p] of Object.entries(pages)) put(`docs/${id}/pages.json`, p);
  for (const [id, c] of Object.entries(chunks)) put(`docs/${id}/chunks.json`, c);
  for (const [id, list] of Object.entries(explanations)) for (const e of list) put(`ai/${id}/slide-${e.page}.json`, e);
  for (const [id, n] of Object.entries(notes)) put(`notes/${id}.json`, n);
  put("glossary.json", { version: 1, entries: glossary });
  put("study.json", study);
}
