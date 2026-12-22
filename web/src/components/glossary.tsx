// The course dictionary in the UI: linking terms inside explanations, hover cards, and the list.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookA, Search, Trash2, Pencil, Check, X } from "lucide-react";
import type { Root, RootContent, PhrasingContent } from "mdast";
import type { GlossaryEntry } from "../../../shared/types";
import { api } from "../lib/api";
import { keys } from "../lib/hooks";
import { cx, textDir } from "../lib/util";
import { Markdown } from "./Markdown";
import katex from "katex";

/** A term name that may contain inline $math$: render the math, keep the rest as text. */
export function TermName({ text }: { text: string }) {
  const parts = text.split(/(\$[^$]+\$)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        p.length > 2 && p.startsWith("$") && p.endsWith("$") ? (
          <span
            key={i}
            dir="ltr"
            className="term-math"
            dangerouslySetInnerHTML={{ __html: katex.renderToString(p.slice(1, -1), { throwOnError: false }) }}
          />
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function Aliases({ list }: { list: string[] }) {
  return (
    <>
      {list.map((a, i) => (
        <span key={i}>
          {i > 0 && " · "}
          <TermName text={a} />
        </span>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Matching term names in text
// ---------------------------------------------------------------------------

export interface TermMatcher {
  re: RegExp | null;
  byName: Map<string, GlossaryEntry>;
}

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[֑-ׇ]/g, "").replace(/[‐-―­]/g, "-");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildMatcher(entries: GlossaryEntry[]): TermMatcher {
  const byName = new Map<string, GlossaryEntry>();
  for (const e of entries) {
    for (const n of [e.term, ...e.aliases]) {
      const k = norm(n.trim());
      // Very short names ("SA", "in") would light up half the text.
      if (k.length < 3 || n.includes("$") || /^\d+$/.test(k) || byName.has(k)) continue;
      byName.set(k, e);
    }
  }
  if (!byName.size) return { re: null, byName };
  const alts = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => escape(n).replace(/\\?-/g, "[-‐-―­ ]?").replace(/\s+/g, "\\s+"));
  // Hebrew glues short words to the next one (ה, ב, ל, ו, מ, ש, כ) and often writes "ה-CFG".
  const re = new RegExp(`(?<![\\p{L}\\p{N}])([והבכלמש]{1,2}-?)?(${alts.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  return { re, byName };
}

function lookup(m: TermMatcher, text: string): GlossaryEntry | undefined {
  const k = norm(text).replace(/\s+/g, " ");
  return m.byName.get(k) ?? m.byName.get(k.replace(/[-‐-―­ ]/g, "")) ?? [...m.byName.entries()].find(([n]) => n.replace(/[-\s]/g, "") === k.replace(/[-\s]/g, ""))?.[1];
}

const SKIP = new Set(["link", "linkReference", "inlineCode", "code", "inlineMath", "math", "html"]);

/** remark plugin: turn dictionary terms in plain text into `#term-<id>` links (first use of each term only). */
export function remarkTerms(matcher: TermMatcher | null, exclude?: Set<string>) {
  return () => (tree: Root) => {
    if (!matcher?.re) return;
    const seen = new Set<string>(exclude);
    const walk = (node: { children?: RootContent[] } & { type: string }) => {
      if (!node.children || SKIP.has(node.type)) return;
      const out: RootContent[] = [];
      for (const child of node.children) {
        if (child.type !== "text") {
          walk(child as never);
          out.push(child);
          continue;
        }
        const text = child.value;
        let last = 0;
        let changed = false;
        const pieces: PhrasingContent[] = [];
        const re = new RegExp(matcher.re!.source, matcher.re!.flags);
        for (let m = re.exec(text); m; m = re.exec(text)) {
          const entry = lookup(matcher, m[2]);
          if (!entry || seen.has(entry.id)) continue;
          seen.add(entry.id);
          const start = m.index + (m[1]?.length ?? 0);
          if (start > last) pieces.push({ type: "text", value: text.slice(last, start) });
          pieces.push({ type: "link", url: `#term-${entry.id}`, children: [{ type: "text", value: m[2] }] });
          last = start + m[2].length;
          changed = true;
        }
        if (!changed) {
          out.push(child);
          continue;
        }
        if (last < text.length) pieces.push({ type: "text", value: text.slice(last) });
        out.push(...(pieces as RootContent[]));
      }
      node.children = out;
    };
    walk(tree);
  };
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface GlossaryCtx {
  courseId: string;
  entries: GlossaryEntry[];
  byId: Map<string, GlossaryEntry>;
  docs: Record<string, string>;
  matcher: TermMatcher;
}
const Ctx = createContext<GlossaryCtx | null>(null);
export const useGlossaryCtx = () => useContext(Ctx);

export function useGlossary(courseId: string) {
  return useQuery({ queryKey: keys.glossary(courseId), queryFn: () => api.glossary(courseId), staleTime: 30_000 });
}

export function GlossaryProvider({ courseId, children }: { courseId: string; children: ReactNode }) {
  const q = useGlossary(courseId);
  const value = useMemo<GlossaryCtx>(() => {
    const entries = q.data?.entries ?? [];
    return { courseId, entries, byId: new Map(entries.map((e) => [e.id, e])), docs: q.data?.docs ?? {}, matcher: buildMatcher(entries) };
  }, [courseId, q.data]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---------------------------------------------------------------------------
// A linked term with its hover card
// ---------------------------------------------------------------------------

export function TermLink({ id, children }: { id: string; children: ReactNode }) {
  const ctx = useGlossaryCtx();
  const entry = ctx?.byId.get(id);
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), 180);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 160);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A mouse opens the card by hovering; a finger or pen by tapping, and a tap anywhere else closes
  // it. A tap also sends the browser's imitation mouse and focus events: those must not open the
  // card on a timer, or the tap's click would close it again right away.
  const via = useRef<"mouse" | "touch" | "key">("key");
  const pressing = useRef(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || via.current !== "touch") return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !card.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  if (!entry || !ctx) return <>{children}</>;
  return (
    <>
      <span
        ref={anchor}
        className="term-link"
        tabIndex={0}
        onPointerDown={(e) => {
          via.current = e.pointerType === "mouse" ? "mouse" : "touch";
          pressing.current = true;
        }}
        onPointerCancel={() => (pressing.current = false)}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          via.current = "mouse";
          show();
        }}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onFocus={() => {
          // Focus from a click or tap is handled by the click; only the keyboard opens it here.
          if (pressing.current) return;
          via.current = "key";
          show();
        }}
        onBlur={() => via.current !== "touch" && hide()}
        onClick={() => {
          pressing.current = false;
          window.clearTimeout(timer.current);
          setOpen((o) => !o);
        }}
      >
        {children}
      </span>
      {open && anchor.current && (
        <TermCard ref={card} entry={entry} ctx={ctx} anchor={anchor.current} onEnter={() => via.current === "mouse" && show()} onLeave={() => via.current === "mouse" && hide()} />
      )}
    </>
  );
}

function TermCard({
  ref,
  entry,
  ctx,
  anchor,
  onEnter,
  onLeave,
}: {
  ref: React.Ref<HTMLDivElement>;
  entry: GlossaryEntry;
  ctx: GlossaryCtx;
  anchor: HTMLElement;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const r = anchor.getBoundingClientRect();
  const W = 320;
  const left = Math.max(12, Math.min(window.innerWidth - W - 12, r.left + r.width / 2 - W / 2));
  const below = r.bottom + 220 < window.innerHeight;
  const style = below ? { left, top: r.bottom + 8 } : { left, bottom: window.innerHeight - r.top + 8 };
  const dir = textDir(entry.term + " " + entry.definition);
  return createPortal(
    <div
      ref={ref}
      data-term-card
      className="fixed z-[80] rounded-2xl bg-surface border border-line shadow-pop p-4 animate-rise"
      style={{ ...style, width: W }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      dir={dir}
    >
      <div className="flex items-start gap-2">
        <BookA className="size-4 text-accent mt-0.5 shrink-0" />
        <div className="min-w-0">
          <div className="font-semibold text-[14.5px] leading-snug"><TermName text={entry.term} /></div>
          {entry.aliases.length > 0 && <div className="text-[12px] text-muted mt-0.5"><Aliases list={entry.aliases} /></div>}
        </div>
      </div>
      <div className="mt-2 text-[13.5px] text-ink-2">
        <Markdown className="!text-[13.5px] !leading-relaxed" noTerms>
          {entry.definition}
        </Markdown>
      </div>
      <Sources entry={entry} ctx={ctx} max={3} />
    </div>,
    document.body,
  );
}

/** Drop the prefix every deck shares ("cs101-"), so "L08-graphs…" shows. */
function shortTitles(docs: Record<string, string>): Record<string, string> {
  const titles = Object.values(docs);
  if (titles.length < 2) return docs;
  let prefix = titles[0];
  for (const t of titles) while (prefix && !t.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const cut = Math.max(prefix.lastIndexOf("-"), prefix.lastIndexOf("_"), prefix.lastIndexOf(" ")) + 1;
  if (cut < 3) return docs;
  return Object.fromEntries(Object.entries(docs).map(([id, t]) => [id, t.slice(cut) || t]));
}

function Sources({ entry, ctx, max }: { entry: GlossaryEntry; ctx: Pick<GlossaryCtx, "courseId" | "docs">; max: number }) {
  const { docId: currentDoc } = useParams();
  const short = useMemo(() => shortTitles(ctx.docs), [ctx.docs]);
  const byDoc = new Map<string, number[]>();
  for (const s of entry.sources) {
    if (!ctx.docs[s.docId]) continue;
    byDoc.set(s.docId, [...(byDoc.get(s.docId) ?? []), s.page]);
  }
  if (!byDoc.size) return null;
  const groups = [...byDoc.entries()].sort(([a], [b]) => (a === currentDoc ? -1 : b === currentDoc ? 1 : 0)).slice(0, max);
  return (
    <div className="mt-3 flex flex-col gap-1.5 items-start" dir="ltr">
      {groups.map(([docId, pages]) => (
        <div key={docId} className="inline-flex flex-wrap items-center gap-1 max-w-full rounded-lg bg-bg-2 px-2 py-1 text-[11.5px] text-muted">
          <span className="truncate max-w-48 font-medium text-ink-2" dir="auto" title={ctx.docs[docId]}>
            {docId === currentDoc ? "This deck" : short[docId]}
          </span>
          <span className="opacity-60">· slide{pages.length > 1 ? "s" : ""}</span>
          {pages.sort((a, b) => a - b).map((p) => (
            <Link
              key={p}
              to={`/c/${ctx.courseId}/d/${docId}?p=${p}`}
              className="tabular-nums rounded-md px-1.5 hover:bg-accent-soft hover:text-accent-ink transition"
              title="Open this slide"
            >
              {p}
            </Link>
          ))}
        </div>
      ))}
      {byDoc.size > max && <span className="text-[11.5px] text-muted px-1">+{byDoc.size - max} more decks</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list (reader tab and the course's dictionary page)
// ---------------------------------------------------------------------------

export function GlossaryList({
  courseId,
  highlight,
  editable = false,
  compact = false,
}: {
  courseId: string;
  /** Terms to put first under "On this slide". */
  highlight?: Set<string>;
  editable?: boolean;
  compact?: boolean;
}) {
  const q = useGlossary(courseId);
  const [query, setQuery] = useState("");
  const entries = q.data?.entries ?? [];
  const docs = q.data?.docs ?? {};
  const qn = norm(query.trim());
  const filtered = entries
    .filter((e) => !qn || [e.term, ...e.aliases, e.definition].some((t) => norm(t).includes(qn)))
    .sort((a, b) => a.term.localeCompare(b.term, ["he", "en"], { sensitivity: "base" }));
  const pinned = highlight && !qn ? filtered.filter((e) => highlight.has(e.id)) : [];
  const rest = pinned.length ? filtered.filter((e) => !highlight!.has(e.id)) : filtered;

  return (
    <div className={cx(compact ? "p-4" : "")}>
      <div className="relative">
        <Search className="size-4 text-muted absolute start-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${entries.length} terms…`}
          dir="auto"
          className="w-full h-10 rounded-xl bg-surface-2 border border-line ps-9 pe-3 text-sm outline-none focus:border-accent"
        />
      </div>
      {q.isLoading ? null : !entries.length ? (
        <div className="text-center text-sm text-muted py-10">
          <BookA className="size-6 mx-auto mb-2 text-accent" />
          The dictionary fills itself as slides get explained.
        </div>
      ) : (
        <>
          {pinned.length > 0 && (
            <>
              <div className="text-[11px] font-bold uppercase tracking-wider text-accent-ink mt-4 mb-2">On this slide</div>
              <div className="space-y-2 stagger">
                {pinned.map((e) => (
                  <TermRow key={e.id} entry={e} courseId={courseId} docs={docs} editable={editable} />
                ))}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted mt-5 mb-2">All terms</div>
            </>
          )}
          <div className={cx("space-y-2", !pinned.length && "mt-4", compact ? "" : "grid sm:grid-cols-2 gap-3 space-y-0")}>
            {rest.map((e) => (
              <TermRow key={e.id} entry={e} courseId={courseId} docs={docs} editable={editable} />
            ))}
          </div>
          {!filtered.length && <div className="text-center text-sm text-muted py-8">No term matches "{query}".</div>}
        </>
      )}
    </div>
  );
}

function TermRow({ entry, courseId, docs, editable }: { entry: GlossaryEntry; courseId: string; docs: Record<string, string>; editable: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [def, setDef] = useState(entry.definition);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.glossary(courseId) });
  const save = useMutation({ mutationFn: () => api.updateTerm(courseId, entry.id, { definition: def }), onSuccess: () => (setEditing(false), refresh()) });
  const del = useMutation({ mutationFn: () => api.deleteTerm(courseId, entry.id), onSuccess: refresh });
  const dir = textDir(entry.term + " " + entry.definition);
  return (
    <div className="group rounded-2xl bg-surface border border-line px-4 py-3 shadow-card" dir={dir}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[14px]"><TermName text={entry.term} /></div>
          {entry.aliases.length > 0 && <div className="text-[12px] text-muted"><Aliases list={entry.aliases} /></div>}
        </div>
        {editable && !editing && (
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 touch:opacity-100 transition">
            <button className="size-7 grid place-items-center rounded-lg hover:bg-bg-2 text-muted" title="Edit definition" onClick={() => setEditing(true)}>
              <Pencil className="size-3.5" />
            </button>
            <button className="size-7 grid place-items-center rounded-lg hover:bg-bg-2 text-muted hover:text-bad" title="Remove from dictionary" onClick={() => confirm(`Remove "${entry.term}"?`) && del.mutate()}>
              <Trash2 className="size-3.5" />
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <div className="mt-2">
          <textarea value={def} onChange={(e) => setDef(e.target.value)} dir="auto" rows={3} className="w-full rounded-xl bg-surface-2 border border-line p-2 text-[13px] outline-none focus:border-accent" />
          <div className="flex gap-1 justify-end mt-1">
            <button className="h-7 px-2 rounded-lg text-[12px] text-muted hover:bg-bg-2 inline-flex items-center gap-1" onClick={() => (setEditing(false), setDef(entry.definition))}>
              <X className="size-3.5" /> Cancel
            </button>
            <button className="h-7 px-2 rounded-lg text-[12px] bg-accent text-white inline-flex items-center gap-1" onClick={() => save.mutate()}>
              <Check className="size-3.5" /> Save
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 text-[13px] text-ink-2">
          <Markdown className="!text-[13px] !leading-relaxed" noTerms>
            {entry.definition}
          </Markdown>
        </div>
      )}
      <Sources entry={entry} ctx={{ courseId, docs }} max={4} />
    </div>
  );
}
