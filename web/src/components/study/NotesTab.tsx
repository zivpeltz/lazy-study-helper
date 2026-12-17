import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { NotebookPen } from "lucide-react";
import { api } from "../../lib/api";
import { EmptyState, Spinner } from "../ui";
import type { NoteListItem } from "../../../../shared/types";

/** Every note you've written in the course, by deck. */
export function NotesTab({ courseId }: { courseId: string }) {
  const q = useQuery({ queryKey: ["all-notes", courseId], queryFn: () => api.notes(courseId) });
  if (!q.data) return <div className="py-16 grid place-items-center"><Spinner /></div>;
  if (!q.data.length) {
    return (
      <div className="rounded-3xl bg-surface border border-line shadow-card">
        <EmptyState icon={<NotebookPen className="size-7" />} title="No notes yet">
          Write a note on any slide from the <b>Notes</b> tab in the reader (or press <b>N</b>). They're private, and Ask reads them.
        </EmptyState>
      </div>
    );
  }
  const byDeck = new Map<string, NoteListItem[]>();
  for (const n of q.data) byDeck.set(n.docId, [...(byDeck.get(n.docId) ?? []), n]);
  return (
    <div className="space-y-5">
      {[...byDeck.values()].map((notes) => (
        <section key={notes[0].docId}>
          <h3 className="font-semibold mb-2" dir="auto">{notes[0].docTitle}</h3>
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.page}>
                <Link to={`/c/${courseId}/d/${n.docId}?p=${n.page}`} className="block rounded-2xl bg-surface border border-line shadow-card p-4 hover:border-accent/50 transition">
                  <div className="text-[12px] text-muted">Slide {n.page} · {new Date(n.updatedAt).toLocaleDateString()}</div>
                  <p className="text-[14px] mt-1 whitespace-pre-line" dir="auto">{n.text}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
