import { memo, useMemo, useRef, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import type { Element, ElementContent } from "hast";
import { cx, textDir } from "../lib/util";
import { remarkTerms, TermLink, useGlossaryCtx } from "./glossary";

interface Props {
  children: string;
  className?: string;
  /** Overall direction; worked out from the text when not given. */
  dir?: "rtl" | "ltr";
  activePointer?: number | null;
  onPointer?: (n: number | null, pin?: boolean) => void;
  onCitation?: (n: number) => void;
  citationLabel?: (n: number) => string | undefined;
  /** Don't link dictionary terms (inside the dictionary itself). */
  noTerms?: boolean;
}

/** Turn [[p1]] / [[c2]] markers into links our renderer recognises. */
function prepare(md: string): string {
  return md
    .replace(/\[\[\s*p(\d+)\s*\]\]/gi, "[$1](#ptr-$1)")
    .replace(/\[\[\s*c(\d+)\s*\]\]/gi, "[$1](#cite-$1)")
    // Models sometimes use \( \) and \[ \] for math; remark-math wants dollars.
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => `$$${m}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => `$${m}$`);
}

/** The readable words of a block, leaving out code and math (they don't say which way the sentence runs). */
function proseText(node: ElementContent | Element | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  if (node.type !== "element") return "";
  if (node.tagName === "code" || node.tagName === "pre") return " ";
  const cls = node.properties?.className;
  if (Array.isArray(cls) && cls.some((c) => String(c).startsWith("katex"))) return " ";
  // Nested lists get their own direction.
  if (node.tagName === "ul" || node.tagName === "ol") return " ";
  return node.children.map((c) => proseText(c)).join("");
}

/** Direction of one paragraph / bullet / heading: by majority of letters, or inherit. */
function blockDir(node: Element | undefined): "rtl" | "ltr" | undefined {
  const t = proseText(node);
  return /[\p{L}]/u.test(t) ? textDir(t) : undefined;
}

function MarkdownImpl({ children, className, dir, activePointer, onPointer, onCitation, citationLabel, noTerms }: Props) {
  const glossary = useGlossaryCtx();
  const matcher = noTerms ? null : (glossary?.matcher ?? null);
  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath, remarkTerms(matcher)], [matcher]);
  // The components below are made once. New ones on every render would be new component types,
  // so React would rebuild the whole text each time the page re-renders, and close an open term
  // card or lose a hovered chip. They read the current props from here instead.
  const live = useRef({ activePointer, onPointer, onCitation, citationLabel });
  live.current = { activePointer, onPointer, onCitation, citationLabel };
  const components = useMemo<Components>(() => makeComponents(live), []);
  return (
    <div className={cx("prose-study", className)} dir={dir ?? textDir(children)}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]} components={components}>
        {prepare(children)}
      </ReactMarkdown>
    </div>
  );
}

type Live = Pick<Props, "activePointer" | "onPointer" | "onCitation" | "citationLabel">;

function makeComponents(live: { current: Live }): Components {
  const block =
    (Tag: "p" | "li" | "h1" | "h2" | "h3" | "h4" | "blockquote" | "td" | "th") =>
    ({ node, children }: { node?: Element; children?: ReactNode }) => <Tag dir={blockDir(node)}>{children}</Tag>;

  return {
    p: block("p"),
    li: block("li"),
    h1: block("h1"),
    h2: block("h2"),
    h3: block("h3"),
    h4: block("h4"),
    blockquote: block("blockquote"),
    td: block("td"),
    th: block("th"),
    a: ({ href, children }) => {
      const term = href?.match(/^#term-(.+)$/);
      if (term) return <TermLink id={term[1]}>{children}</TermLink>;
      const { activePointer, onPointer, onCitation, citationLabel } = live.current;
      const ptr = href?.match(/^#ptr-(\d+)$/);
      if (ptr) {
        const n = Number(ptr[1]);
        return (
          <span
            role="button"
            tabIndex={0}
            className={cx("chip-ptr", activePointer === n && "is-active")}
            onMouseEnter={() => onPointer?.(n)}
            onMouseLeave={() => onPointer?.(null)}
            onClick={() => onPointer?.(n, true)}
          >
            {n}
          </span>
        );
      }
      const cite = href?.match(/^#cite-(\d+)$/);
      if (cite) {
        const n = Number(cite[1]);
        return (
          <span role="button" tabIndex={0} className="chip-cite" title={citationLabel?.(n)} onClick={() => onCitation?.(n)}>
            {citationLabel?.(n) ?? `ref ${n}`}
          </span>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    },
  };
}

export const Markdown = memo(MarkdownImpl);
