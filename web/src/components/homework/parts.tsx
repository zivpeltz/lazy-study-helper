// What every homework layout is built from: hidden answers (recall mode), the badge that says
// where an answer came from, links to slides, and the peek at the original.
import { createContext, useContext, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Bot, Eye, FileSearch, Presentation } from "lucide-react";
import { cx } from "../../lib/util";
import { Markdown } from "../Markdown";
import { Button, Modal, PageImage } from "../ui";
import type { DocRecord, HomeworkPart, HomeworkPlace, HomeworkSlide, PageInfo } from "../../../../shared/types";

interface HomeworkCtx {
  courseId: string;
  doc: DocRecord;
  pages: PageInfo[];
  /** Recall mode: answers stay hidden until they're asked for, one by one. */
  recall: boolean;
  shown: Set<string>;
  show: (id: string) => void;
}
export const HomeworkContext = createContext<HomeworkCtx | null>(null);
export const useHomework = () => useContext(HomeworkContext)!;

/** An answer. In recall mode it's a button until pressed. */
export function Answer({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const { recall, shown, show } = useHomework();
  if (!recall || shown.has(id)) return <div className={cx(recall && "animate-rise", className)}>{children}</div>;
  return (
    <button
      onClick={() => show(id)}
      className={cx("w-full min-h-11 rounded-xl border border-dashed border-line-2 px-3 py-2 text-[13px] font-medium text-muted hover:text-accent-ink hover:border-accent transition inline-flex items-center justify-center gap-2", className)}
    >
      <Eye className="size-4" /> Show answer
    </button>
  );
}

export function Source({ source }: { source: HomeworkPart["source"] }) {
  const official = source === "solution";
  const Icon = official ? BadgeCheck : Bot;
  return (
    <span
      dir="ltr"
      title={official ? "Taken from the solution" : "No solution covered this, so the AI worked it out. Check it."}
      className={cx("inline-flex items-center gap-1 text-[11.5px] font-medium whitespace-nowrap", official ? "text-good" : "text-[oklch(0.5_0.12_75)] dark:text-warn")}
    >
      <Icon className="size-3.5" /> {official ? "from the solution" : "worked out by AI"}
    </span>
  );
}

export function KeyIdea({ children }: { children: string }) {
  if (!children) return null;
  return (
    <div className="border-s-2 border-accent ps-3 text-ink-2">
      <Markdown className="text-[13.5px]!">{children}</Markdown>
    </div>
  );
}

export function SlideLinks({ slides }: { slides: HomeworkSlide[] }) {
  const { courseId } = useHomework();
  if (!slides.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {slides.map((s) => (
        <Link
          key={`${s.docId}-${s.page}`}
          to={`/c/${courseId}/d/${s.docId}?p=${s.page}`}
          title={`${s.docTitle}, slide ${s.page}`}
          className="inline-flex items-center gap-1 max-w-64 px-2 py-1 rounded-lg bg-accent-soft text-accent-ink text-[12px] font-medium hover:brightness-95"
        >
          <Presentation className="size-3.5 shrink-0" />
          <span className="truncate" dir="auto">{s.title || `Slide ${s.page}`}</span>
        </Link>
      ))}
    </span>
  );
}

/** The strips of the original file that hold a question. */
export function Original({ where }: { where: HomeworkPlace[] }) {
  const { courseId, doc, pages } = useHomework();
  return where.map((w) => {
    const page = pages[w.page - 1];
    if (!page) return null;
    if (doc.kind !== "pdf") return <div key={w.page} className="p-5 bg-surface whitespace-pre-wrap text-sm" dir="auto">{page.text}</div>;
    const part = w.bottom - w.top;
    return (
      <div key={w.page} className="relative overflow-hidden" style={{ aspectRatio: `${page.width}/${page.height * part}` }}>
        <div className="absolute inset-x-0" style={{ height: `${100 / part}%`, top: `${(-w.top / part) * 100}%` }}>
          <PageImage courseId={courseId} docId={doc.id} page={w.page} width={1200} className="absolute inset-0 size-full" alt={`Page ${w.page} of the original`} />
        </div>
      </div>
    );
  });
}

/** Opens just this question of the original file. */
export function Peek({ where, name, compact }: { where: HomeworkPlace[]; name: string; compact?: boolean }) {
  const { courseId, doc } = useHomework();
  const [open, setOpen] = useState(false);
  if (!where.length) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={`Show the original of ${name}`}
        title="Show the original"
        className="inline-flex items-center gap-1 min-h-7 px-1.5 rounded-lg text-[12px] font-medium text-muted hover:text-accent-ink hover:bg-bg-2 transition"
      >
        <FileSearch className="size-3.5" /> {!compact && "Show original"}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title={<span dir="auto">{name}</span>}
        subtitle={<span dir="auto">{doc.title}, page {where[0].page}</span>}
        footer={<Link to={`/c/${courseId}/d/${doc.id}?p=${where[0].page}`}><Button size="sm">Open the whole file here</Button></Link>}
      >
        <div className="max-h-[65vh] overflow-y-auto rounded-xl border border-line bg-white"><Original where={where} /></div>
      </Modal>
    </>
  );
}
