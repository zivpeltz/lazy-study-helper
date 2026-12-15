import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BookA } from "lucide-react";
import { api } from "../lib/api";
import { keys } from "../lib/hooks";
import { hueStyle } from "../lib/util";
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
      <GlossaryList courseId={courseId} editable />
    </div>
  );
}
