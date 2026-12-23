// The course dictionary: every key term the explanations define, merged across slides and
// decks, so an explanation can link a term to its meaning wherever it shows up.
import fs from "node:fs";
import path from "node:path";
import { paths } from "../config.ts";
import { readJson, writeJson, exists } from "./fsutil.ts";
import { listDocs, newId } from "./courses.ts";
import type { GlossaryEntry, SlideExplanation } from "../../shared/types.ts";

interface GlossaryFile {
  version: 1;
  entries: GlossaryEntry[];
}

const file = (courseId: string) => path.join(paths.course(courseId), "glossary.json");
const MAX_SOURCES = 12;

/** Comparable form of a term: case, niqqud, punctuation and spacing don't matter. */
export function termKey(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "") // Hebrew niqqud and cantillation
    .replace(/[\s\-_\u2010-\u2015\u00AD·.,:;'"`׳״()[\]{}]+/g, " ")
    .trim();
}

/** "ניתוח קדימה (Forward)" → name "ניתוח קדימה", alias "Forward". Also "A / B". */
export function splitTerm(raw: string): string[] {
  const names: string[] = [];
  let main = raw.trim();
  // Peel trailing "(other name)" groups, each found by scanning back to its balanced opener:
  // "גרדיאנט (Gradient) ($\nabla L(w)$)" → "גרדיאנט", "Gradient", "$\nabla L(w)$".
  // A space is required before "(" because "FV(expr)" is notation, not two names.
  while (/[)）]$/.test(main)) {
    let depth = 0;
    let open = -1;
    for (let i = main.length - 1; i >= 0; i--) {
      const ch = main[i];
      if (ch === ")" || ch === "）") depth++;
      else if (ch === "(" || ch === "（") depth--;
      if (depth === 0) {
        open = i;
        break;
      }
    }
    const before = open > 0 ? main.slice(0, open) : "";
    if (!/\S\s+$/.test(before)) break;
    const inner = main.slice(open + 1, -1).trim();
    main = before.trim();
    // Math may contain commas; only split plain-text alternatives.
    names.unshift(...(inner.includes("$") ? [inner] : inner.split(/[,;/]/).map((n) => n.trim())));
  }
  const parts = main.split(/\s+\/\s+/).map((n) => n.trim());
  return [...parts, ...names].filter((n) => n.length >= 2 && n.length <= 80);
}

function load(courseId: string): GlossaryFile | null {
  if (!exists(file(courseId))) return null;
  return readJson<GlossaryFile>(file(courseId), { version: 1, entries: [] });
}

function merge(entries: GlossaryEntry[], terms: { term: string; definition: string }[], source: { docId: string; page: number } | null): void {
  const byKey = new Map<string, GlossaryEntry>();
  for (const e of entries) for (const n of [e.term, ...e.aliases]) byKey.set(termKey(n), e);

  for (const t of terms) {
    const names = splitTerm(t.term);
    if (!names.length || !t.definition.trim()) continue;
    const hits = [...new Set(names.map((n) => byKey.get(termKey(n))).filter((e): e is GlossaryEntry => Boolean(e)))];
    const existing = hits[0];
    const now = new Date().toISOString();
    // The new names tie two entries together (e.g. an English name that became an alias
    // of a Hebrew term after getting its own entry): fold the later ones into the first.
    for (const other of hits.slice(1)) {
      for (const n of [other.term, ...other.aliases]) {
        if (termKey(n) !== termKey(existing.term) && !existing.aliases.some((a) => termKey(a) === termKey(n))) existing.aliases.push(n);
        byKey.set(termKey(n), existing);
      }
      for (const src of other.sources) {
        if (existing.sources.length < MAX_SOURCES && !existing.sources.some((x) => x.docId === src.docId && x.page === src.page)) existing.sources.push(src);
      }
      entries.splice(entries.indexOf(other), 1);
    }
    if (existing) {
      for (const n of names) {
        const k = termKey(n);
        if (k !== termKey(existing.term) && !existing.aliases.some((a) => termKey(a) === k)) existing.aliases.push(n);
        byKey.set(k, existing);
      }
      if (source && !existing.sources.some((s) => s.docId === source.docId && s.page === source.page) && existing.sources.length < MAX_SOURCES) {
        existing.sources.push(source);
      }
      existing.updatedAt = now;
    } else {
      const entry: GlossaryEntry = { id: newId(), term: names[0], aliases: names.slice(1).filter((n, i, all) => termKey(n) !== termKey(names[0]) && all.findIndex((m) => termKey(m) === termKey(n)) === i), definition: t.definition.trim(), sources: source ? [source] : [], updatedAt: now };
      entries.push(entry);
      for (const n of names) byKey.set(termKey(n), entry);
    }
  }
}

/** Build the dictionary from every saved explanation (first use, or after a reset). */
function rebuild(courseId: string): GlossaryFile {
  const g: GlossaryFile = { version: 1, entries: [] };
  for (const doc of listDocs(courseId)) {
    const dir = paths.ai(courseId, doc.id);
    if (!exists(dir)) continue;
    const pages = fs
      .readdirSync(dir)
      .map((f) => f.match(/^slide-(\d+)\.json$/))
      .filter((m): m is RegExpMatchArray => Boolean(m))
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
    for (const page of pages) {
      const e = readJson<SlideExplanation | null>(path.join(dir, `slide-${page}.json`), null);
      if (e?.keyTerms?.length) merge(g.entries, e.keyTerms, { docId: doc.id, page });
    }
  }
  writeJson(file(courseId), g);
  return g;
}

export function getGlossary(courseId: string): GlossaryEntry[] {
  const entries = (load(courseId) ?? rebuild(courseId)).entries;
  // Older files may list the term itself among its aliases.
  for (const e of entries) e.aliases = e.aliases.filter((a) => termKey(a) !== termKey(e.term));
  return entries;
}

/** Add the key terms of a freshly written explanation. */
export function addTerms(courseId: string, docId: string, page: number, terms: { term: string; definition: string }[]): void {
  if (!terms.length) return;
  const g = load(courseId) ?? rebuild(courseId);
  merge(g.entries, terms, { docId, page });
  writeJson(file(courseId), g);
}

/** Give an entry a new name and definition, e.g. its translation. Its old names stay as aliases,
 *  so text in the old language still links to it; an entry already using one of the new names
 *  is folded into it. */
function rename(entries: GlossaryEntry[], e: GlossaryEntry, to: { term: string; definition: string }): void {
  const names = splitTerm(to.term);
  if (!names.length || !to.definition.trim()) return;
  const old = [e.term, ...e.aliases];
  e.term = names[0];
  e.aliases = [];
  e.definition = to.definition.trim();
  e.updatedAt = new Date().toISOString();
  const seen = new Set([termKey(e.term)]);
  for (const n of [...names.slice(1), ...old]) {
    if (seen.has(termKey(n))) continue;
    seen.add(termKey(n));
    e.aliases.push(n);
  }
  // Fold in other entries that share a name with it now.
  for (const other of entries.filter((x) => x !== e && [x.term, ...x.aliases].some((n) => seen.has(termKey(n))))) {
    for (const n of [other.term, ...other.aliases]) {
      if (!seen.has(termKey(n))) {
        seen.add(termKey(n));
        e.aliases.push(n);
      }
    }
    for (const src of other.sources) {
      if (e.sources.length < MAX_SOURCES && !e.sources.some((x) => x.docId === src.docId && x.page === src.page)) e.sources.push(src);
    }
    entries.splice(entries.indexOf(other), 1);
  }
}

/** After a slide's explanation is translated: rename the dictionary entries of its key terms
 *  (`from`, the old name) to their translations, and add any that aren't in the dictionary. */
export function translateTerms(courseId: string, docId: string, page: number, changes: { from: string; to: { term: string; definition: string } }[]): void {
  if (!changes.length) return;
  const g = load(courseId) ?? rebuild(courseId);
  const added: { term: string; definition: string }[] = [];
  for (const c of changes) {
    const keys = new Set([c.from, ...splitTerm(c.from)].map(termKey));
    const e = g.entries.find((x) => [x.term, ...x.aliases].some((n) => keys.has(termKey(n))));
    if (e) rename(g.entries, e, c.to);
    else added.push(c.to);
  }
  merge(g.entries, added, { docId, page });
  writeJson(file(courseId), g);
}

/** Replace entries by id (a translation of the dictionary itself). Returns how many changed. */
export function replaceTerms(courseId: string, changes: { id: string; term: string; definition: string }[]): number {
  const g = load(courseId);
  if (!g) return 0;
  let n = 0;
  for (const c of changes) {
    const e = g.entries.find((x) => x.id === c.id);
    if (!e) continue;
    rename(g.entries, e, c);
    n++;
  }
  writeJson(file(courseId), g);
  return n;
}

export function deleteTerm(courseId: string, id: string): void {
  const g = load(courseId);
  if (!g) return;
  g.entries = g.entries.filter((e) => e.id !== id);
  writeJson(file(courseId), g);
}

/** A document was deleted: drop the slides it gave as sources, and the terms that came only
 *  from it. A term whose sources were all in it but filled the list (MAX_SOURCES) is kept,
 *  since it may also be used in slides past the list. */
export function forgetDoc(courseId: string, docId: string): void {
  const g = load(courseId);
  if (!g) return;
  const before = g.entries.length;
  let changed = false;
  g.entries = g.entries.filter((e) => {
    const kept = e.sources.filter((s) => s.docId !== docId);
    if (kept.length === e.sources.length) return true;
    changed = true;
    if (!kept.length && e.sources.length < MAX_SOURCES) return false;
    e.sources = kept;
    return true;
  });
  if (changed || g.entries.length !== before) writeJson(file(courseId), g);
}

export function updateTerm(courseId: string, id: string, patch: { definition?: string; term?: string }): GlossaryEntry | null {
  const g = load(courseId);
  const e = g?.entries.find((x) => x.id === id);
  if (!g || !e) return null;
  if (patch.definition?.trim()) e.definition = patch.definition.trim();
  if (patch.term?.trim()) e.term = patch.term.trim();
  e.updatedAt = new Date().toISOString();
  writeJson(file(courseId), g);
  return e;
}

/** Whether `text` uses the entry under any of its names. Latin names must match whole words
 *  ("set" is not in "settings"); others may sit inside a word, since Hebrew glues prefixes
 *  such as ה/ו/ב onto it. `textKey` is termKey of the text, padded with spaces. */
function usedIn(e: GlossaryEntry, textKey: string): boolean {
  return [e.term, ...e.aliases].some((n) => {
    const k = termKey(n);
    if (k.length < 3) return false;
    return /^[a-z0-9]/.test(k) ? textKey.includes(` ${k} `) : textKey.includes(k);
  });
}

const padKey = (text: string) => ` ${termKey(text)} `;

/** The names of the entries that `text` uses, formatted like glossaryNames. */
export function glossaryNamesUsedIn(courseId: string, text: string, limit = 40): string[] {
  const key = padKey(text);
  return getGlossary(courseId)
    .filter((e) => usedIn(e, key))
    .slice(0, limit)
    .map((e) => (e.aliases.length ? `${e.term} (${e.aliases.slice(0, 2).join(", ")})` : e.term));
}

/** Record this slide as a place the known terms in its text show up. Explanations no longer
 *  redefine known terms, so this is how an entry learns where else it is used. */
export function noteTermUses(courseId: string, docId: string, page: number, text: string): void {
  const g = load(courseId);
  if (!g || !text.trim()) return;
  const key = padKey(text);
  let changed = false;
  for (const e of g.entries) {
    if (e.sources.length >= MAX_SOURCES || e.sources.some((s) => s.docId === docId && s.page === page)) continue;
    if (!usedIn(e, key)) continue;
    e.sources.push({ docId, page });
    changed = true;
  }
  if (changed) writeJson(file(courseId), g);
}

/** Term names the model should reuse, so the same idea keeps one entry. */
export function glossaryNames(courseId: string, limit = 150): string[] {
  return getGlossary(courseId)
    .slice(-limit)
    .map((e) => (e.aliases.length ? `${e.term} (${e.aliases.slice(0, 2).join(", ")})` : e.term));
}
