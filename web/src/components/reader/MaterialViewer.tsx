import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ExternalLink, Quote } from "lucide-react";
import { api } from "../../lib/api";
import { keys } from "../../lib/hooks";
import { Modal, IconButton, PageImage, Spinner } from "../ui";
import type { TextBlock } from "../../../../shared/types";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);

/** Blocks that contain a good share of the quoted words. */
function matchBlocks(blocks: TextBlock[], quote: string): TextBlock[] {
  const q = new Set(norm(quote));
  if (q.size < 3) return [];
  return blocks.filter((b) => {
    const words = norm(b.text);
    if (!words.length) return false;
    const hits = words.filter((w) => q.has(w)).length;
    return hits >= Math.min(5, q.size * 0.4) && hits / words.length > 0.35;
  });
}

export interface MaterialTarget {
  courseId: string;
  docId: string;
  page: number;
  pageEnd?: number;
  quote?: string;
  title?: string;
}

export function MaterialViewer({ target, onClose }: { target: MaterialTarget | null; onClose: () => void }) {
  const [page, setPage] = useState(target?.page ?? 1);
  useEffect(() => {
    setPage(target?.page ?? 1);
  }, [target]);
  const q = useQuery({
    queryKey: target ? keys.doc(target.courseId, target.docId) : ["noop"],
    queryFn: () => api.doc(target!.courseId, target!.docId),
    enabled: Boolean(target),
  });
  const info = q.data?.pages[page - 1];
  const highlights = useMemo(() => (info && target?.quote ? matchBlocks(info.blocks, target.quote) : []), [info, target?.quote]);
  if (!target) return null;
  const doc = q.data?.doc;
  const total = doc?.pageCount ?? 1;
  const fileUrl = doc?.kind === "pdf" ? api.docFileUrl(target.courseId, target.docId) : null;

  return (
    <Modal
      open
      onClose={onClose}
      wide="xl"
      title={<span dir="auto">{doc?.title ?? target.title ?? "Material"}</span>}
      subtitle={
        <span className="inline-flex items-center gap-3">
          <span>
            Page {page} of {total}
          </span>
          {fileUrl && (
            <a className="inline-flex items-center gap-1 text-accent-ink hover:underline" href={`${fileUrl}#page=${page}`} target="_blank" rel="noreferrer">
              Open PDF <ExternalLink className="size-3.5" />
            </a>
          )}
        </span>
      }
    >
      {target.quote && (
        <div className="mb-4 flex gap-2.5 rounded-2xl bg-accent-soft/70 px-4 py-3 text-sm" dir="auto">
          <Quote className="size-4 text-accent shrink-0 mt-0.5" />
          <span className="italic text-ink-2">{target.quote}</span>
        </div>
      )}
      {!doc ? (
        <div className="grid place-items-center h-96">
          <Spinner />
        </div>
      ) : doc.kind === "pdf" ? (
        <div className="relative mx-auto w-full max-w-3xl">
          <div className="relative bg-white rounded-xl overflow-hidden ring-1 ring-line shadow-card" style={{ aspectRatio: info ? `${info.width}/${info.height}` : "0.7" }}>
            <PageImage courseId={target.courseId} docId={target.docId} page={page} width={1200} className="absolute inset-0 size-full object-contain" />
            {highlights.map((b) => (
              <div
                key={b.id}
                className="absolute rounded bg-[oklch(0.88_0.16_95/0.38)] mix-blend-multiply"
                style={{ left: `${b.x * 100 - 0.5}%`, top: `${b.y * 100 - 0.3}%`, width: `${b.w * 100 + 1}%`, height: `${b.h * 100 + 0.6}%` }}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="prose-study whitespace-pre-wrap max-h-[65vh] overflow-y-auto rounded-2xl bg-surface-2 border border-line p-5" dir="auto">
          {info?.text}
        </div>
      )}
      <div className="flex items-center justify-center gap-3 mt-4">
        <IconButton label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <span className="text-sm text-muted tabular-nums">
          {page} / {total}
        </span>
        <IconButton label="Next page" disabled={page >= total} onClick={() => setPage((p) => p + 1)}>
          <ChevronRight className="size-5" />
        </IconButton>
      </div>
    </Modal>
  );
}
