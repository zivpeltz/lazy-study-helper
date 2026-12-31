import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Search, Presentation, NotebookPen, BookA, BookOpen, ClipboardList } from "lucide-react";
import { api } from "../../lib/api";
import { cx } from "../../lib/util";
import { Spinner } from "../ui";
import type { SearchHit } from "../../../../shared/types";

const KIND: Record<SearchHit["kind"], { label: string; Icon: typeof Search }> = {
  slide: { label: "Slide", Icon: Presentation },
  note: { label: "Your note", Icon: NotebookPen },
  term: { label: "Dictionary", Icon: BookA },
  material: { label: "Material", Icon: BookOpen },
  homework: { label: "Homework", Icon: ClipboardList },
};

/** Bold the query's words (and words starting with them) in a snippet. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  if (!words.length) return <>{text}</>;
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, Math.max(4, w.length - 2)));
  const re = new RegExp(`(${esc.join("|")})[\\p{L}\\p{N}]*`, "giu");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    out.push(text.slice(last, m.index));
    out.push(<mark key={m.index} className="bg-accent-soft text-accent-ink rounded px-0.5">{m[0]}</mark>);
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</>;
}

/** Search slides, explanations, your notes, the dictionary and the books at once. */
export function SearchTab({ courseId }: { courseId: string }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 250);
    return () => clearTimeout(t);
  }, [input]);
  const q = useQuery({ queryKey: ["search", courseId, query], queryFn: () => api.search(courseId, query), enabled: query.length >= 2, placeholderData: keepPreviousData });
  const hits = query.length >= 2 ? (q.data ?? []) : [];
  const href = (h: SearchHit) => (h.kind === "term" ? `/c/${courseId}/glossary` : h.kind === "homework" ? `/c/${courseId}/d/${h.docId}?ex=${h.exerciseId}` : h.docId ? `/c/${courseId}/d/${h.docId}?p=${h.page ?? 1}` : "#");

  return (
    <div className="space-y-4">
      <label className="relative block">
        <Search className="absolute start-4 top-1/2 -translate-y-1/2 size-5 text-muted" />
        <input
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          dir="auto"
          placeholder="Search slides, explanations, homework, your notes, the dictionary and the books…"
          className="w-full h-13 ps-12 pe-12 rounded-2xl bg-surface border border-line-2 shadow-card text-[15px] outline-none focus:border-accent focus:ring-4 focus:ring-[var(--accent-line)]/30 transition"
        />
        {q.isFetching && <Spinner className="absolute end-4 top-1/2 -translate-y-1/2 size-4" />}
      </label>

      {query.length >= 2 && !q.isFetching && !hits.length && <p className="text-sm text-muted px-1">Nothing found for “{query}”.</p>}

      <ul className="space-y-2">
        {hits.map((h, i) => {
          const { label, Icon } = KIND[h.kind];
          return (
            <li key={`${h.kind}-${h.docId}-${h.page}-${h.termId ?? h.exerciseId ?? ""}-${i}`}>
              <Link to={href(h)} className={cx("block rounded-2xl bg-surface border border-line shadow-card p-4 hover:border-accent/50 hover:-translate-y-px transition")}>
                <div className="flex items-center gap-2 text-[12px] text-muted">
                  <Icon className="size-3.5" />
                  <span className="font-semibold uppercase tracking-wide">{label}</span>
                  {h.docTitle && (
                    <span dir="auto" className="truncate">
                      · {h.docTitle}
                      {h.page ? `, ${h.kind === "material" ? "p." : "slide "}${h.page}` : ""}
                    </span>
                  )}
                </div>
                <div className="font-semibold mt-1" dir="auto">{h.title}</div>
                <p className="text-[13.5px] text-ink-2 mt-1 line-clamp-3" dir="auto">
                  <Highlight text={h.snippet} query={query} />
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
      {!query && <p className="text-sm text-muted px-1">Searches by keyword, on this computer, with no AI call. Hebrew prefixes and English plurals are matched too.</p>}
    </div>
  );
}
