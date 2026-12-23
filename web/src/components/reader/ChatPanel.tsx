import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Trash2, MessageCircleQuestion, Square, GalleryThumbnails } from "lucide-react";
import { api, streamChat } from "../../lib/api";
import { keys } from "../../lib/hooks";
import { Markdown } from "../Markdown";
import { IconButton } from "../ui";
import { cx, money, textDir } from "../../lib/util";
import type { ChatMessage } from "../../../../shared/types";

const SUGGESTIONS = ["Explain this slide like I'm new to this", "Give me a concrete example", "How does this fit into the lecture?", "How could this show up on an exam?"];

/** Ask: one conversation for the whole lecture. Each question goes with the slide on screen,
 * and says which slide it was, so the student can jump back to it. */
export function ChatPanel({ courseId, docId, page, hasKey, onGo }: { courseId: string; docId: string; page: number; hasKey: boolean; onGo: (page: number) => void }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: keys.chat(courseId, docId), queryFn: () => api.chat(courseId, docId) });
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{ q: string; a: string; page: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messages: ChatMessage[] = data?.messages ?? [];

  useEffect(() => {
    abort.current?.abort();
    setPending(null);
    setError(null);
  }, [docId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length, pending?.a]);

  const ask = async (q: string) => {
    if (!q.trim() || pending) return;
    setInput("");
    setError(null);
    setPending({ q, a: "", page });
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      await streamChat(courseId, docId, page, q, (d) => setPending((p) => (p ? { ...p, a: p.a + d } : p)), ctrl.signal);
      await qc.invalidateQueries({ queryKey: keys.chat(courseId, docId) });
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!messages.length && !pending && (
          <div className="text-center pt-6">
            <div className="mx-auto mb-3 size-12 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">
              <MessageCircleQuestion className="size-6" />
            </div>
            <h3 className="font-display text-lg font-semibold">Ask about this lecture</h3>
            <p className="text-sm text-muted mt-1">Anything unclear? The tutor knows the whole lecture, and sees the slide you're on, its explanation and your material.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  disabled={!hasKey}
                  onClick={() => ask(s)}
                  className="h-8 px-3 rounded-full border border-line-2 text-[12.5px] text-ink-2 hover:border-accent hover:text-accent-ink hover:bg-accent-soft/50 transition disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <Bubble key={i} role={m.role} text={m.content} page={m.page} current={page} onGo={onGo} />
        ))}
        {pending && (
          <>
            <Bubble role="user" text={pending.q} page={pending.page} current={page} onGo={onGo} />
            {pending.a ? (
              <Bubble role="assistant" text={pending.a} />
            ) : (
              <div className="flex gap-1 px-2 text-accent text-xl leading-none">
                <span className="typing-dot">•</span>
                <span className="typing-dot [animation-delay:.2s]">•</span>
                <span className="typing-dot [animation-delay:.4s]">•</span>
              </div>
            )}
          </>
        )}
        {error && <div className="text-sm text-bad rounded-xl bg-bad/8 border border-bad/20 px-3 py-2">{error}</div>}
        <div ref={bottom} />
      </div>
      <div className="p-3 border-t border-line">
        <div className="flex items-center justify-between gap-3 px-1 pb-2 text-[11.5px] text-muted">
          <span>
            Slide {page} goes with your question
            {messages.length > 0 && <> · {data?.costUsd ? `${money(data.costUsd)} spent on this chat` : "saved on this computer"}</>}
          </span>
          {messages.length > 0 && (
            <button className="shrink-0 inline-flex items-center gap-1 hover:text-bad" onClick={async () => { await api.clearChat(courseId, docId); qc.invalidateQueries({ queryKey: keys.chat(courseId, docId) }); }}>
              <Trash2 className="size-3" /> Clear
            </button>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="flex items-end gap-2 rounded-2xl border border-line-2 bg-surface-2 p-1.5 pl-3 focus-within:border-accent focus-within:ring-4 focus-within:ring-[var(--accent-line)]/25 transition"
        >
          <textarea
            value={input}
            disabled={!hasKey}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={Math.min(5, Math.max(1, input.split("\n").length))}
            placeholder={hasKey ? `Ask about slide ${page} or the whole lecture…` : "Connect an AI provider in Settings to ask questions"}
            className="flex-1 resize-none bg-transparent outline-none text-sm py-2 placeholder:text-muted/70"
            dir="auto"
          />
          {pending ? (
            <IconButton label="Stop" className="bg-ink text-surface hover:bg-ink hover:text-surface size-9" onClick={() => abort.current?.abort()} type="button">
              <Square className="size-3.5 fill-current" />
            </IconButton>
          ) : (
            <IconButton label="Send" disabled={!input.trim()} className="bg-accent text-white hover:bg-accent hover:text-white hover:brightness-110 size-9" type="submit">
              <ArrowUp className="size-4" />
            </IconButton>
          )}
        </form>
      </div>
    </div>
  );
}

function Bubble({ role, text, page, current, onGo }: { role: "user" | "assistant"; text: string; page?: number; current?: number; onGo?: (page: number) => void }) {
  return (
    <div className={cx("flex", role === "user" ? "flex-col items-end gap-1" : "justify-start")}>
      {role === "user" && page && (
        <button
          type="button"
          onClick={() => onGo?.(page)}
          disabled={page === current}
          className="inline-flex items-center gap-1 text-[11px] text-muted enabled:hover:text-accent-ink disabled:cursor-default"
          aria-label={`Asked on slide ${page}`}
          title={page === current ? "Asked from this slide" : `Go to slide ${page}`}
        >
          <GalleryThumbnails className="size-3" /> Slide {page}
        </button>
      )}
      <div
        className={cx(
          "max-w-[92%] rounded-2xl px-4 py-2.5",
          role === "user" ? "bg-accent text-white rounded-br-md dark:text-[oklch(0.18_0.02_265)]" : "bg-surface-2 border border-line rounded-bl-md",
        )}
        dir={textDir(text)}
      >
        {role === "user" ? <div className="text-sm whitespace-pre-wrap">{text}</div> : <Markdown className="!text-[14px]">{text}</Markdown>}
      </div>
    </div>
  );
}
