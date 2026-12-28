import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookA, Languages } from "lucide-react";
import { api, can } from "../lib/api";
import { keys, useSettings } from "../lib/hooks";
import { hueStyle, plural } from "../lib/util";
import { Button } from "../components/ui";
import { GlossaryList, useGlossary } from "../components/glossary";

/** The course dictionary: every term the explanations defined, searchable and editable. */
export function GlossaryPage() {
  const { courseId = "" } = useParams();
  const courseQ = useQuery({ queryKey: keys.course(courseId), queryFn: () => api.course(courseId) });
  const g = useGlossary(courseId);
  const course = courseQ.data?.course;
  return (
    <div style={course ? hueStyle(course.hue) : undefined} className="animate-rise">
      <Link to={`/c/${courseId}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-4">
        <ArrowLeft className="size-4" /> <span dir="auto">{course?.name ?? "Course"}</span>
      </Link>
      <div className="flex items-end gap-4 mb-6">
        <div className="size-12 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">
          <BookA className="size-6" />
        </div>
        <div>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Dictionary</h1>
          <p className="text-muted mt-1 text-sm">
            {g.data?.entries.length ?? 0} terms, collected from the explanations. Hover a dotted term in any explanation to see its meaning.
          </p>
        </div>
      </div>
      <OtherLanguageBanner courseId={courseId} />
      <GlossaryList courseId={courseId} editable={can.editCourse} />
    </div>
  );
}

/** Offers to translate the entries that aren't in the course's language: older entries, or ones
 *  that explanations in another language added. Nothing is sent until the button is pressed. */
function OtherLanguageBanner({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const g = useGlossary(courseId);
  const aiReady = Boolean(useSettings().data?.aiReady);
  const translate = useMutation({
    meta: { inlineError: true }, // shown next to the button, not as a toast
    mutationFn: () => api.translateGlossary(courseId),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.glossary(courseId) }),
  });
  const lang = g.data?.language;
  if (!can.explain || !lang?.otherIds.length) return null;
  const n = lang.otherIds.length;
  return (
    <div className="mb-5 rounded-2xl border border-warn/30 bg-warn/10 px-4 py-3 flex items-center gap-3 flex-wrap">
      <Languages className="size-4 text-[oklch(0.55_0.13_75)] dark:text-warn shrink-0" />
      <div className="text-sm min-w-0 flex-1">
        <b>{plural(n, "term")} {n === 1 ? "isn't" : "aren't"} in {lang.expected}</b>, the course's explanation language.{" "}
        <span className="text-muted">
          Translating keeps their old names, so text in either language still links to them. One AI request for every 40 terms.
        </span>
        {translate.error && <div className="text-bad mt-1">{(translate.error as Error).message}</div>}
      </div>
      <Button size="sm" variant="soft" icon={<Languages className="size-4" />} loading={translate.isPending} disabled={!aiReady} title={aiReady ? undefined : "Connect an AI in Settings first"} onClick={() => translate.mutate()}>
        Translate {plural(n, "term")}
      </Button>
    </div>
  );
}
