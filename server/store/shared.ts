// Explanations shared without the slides: each slide is known by a fingerprint of its text,
// so explanations someone else made attach to your own copy of the same deck. Nobody has to
// pass the lecturer's files around, and a deck that changed a little still matches slide by slide.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { strFromU8 } from "fflate";
import { paths, safeId } from "../config.ts";
import { readJson, writeJson, exists } from "./fsutil.ts";
import { getDoc, getPages, listDocs, newId } from "./courses.ts";
import { addTerms, noteTermUses } from "./glossary.ts";
import type { DeckOverview, DocRecord, SharedMatch, SlideExplanation } from "../../shared/types.ts";

// ---------- fingerprints ----------

/** A slide's fingerprint: its text with case, spacing, punctuation and niqqud ignored.
 *  Slides with almost no text (a picture, a title) get none: too easy to confuse. */
export function pageFingerprint(text: string): string | null {
  const t = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
  if (t.length < 25) return null;
  return crypto.createHash("sha1").update(t).digest("hex").slice(0, 20);
}

export interface SharedDeck {
  docId: string;
  title: string;
  role: DocRecord["role"];
  pageCount: number;
  fingerprints: (string | null)[];
}

export function deckRecord(courseId: string, doc: DocRecord): SharedDeck {
  return { docId: doc.id, title: doc.title, role: doc.role, pageCount: doc.pageCount, fingerprints: getPages(courseId, doc.id).map((p) => pageFingerprint(p.text)) };
}

// ---------- packages received from others ----------

interface PackageInfo {
  id: string;
  courseName: string;
  exportedAt?: string;
  addedAt: string;
  decks: SharedDeck[];
}

const sharedDir = (courseId: string) => path.join(paths.course(courseId), "shared");
const pkgDir = (courseId: string, pkgId: string) => path.join(sharedDir(courseId), safeId(pkgId));

function listPackages(courseId: string): PackageInfo[] {
  const dir = sharedDir(courseId);
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => readJson<PackageInfo | null>(path.join(dir, d.name, "package.json"), null))
    .filter((p): p is PackageInfo => Boolean(p));
}

const AI_FILE = /^(overview|search-terms|slide-\d+)\.json$/;
const safeName = (p: string) => /^[A-Za-z0-9_.-]+$/.test(p) && p !== "." && p !== "..";

/** Keep the explanations of an exported course (full or explanations-only) inside this course,
 *  then copy them onto every deck here that matches. Returns what matched now. */
export function addSharedPackage(courseId: string, entries: Record<string, Uint8Array>, meta: { courseName: string; exportedAt?: string }): SharedMatch[] {
  const json = <T>(name: string): T | null => {
    const b = entries[name];
    if (!b) return null;
    try {
      return JSON.parse(strFromU8(b)) as T;
    } catch {
      return null;
    }
  };
  // Explanations-only files list their decks with fingerprints; full ones carry the slide text.
  let decks = json<SharedDeck[]>("course/decks.json") ?? [];
  if (!decks.length) {
    for (const name of Object.keys(entries)) {
      const m = /^course\/docs\/([^/]+)\/doc\.json$/.exec(name);
      if (!m) continue;
      const doc = json<DocRecord>(name);
      const pages = json<{ text: string }[]>(`course/docs/${m[1]}/pages.json`) ?? [];
      if (doc) decks.push({ docId: doc.id, title: doc.title, role: doc.role, pageCount: doc.pageCount, fingerprints: pages.map((p) => pageFingerprint(p.text ?? "")) });
    }
  }
  decks = decks.filter((d) => d && typeof d.docId === "string" && safeName(d.docId) && Array.isArray(d.fingerprints));

  const pkg: PackageInfo = { id: newId(), courseName: meta.courseName, exportedAt: meta.exportedAt, addedAt: new Date().toISOString(), decks };
  const dir = pkgDir(courseId, pkg.id);
  let files = 0;
  for (const [name, bytes] of Object.entries(entries)) {
    const m = /^course\/ai\/([^/]+)\/([^/]+)$/.exec(name);
    if (!m || !safeName(m[1]) || !AI_FILE.test(m[2])) continue;
    const dest = path.join(dir, "ai", m[1], m[2]);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    files++;
  }
  if (!files) throw Object.assign(new Error("That file has no explanations to add."), { status: 400 });
  writeJson(path.join(dir, "package.json"), pkg);

  const out: SharedMatch[] = [];
  for (const d of listDocs(courseId)) {
    if (d.role !== "slides" || d.status !== "ready") continue;
    const r = applyShared(courseId, d.id, [pkg]);
    if (r) out.push(r);
  }
  return out;
}

// ---------- matching a deck ----------

interface Mapping {
  pkg: PackageInfo;
  src: SharedDeck;
  /** target page → source page */
  pages: Map<number, number>;
  /** All matched pages sit at the same position in both decks. */
  aligned: boolean;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

/** The shared deck that best matches these fingerprints, and which slide is which. */
function matchDeck(target: (string | null)[], candidates: { pkg: PackageInfo; deck: SharedDeck }[]): Mapping | null {
  const keyed = target.filter(Boolean).length;
  if (!keyed) return null;
  let best: { pkg: PackageInfo; deck: SharedDeck; hits: number } | null = null;
  const targetSet = new Set(target.filter((k): k is string => Boolean(k)));
  for (const c of candidates) {
    const hits = new Set(c.deck.fingerprints.filter((k): k is string => Boolean(k) && targetSet.has(k!))).size;
    if (!best || hits > best.hits) best = { ...c, hits };
  }
  // At least a third of the slides with text, and never fewer than 3 (or all of a tiny deck).
  if (!best || best.hits < Math.min(3, keyed) || best.hits < keyed / 3) return null;

  const positions = new Map<string, number[]>();
  best.deck.fingerprints.forEach((k, i) => k && positions.set(k, [...(positions.get(k) ?? []), i + 1]));
  // Slides that appear once on each side set the offset; repeated ones (an agenda shown
  // twice) then take the copy closest to it.
  const unique: number[] = [];
  target.forEach((k, i) => {
    const at = k ? positions.get(k) : undefined;
    if (at?.length === 1 && target.filter((x) => x === k).length === 1) unique.push(at[0] - (i + 1));
  });
  const offset = median(unique);
  const pages = new Map<number, number>();
  target.forEach((k, i) => {
    const at = k ? positions.get(k) : undefined;
    if (!at?.length) return;
    const want = i + 1 + offset;
    pages.set(i + 1, at.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)));
  });
  const aligned = [...pages.entries()].every(([t, s]) => t === s);
  return { pkg: best.pkg, src: best.deck, pages, aligned };
}

/** Where a shared package's material doc sits in this course (for citations), if anywhere. */
function materialMap(courseId: string, pkg: PackageInfo): Map<string, { docId: string; pages: Map<number, number> }> {
  const out = new Map<string, { docId: string; pages: Map<number, number> }>();
  const mine = listDocs(courseId).filter((d) => d.role !== "slides" && d.status === "ready");
  for (const src of pkg.decks.filter((d) => d.role !== "slides")) {
    let best: { docId: string; m: Mapping } | null = null;
    for (const d of mine) {
      const m = matchDeck(deckRecord(courseId, d).fingerprints, [{ pkg, deck: src }]);
      if (m && (!best || m.pages.size > best.m.pages.size)) best = { docId: d.id, m };
    }
    // Invert: their page → my page.
    if (best) out.set(src.docId, { docId: best.docId, pages: new Map([...best.m.pages.entries()].map(([t, s]) => [s, t])) });
  }
  return out;
}

/** Copy matching shared explanations onto a deck of yours. Never replaces one you already have. */
export function applyShared(courseId: string, docId: string, only?: PackageInfo[]): SharedMatch | null {
  const doc = getDoc(courseId, docId);
  if (doc.role !== "slides") return null;
  const pkgs = only ?? listPackages(courseId);
  const candidates = pkgs.flatMap((pkg) => pkg.decks.filter((d) => d.role === "slides").map((deck) => ({ pkg, deck })));
  if (!candidates.length) return null;
  const mine = deckRecord(courseId, doc);
  const m = matchDeck(mine.fingerprints, candidates);
  if (!m) return null;

  const srcDir = path.join(pkgDir(courseId, m.pkg.id), "ai", safeId(m.src.docId));
  const destDir = paths.ai(courseId, docId);
  const materials = materialMap(courseId, m.pkg);
  const inverse = new Map([...m.pages.entries()].map(([t, s]) => [s, t]));
  let copied = 0;

  for (const [page, srcPage] of m.pages) {
    const dest = path.join(destDir, `slide-${page}.json`);
    if (exists(dest)) continue;
    const e = readJson<SlideExplanation | null>(path.join(srcDir, `slide-${srcPage}.json`), null);
    if (!e) continue;
    let explanation = e.explanation;
    // Citations point into the sharer's material: keep those you have too, drop the rest.
    const citations = e.citations.flatMap((c) => {
      const mm = materials.get(c.docId);
      if (!mm) {
        explanation = explanation.replace(new RegExp(`\\[\\[c${c.n}\\]\\]`, "g"), "");
        return [];
      }
      const p = mm.pages.get(c.page) ?? c.page;
      const pe = mm.pages.get(c.pageEnd) ?? p + (c.pageEnd - c.page);
      return [{ ...c, docId: mm.docId, page: p, pageEnd: pe }];
    });
    // A sequence keeps its slide numbers only if both ends map onto this deck.
    let sequence = e.sequence;
    if (sequence) {
      const first = inverse.get(sequence.first);
      const last = inverse.get(sequence.last);
      sequence = first && last && last - first === sequence.last - sequence.first ? { ...sequence, first, last } : undefined;
    }
    const out: SlideExplanation = {
      ...e,
      docId,
      page,
      explanation,
      citations,
      sequence,
      usedMaterial: citations.length > 0,
      usage: { ...e.usage, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 },
      sharedFrom: e.sharedFrom ?? { courseName: m.pkg.courseName, ...(m.pkg.exportedAt ? { exportedAt: m.pkg.exportedAt } : {}) },
    };
    if (!sequence) delete out.sequence;
    writeJson(dest, out);
    copied++;
    try {
      addTerms(courseId, docId, page, out.keyTerms);
      noteTermUses(courseId, docId, page, getPages(courseId, docId)[page - 1]?.text ?? "");
    } catch {
      /* the dictionary is a bonus */
    }
  }

  // The lecture overview refers to slide numbers: copy it only when the decks line up.
  const ovDest = path.join(destDir, "overview.json");
  const ov = readJson<DeckOverview | null>(path.join(srcDir, "overview.json"), null);
  if (ov && m.aligned && m.src.pageCount === doc.pageCount && !exists(ovDest)) {
    writeJson(ovDest, {
      ...ov,
      docId,
      relevantMaterial: ov.relevantMaterial.flatMap((r) => {
        const mm = materials.get(r.docId);
        return mm ? [{ ...r, docId: mm.docId }] : [];
      }),
      usage: { ...ov.usage, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 },
    });
    const terms = path.join(srcDir, "search-terms.json");
    if (exists(terms)) fs.copyFileSync(terms, path.join(destDir, "search-terms.json"));
  }
  return { docId, docTitle: doc.title, matchedPages: m.pages.size, copied };
}
