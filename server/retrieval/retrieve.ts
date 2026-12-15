import { BM25 } from "./bm25.ts";
import { listDocs, getChunks } from "../store/courses.ts";
import type { Chunk, DocRecord } from "../../shared/types.ts";

interface CourseIndex {
  bm25: BM25<Chunk>;
  docs: Map<string, DocRecord>;
}

const indexes = new Map<string, CourseIndex>();

export function invalidateIndex(courseId: string): void {
  indexes.delete(courseId);
}

/** Written material that explanations can draw on: everything that isn't a slide deck. */
export function materialDocs(courseId: string): DocRecord[] {
  return listDocs(courseId).filter((d) => d.status === "ready" && d.role !== "slides" && d.hasText);
}

function getIndex(courseId: string): CourseIndex {
  let idx = indexes.get(courseId);
  if (idx) return idx;
  const bm25 = new BM25<Chunk>();
  const docs = new Map<string, DocRecord>();
  for (const d of materialDocs(courseId)) {
    docs.set(d.id, d);
    for (const c of getChunks(courseId, d.id)) bm25.add(c, `${c.heading ?? ""}\n${c.text}`);
  }
  idx = { bm25, docs };
  indexes.set(courseId, idx);
  return idx;
}

export interface RetrieveOptions {
  sectionId?: string | null;
  ranges?: { docId: string; fromPage: number; toPage: number }[];
  k?: number;
}

export function retrieve(courseId: string, query: string, opts: RetrieveOptions = {}): { chunk: Chunk; doc: DocRecord; score: number }[] {
  const idx = getIndex(courseId);
  if (!idx.bm25.size) return [];
  const k = opts.k ?? 5;
  const hits = idx.bm25.search(query, (c) => {
    let boost = 1;
    const d = idx.docs.get(c.docId);
    if (d && opts.sectionId && d.sectionId === opts.sectionId) boost *= 1.4;
    if (opts.ranges?.some((r) => r.docId === c.docId && c.pageEnd >= r.fromPage && c.page <= r.toPage)) boost *= 1.7;
    return boost;
  });
  if (!hits.length) return [];
  const top = hits[0].score;
  const picked: { chunk: Chunk; doc: DocRecord; score: number }[] = [];
  for (const h of hits) {
    if (picked.length >= k) break;
    if (h.score < top * 0.35) break; // drop weak matches rather than pad the prompt
    // Diversity: at most two chunks from (almost) the same place.
    const near = picked.filter((p) => p.chunk.docId === h.item.docId && Math.abs(p.chunk.page - h.item.page) <= 1).length;
    if (near >= 2) continue;
    picked.push({ chunk: h.item, doc: idx.docs.get(h.item.docId)!, score: h.score });
  }
  return picked;
}

/** A compact table of contents for each material doc, used by the lecture-overview prompt. */
export function materialToc(
  courseId: string,
  getOutline: (docId: string) => { title: string; page: number; depth: number }[],
  sectionId: string | null,
): string {
  const parts: string[] = [];
  for (const d of materialDocs(courseId)) {
    const outline = getOutline(d.id).filter((o) => o.depth <= 1);
    let toc: string;
    if (outline.length) {
      toc = outline
        .slice(0, 120)
        .map((o) => `${"  ".repeat(o.depth)}- p.${o.page}: ${o.title}`)
        .join("\n");
    } else {
      // No bookmarks: sample the opening words of every few pages.
      const chunks = getChunks(courseId, d.id);
      const step = Math.max(1, Math.ceil(chunks.length / 40));
      toc = chunks
        .filter((_, i) => i % step === 0)
        .map((c) => `- p.${c.page}: ${c.text.slice(0, 90).replace(/\s+/g, " ")}…`)
        .join("\n");
    }
    parts.push(`<material id="${d.id}" title="${d.title}" pages="${d.pageCount}" scope="${!d.sectionId ? "whole course" : d.sectionId === sectionId ? "this lecture's section" : "another section"}">\n${toc}\n</material>`);
  }
  return parts.join("\n\n");
}
