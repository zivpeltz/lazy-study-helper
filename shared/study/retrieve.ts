// Finding the passages of the written material that go with a slide or a search. Pure logic:
// the caller loads the documents and their chunks.
import { BM25 } from "./bm25.ts";
import type { Chunk, DocRecord } from "../types.ts";

export interface MaterialIndex {
  bm25: BM25<Chunk>;
  docs: Map<string, DocRecord>;
}

/** Written material that explanations can draw on: everything that isn't a slide deck. */
export const isMaterial = (d: DocRecord) => d.status === "ready" && d.role !== "slides" && d.hasText;

export function buildMaterialIndex(material: { doc: DocRecord; chunks: Chunk[] }[]): MaterialIndex {
  const bm25 = new BM25<Chunk>();
  const docs = new Map<string, DocRecord>();
  for (const { doc, chunks } of material) {
    docs.set(doc.id, doc);
    for (const c of chunks) bm25.add(c, `${c.heading ?? ""}\n${c.text}`);
  }
  return { bm25, docs };
}

export interface RetrieveOptions {
  sectionId?: string | null;
  ranges?: { docId: string; fromPage: number; toPage: number }[];
  k?: number;
}

export interface MaterialHit {
  chunk: Chunk;
  doc: DocRecord;
  score: number;
}

export function pickChunks(idx: MaterialIndex, query: string, opts: RetrieveOptions = {}): MaterialHit[] {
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
  const picked: MaterialHit[] = [];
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
