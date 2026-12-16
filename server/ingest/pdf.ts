import fs from "node:fs";
import path from "node:path";
import { getDocument, Util, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFJS_DIR } from "../config.ts";
import type { PageInfo, TextBlock } from "../../shared/types.ts";

// pdf.js insists these end in "/" (path.sep is "\" on Windows); Node's fs accepts "/" everywhere.
const dirUrl = (p: string) => p.split(path.sep).join("/") + "/";

// ---------- document cache ----------

const cache = new Map<string, { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> }>();
const MAX_OPEN = 6;

export function openPdf(file: string): Promise<PDFDocumentProxy> {
  const hit = cache.get(file);
  if (hit) {
    cache.delete(file);
    cache.set(file, hit); // LRU bump
    return hit.promise;
  }
  const task = getDocument({
    data: new Uint8Array(fs.readFileSync(file)),
    standardFontDataUrl: dirUrl(path.join(PDFJS_DIR, "standard_fonts")),
    cMapUrl: dirUrl(path.join(PDFJS_DIR, "cmaps")),
    cMapPacked: true,
    wasmUrl: dirUrl(path.join(PDFJS_DIR, "wasm")),
    iccUrl: dirUrl(path.join(PDFJS_DIR, "iccs")),
    verbosity: 0,
  });
  const p = task.promise;
  p.catch(() => cache.delete(file));
  cache.set(file, { promise: p, destroy: () => task.destroy() });
  while (cache.size > MAX_OPEN) {
    const [oldest, entry] = cache.entries().next().value!;
    cache.delete(oldest);
    entry.destroy().catch(() => {});
  }
  return p;
}

export function closePdf(file: string): void {
  const entry = cache.get(file);
  cache.delete(file);
  entry?.destroy().catch(() => {});
}

// ---------- text with positions ----------

interface Run {
  str: string;
  x: number;
  top: number;
  right: number;
  bottom: number;
  size: number;
  rtl: boolean;
}

interface Line {
  runs: Run[];
  x: number;
  top: number;
  right: number;
  bottom: number;
  size: number;
}

const HEBREW_ARABIC = /[֐-ۿ]/;

function lineText(line: Line): string {
  // Direction by letters, not runs: digits and punctuation are neutral.
  const all = line.runs.map((r) => r.str).join("");
  const rtlChars = (all.match(/[֐-ۿ]/g) ?? []).length;
  const ltrChars = (all.match(/[A-Za-zÀ-ɏЀ-ӿ]/g) ?? []).length;
  const rtl = rtlChars > ltrChars;
  // RTL runs start at their right edge, LTR runs at their left edge.
  const runs = [...line.runs].sort((a, b) => (rtl ? b.right - a.right : a.x - b.x));
  let out = "";
  let prev: Run | null = null;
  for (const r of runs) {
    if (prev) {
      const gap = rtl ? prev.x - r.right : r.x - prev.right;
      const afterBullet = /^[•◦▪■●○‣–-]$/.test(prev.str.trim());
      if ((gap > r.size * 0.15 || afterBullet) && !out.endsWith(" ") && !r.str.startsWith(" ")) out += " ";
    }
    out += r.str;
    prev = r;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Group pdf.js text runs into lines, then lines into blocks (paragraphs / bullets / titles). */
export async function extractPage(doc: PDFDocumentProxy, index: number): Promise<PageInfo> {
  const page = await doc.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs: Run[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const t = Util.transform(vp.transform, item.transform);
    const size = Math.hypot(t[2], t[3]) || item.height || 10;
    const x = t[4];
    const baseline = t[5];
    const width = Math.abs(item.width) * vp.scale;
    runs.push({
      str: item.str,
      x,
      top: baseline - size * 0.85,
      right: x + width,
      bottom: baseline + size * 0.2,
      size,
      rtl: item.dir === "rtl" || HEBREW_ARABIC.test(item.str),
    });
  }

  // Lines: runs that share a baseline and sit close horizontally.
  runs.sort((a, b) => a.top - b.top || a.x - b.x);
  const lines: Line[] = [];
  for (const r of runs) {
    const line = lines.find((l) => {
      const sameRow = Math.abs(l.bottom - r.bottom) < Math.max(l.size, r.size) * 0.45;
      const near = r.x < l.right + r.size * 2.5 && r.right > l.x - r.size * 2.5;
      return sameRow && near;
    });
    if (line) {
      line.runs.push(r);
      line.x = Math.min(line.x, r.x);
      line.right = Math.max(line.right, r.right);
      line.top = Math.min(line.top, r.top);
      line.bottom = Math.max(line.bottom, r.bottom);
      line.size = Math.max(line.size, r.size);
    } else {
      lines.push({ runs: [r], x: r.x, top: r.top, right: r.right, bottom: r.bottom, size: r.size });
    }
  }
  lines.sort((a, b) => a.top - b.top || a.x - b.x);

  // Blocks: consecutive lines of similar size, vertically close, horizontally overlapping.
  type B = { lines: Line[]; x: number; top: number; right: number; bottom: number; size: number };
  const blocks: B[] = [];
  for (const l of lines) {
    const b = [...blocks].reverse().find((b) => {
      const gap = l.top - b.bottom;
      const similar = Math.max(l.size, b.size) / Math.min(l.size, b.size) < 1.35;
      const overlap = Math.min(b.right, l.right) - Math.max(b.x, l.x) > -l.size;
      return gap < l.size * 0.8 && gap > -l.size && similar && overlap;
    });
    if (b) {
      b.lines.push(l);
      b.x = Math.min(b.x, l.x);
      b.right = Math.max(b.right, l.right);
      b.bottom = Math.max(b.bottom, l.bottom);
      b.top = Math.min(b.top, l.top);
    } else {
      blocks.push({ lines: [l], x: l.x, top: l.top, right: l.right, bottom: l.bottom, size: l.size });
    }
  }
  blocks.sort((a, b) => a.top - b.top || a.x - b.x);

  const W = vp.width;
  const H = vp.height;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const out: TextBlock[] = blocks
    .map((b, i) => ({
      id: `b${i + 1}`,
      x: clamp(b.x / W),
      y: clamp(b.top / H),
      w: clamp((b.right - b.x) / W),
      h: clamp((b.bottom - b.top) / H),
      text: b.lines.map(lineText).join("\n"),
    }))
    .filter((b) => b.text.trim().length > 0);

  page.cleanup();
  return {
    index,
    width: W,
    height: H,
    text: out.map((b) => b.text).join("\n\n"),
    blocks: out,
  };
}

export async function extractOutline(doc: PDFDocumentProxy): Promise<{ title: string; page: number; depth: number }[]> {
  const outline = await doc.getOutline().catch(() => null);
  if (!outline) return [];
  const result: { title: string; page: number; depth: number }[] = [];
  const walk = async (items: typeof outline, depth: number) => {
    for (const item of items) {
      try {
        let dest = item.dest;
        if (typeof dest === "string") dest = await doc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          const ref = dest[0];
          const idx = typeof ref === "number" ? ref : await doc.getPageIndex(ref as never);
          result.push({ title: item.title.trim(), page: idx + 1, depth });
        }
      } catch {
        /* unresolvable destination */
      }
      if (item.items?.length && depth < 3) await walk(item.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return result.sort((a, b) => a.page - b.page);
}

// ---------- rendering ----------

/** Render a page to JPEG at exactly `width` px wide (height follows the aspect ratio). */
export async function renderPage(doc: PDFDocumentProxy, index: number, width: number, quality = 85): Promise<{ data: Buffer; width: number; height: number }> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = width / base.width;
  const vp = page.getViewport({ scale });
  const w = Math.round(vp.width);
  const h = Math.round(vp.height);
  const factory = (doc as unknown as { canvasFactory: { create(w: number, h: number): { canvas: any; context: any } } }).canvasFactory;
  const { canvas, context } = factory.create(w, h);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, w, h);
  await page.render({ canvasContext: context, canvas, viewport: vp }).promise;
  const data: Buffer = await canvas.encode("jpeg", quality);
  page.cleanup();
  return { data, width: w, height: h };
}

/**
 * The size Claude resizes an image to (ported from the vision-coordinates guide).
 * Sending images at exactly this size means returned pixel coordinates need no rescaling.
 */
export function claudeImageSize(width: number, height: number, maxEdge: number, maxTokens: number): [number, number] {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge && Math.ceil(h / 28) * 28 <= maxEdge && Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return [width, height];
  if (height > width) {
    const [h, w] = claudeImageSize(height, width, maxEdge, maxTokens);
    return [w, h];
  }
  const aspect = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(roundHalfEven(lo / aspect), 1)];
}

function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const diff = v - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
