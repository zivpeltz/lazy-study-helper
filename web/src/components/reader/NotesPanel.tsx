import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NotebookPen, Check } from "lucide-react";
import { api } from "../../lib/api";
import { textDir } from "../../lib/util";
import type { SlideNote } from "../../../../shared/types";

export const notesKey = (courseId: string, docId: string) => ["notes", courseId, docId] as const;

/** Your own note on the slide: saved as you type, private, and read by Ask. */
export function NotesPanel({ courseId, docId, page }: { courseId: string; docId: string; page: number }) {
  const qc = useQueryClient();
  const notes = useQuery({ queryKey: notesKey(courseId, docId), queryFn: () => api.docNotes(courseId, docId) });
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  // What still needs saving, with the slide it belongs to (it may be left before the save runs).
  const pending = useRef<{ courseId: string; docId: string; page: number; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setState("saving");
    try {
      const saved = await api.saveNote(p.courseId, p.docId, p.page, p.text);
      qc.setQueryData<Record<string, SlideNote>>(notesKey(p.courseId, p.docId), (old) => {
        const next = { ...(old ?? {}) };
        if (saved) next[String(p.page)] = saved;
        else delete next[String(p.page)];
        return next;
      });
      setState("saved");
    } catch {
      setState("idle");
    }
  };

  // A new slide: save what was typed on the last one, then show this one's note.
  useEffect(() => {
    void flush();
    setText(notes.data?.[String(page)]?.text ?? "");
    setState("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, docId, notes.isSuccess]);

  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const onChange = (v: string) => {
    setText(v);
    pending.current = { courseId, docId, page, text: v };
    setState("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  return (
    <div className="h-full flex flex-col p-4 gap-2">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <NotebookPen className="size-4" />
        <span className="font-semibold text-ink-2">Your note on slide {page}</span>
        <span className="ml-auto inline-flex items-center gap-1">
          {state === "saving" ? "Saving…" : state === "saved" ? (
            <>
              <Check className="size-3.5" /> Saved
            </>
          ) : null}
        </span>
      </div>
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => void flush()}
        dir={textDir(text, "ltr")}
        placeholder="Write what you want to remember, what confused you, or a question for later…"
        className="flex-1 min-h-0 w-full resize-none rounded-2xl bg-surface-2 border border-line-2 p-4 text-[14.5px] leading-relaxed text-ink outline-none focus:border-accent focus:ring-4 focus:ring-[var(--accent-line)]/30 transition"
      />
      <p className="text-[12px] text-muted">
        Private: left out when you share the course, unless you choose to include notes. Ask reads it, so you can ask about your own notes.
      </p>
    </div>
  );
}
