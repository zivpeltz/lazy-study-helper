// Search the whole course: slides (their text and explanations), your notes, the dictionary
// and the written material. Keyword search (BM25), no AI call.
import { BM25, tokenize } from "../retrieval/bm25.ts";
import { retrieve } from "../retrieval/retrieve.ts";
import { getPages } from "../store/courses.ts";
import { getGlossary } from "../store/glossary.ts";
import { listNotes } from "../store/notes.ts";
import { allExplanations, slideDecks } from "./collect.ts";
import type { SearchHit } from "../../shared/types.ts";

type Item = Omit<SearchHit, "score" | "snippet"> & { text: string };

const cache = new Map<string, { at: number; bm25: BM25<Item> }>();

/** Built per course and kept for a minute: searching as you type reuses it. */
function index(courseId: string): BM25<Item> {
  const hit = cache.get(courseId);
  if (hit && Date.now() - hit.at < 60_000) return hit.bm25;
  const bm25 = new BM25<Item>();
  const explained = new Map(allExplanations(courseId).map((d) => [d.doc.id, new Map(d.explanations.map((e) => [e.page, e]))]));
  for (const doc of slideDecks(courseId)) {
    const pages = getPages(courseId, doc.id);
    pages.forEach((p, i) => {
      const e = explained.get(doc.id)?.get(i + 1);
      // What's shown: the slide's text, then the explanation (the title is shown on its own).
      const text = [p.text, e?.tldr, e?.explanation].filter(Boolean).map((t) => plain(t!)).join("\n");
      if (!text.trim()) return;
      // Slide titles and text weigh more than the explanation around them.
      bm25.add({ kind: "slide", docId: doc.id, docTitle: doc.title, page: i + 1, title: e?.slideTitle || firstLine(p.text) || `Slide ${i + 1}`, text }, `${e?.slideTitle ?? ""}\n${p.text}\n${text}`);
    });
  }
  for (const n of listNotes(courseId)) {
    bm25.add({ kind: "note", docId: n.docId, docTitle: n.docTitle, page: n.page, title: `Note on slide ${n.page}`, text: n.text }, `${n.text}\n${n.text}`);
  }
  for (const g of getGlossary(courseId)) {
    const names = [g.term, ...g.aliases].join(" · ");
    const src = g.sources[0];
    bm25.add({ kind: "term", termId: g.id, title: names, text: plain(g.definition), docId: src?.docId, page: src?.page }, `${names}\n${names}\n${g.definition}`);
  }
  cache.set(courseId, { at: Date.now(), bm25 });
  return bm25;
}

export function invalidateSearch(courseId: string): void {
  cache.delete(courseId);
}

/** Markdown and markers out, for snippets: "**BFS** [[p1]]" → "BFS". */
const plain = (s: string) =>
  s
    .replace(/\[\[[pc]\d+\]\]/g, "")
    .replace(/\$\$?([^$]*)\$\$?/g, "$1")
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*[-+]\s+/gm, "");

const firstLine = (s: string) => s.split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 80) ?? "";

/** About 220 characters around the first place the query's words show up. */
export function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2)
    .sort((a, b) => b.length - a.length);
  let at = -1;
  for (const w of words) {
    // Stems match too: "trees" finds "tree".
    for (const probe of [w, w.slice(0, Math.max(4, w.length - 2))]) {
      const i = lower.indexOf(probe);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
  }
  if (at < 0 || flat.length <= 220) return flat.slice(0, 220) + (flat.length > 220 ? "…" : "");
  const start = Math.max(0, at - 80);
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + 220)}${start + 220 < flat.length ? "…" : ""}`;
}

export function searchCourse(courseId: string, query: string, limit = 40): SearchHit[] {
  const q = query.trim();
  if (!q || !tokenize(q).length) return [];
  const kindBoost: Record<SearchHit["kind"], number> = { term: 1.3, note: 1.2, slide: 1, material: 0.9 };
  const hits: SearchHit[] = index(courseId)
    .search(q, (it) => kindBoost[it.kind])
    .slice(0, limit)
    .map(({ item, score }) => {
      const { text, ...rest } = item;
      return { ...rest, snippet: snippet(text, q), score };
    });
  // Written material comes from the course's existing material index.
  for (const m of retrieve(courseId, q, { k: 8 })) {
    hits.push({
      kind: "material",
      docId: m.doc.id,
      docTitle: m.doc.title,
      page: m.chunk.page,
      title: m.chunk.heading || m.doc.title,
      snippet: snippet(m.chunk.text, q),
      score: m.score * kindBoost.material,
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Slides only, best first (used to match exam questions to the lectures). */
export function searchSlides(courseId: string, query: string, k = 3): { docId: string; docTitle: string; page: number; title: string; score: number }[] {
  const hits = index(courseId)
    .search(query, (it) => (it.kind === "slide" ? 1 : 0))
    .filter((h) => h.item.kind === "slide" && h.score > 0);
  if (!hits.length) return [];
  const top = hits[0].score;
  return hits
    .filter((h) => h.score >= top * 0.5)
    .slice(0, k)
    .map((h) => ({ docId: h.item.docId!, docTitle: h.item.docTitle!, page: h.item.page!, title: h.item.title, score: h.score }));
}
