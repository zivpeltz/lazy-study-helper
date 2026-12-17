import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Brain, ScrollText, Search, CircleHelp, Layers, FileQuestion, NotebookPen } from "lucide-react";
import { api } from "../lib/api";
import { keys } from "../lib/hooks";
import { cx, hueStyle } from "../lib/util";
import { Spinner } from "../components/ui";
import { GlossaryProvider } from "../components/glossary";
import { SummaryTab } from "../components/study/SummaryTab";
import { SearchTab } from "../components/study/SearchTab";
import { QuizTab } from "../components/study/QuizTab";
import { CardsTab } from "../components/study/CardsTab";
import { ExamsTab } from "../components/study/ExamsTab";
import { NotesTab } from "../components/study/NotesTab";

const TABS = [
  { id: "summary", label: "Summary", Icon: ScrollText },
  { id: "search", label: "Search", Icon: Search },
  { id: "quiz", label: "Quiz", Icon: CircleHelp },
  { id: "cards", label: "Flashcards", Icon: Layers },
  { id: "exams", label: "Past exams", Icon: FileQuestion },
  { id: "notes", label: "My notes", Icon: NotebookPen },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** Course-wide study tools: the summary of the course so far, search, quiz, flashcards, past exams and notes. */
export function StudyPage() {
  const { courseId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "summary") as TabId;
  const courseQ = useQuery({ queryKey: keys.course(courseId), queryFn: () => api.course(courseId) });
  const data = courseQ.data;
  if (!data) return <div className="py-20 grid place-items-center">{courseQ.error ? <p className="text-bad">{(courseQ.error as Error).message}</p> : <Spinner />}</div>;
  return (
    <GlossaryProvider courseId={courseId}>
      <div style={hueStyle(data.course.hue)} className="animate-rise">
        <Link to={`/c/${courseId}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-4">
          <ArrowLeft className="size-4" /> <span dir="auto">{data.course.name}</span>
        </Link>
        <div className="flex items-end gap-4 mb-6">
          <div className="size-12 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">
            <Brain className="size-6" />
          </div>
          <div>
            <h1 className="font-display text-4xl font-semibold tracking-tight">Study</h1>
            <p className="text-muted mt-1 text-sm">The whole course in one place: what it covers, what you remember, and what the exams ask.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 p-1 rounded-2xl bg-bg-2 border border-line mb-6 w-fit">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => setParams({ tab: id }, { replace: true })}
              className={cx("h-9 px-3 rounded-xl flex items-center gap-1.5 text-[13.5px] font-medium transition", tab === id ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink")}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        {tab === "summary" && <SummaryTab data={data} />}
        {tab === "search" && <SearchTab courseId={courseId} />}
        {tab === "quiz" && <QuizTab data={data} />}
        {tab === "cards" && <CardsTab courseId={courseId} />}
        {tab === "exams" && <ExamsTab courseId={courseId} />}
        {tab === "notes" && <NotesTab courseId={courseId} />}
      </div>
    </GlossaryProvider>
  );
}
