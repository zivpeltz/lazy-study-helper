// The course's written material on the server: loads it from disk and keeps its index until the
// course's files change. The matching itself is in shared/study/retrieve.ts.
import { buildMaterialIndex, isMaterial, pickChunks, type MaterialHit, type MaterialIndex, type RetrieveOptions } from "../../shared/study/retrieve.ts";
import { listDocs, getChunks } from "../store/courses.ts";
import type { DocRecord } from "../../shared/types.ts";

const indexes = new Map<string, MaterialIndex>();

export function invalidateIndex(courseId: string): void {
  indexes.delete(courseId);
}

/** Written material that explanations can draw on: everything that isn't a slide deck. */
export function materialDocs(courseId: string): DocRecord[] {
  return listDocs(courseId).filter(isMaterial);
}

export function materialIndex(courseId: string): MaterialIndex {
  let idx = indexes.get(courseId);
  if (!idx) indexes.set(courseId, (idx = buildMaterialIndex(materialDocs(courseId).map((doc) => ({ doc, chunks: getChunks(courseId, doc.id) })))));
  return idx;
}

export const retrieve = (courseId: string, query: string, opts?: RetrieveOptions): MaterialHit[] => pickChunks(materialIndex(courseId), query, opts);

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
