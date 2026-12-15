import type { Chunk, PageInfo } from "../../shared/types.ts";

const TARGET_WORDS = 230;
const MAX_WORDS = 380;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

function headingFor(outline: { title: string; page: number; depth: number }[], page: number): string | undefined {
  let best: { title: string; page: number; depth: number } | undefined;
  for (const o of outline) {
    if (o.page <= page) best = o;
    else break;
  }
  if (!best) return undefined;
  // Prefer "Chapter › Section" when there is a parent at a shallower depth.
  const parent = [...outline].reverse().find((o) => o.page <= best!.page && o.depth < best!.depth);
  return parent ? `${parent.title} › ${best.title}` : best.title;
}

function splitLong(paragraph: string): string[] {
  if (words(paragraph) <= MAX_WORDS) return [paragraph];
  const sentences = paragraph.split(/(?<=[.!?。])\s+/);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && words(cur) + words(s) > TARGET_WORDS) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Page-aware chunks for retrieval. A chunk never spans more than two pages. */
export function chunkPages(docId: string, pages: { page: number; text: string }[], outline: { title: string; page: number; depth: number }[]): Chunk[] {
  const chunks: Chunk[] = [];
  let buf: string[] = [];
  let start = 0;
  let end = 0;
  const flush = () => {
    const text = buf.join("\n\n").trim();
    if (text && words(text) >= 8) {
      chunks.push({ id: `${docId}:${chunks.length}`, docId, page: start, pageEnd: end, heading: headingFor(outline, start), text });
    }
    buf = [];
  };
  for (const p of pages) {
    const paragraphs = p.text
      .split(/\n{2,}/)
      .map((s) => s.replace(/\s*\n\s*/g, " ").trim())
      .filter(Boolean)
      .flatMap(splitLong);
    for (const para of paragraphs) {
      // Never let a chunk span more than two pages, so citations stay precise.
      if (buf.length && p.page > start + 1) flush();
      if (!buf.length) start = p.page;
      buf.push(para);
      end = p.page;
      if (words(buf.join(" ")) >= TARGET_WORDS) flush();
    }
  }
  flush();
  return chunks;
}

export function chunkPdfPages(docId: string, pages: PageInfo[], outline: { title: string; page: number; depth: number }[]): Chunk[] {
  return chunkPages(
    docId,
    pages.map((p) => ({ page: p.index + 1, text: p.text })),
    outline,
  );
}

/** Plain text / markdown: make ~450-word pseudo-pages and use markdown headings as the outline. */
export function chunkPlainText(docId: string, text: string): { chunks: Chunk[]; pages: { page: number; text: string }[] } {
  const paras = text.replace(/\r/g, "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const pages: { page: number; text: string }[] = [];
  const outline: { title: string; page: number; depth: number }[] = [];
  let cur: string[] = [];
  const pushPage = () => {
    if (cur.length) pages.push({ page: pages.length + 1, text: cur.join("\n\n") });
    cur = [];
  };
  for (const p of paras) {
    const h = /^(#{1,3})\s+(.+)$/m.exec(p);
    if (h && p.startsWith("#")) outline.push({ title: h[2].trim(), page: pages.length + 1, depth: h[1].length - 1 });
    cur.push(p);
    if (words(cur.join(" ")) > 450) pushPage();
  }
  pushPage();
  return { chunks: chunkPages(docId, pages, outline), pages };
}
