// The help corner. Closed, it says nothing about the question; each rung says only how much it gives away.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, LifeBuoy, X } from "lucide-react";
import { api, type CourseDetail } from "../../lib/api";
import { keys } from "../../lib/hooks";
import { cx } from "../../lib/util";
import { Blocks } from "../blocks";
import { Markdown } from "../Markdown";
import { Button, IconButton, PageImage } from "../ui";
import { MaterialViewer, type MaterialTarget } from "../reader/MaterialViewer";
import { Source } from "../homework/parts";
import { RUNGS } from "../../../../shared/study/practice";
import type { ExamItem, HelpRung, HomeworkSlide } from "../../../../shared/types";

const RUNG: Record<HelpRung, { name: string; gives: string }> = {
  nudge: { name: "A nudge", gives: "A question back to you" },
  topic: { name: "The topic", gives: "What this is about" },
  material: { name: "The material", gives: "Where the course teaches it" },
  step: { name: "The first step", gives: "How to begin" },
  idea: { name: "The key idea", gives: "What unlocks it" },
  answer: { name: "The full answer", gives: "Everything" },
};

export const hasMaterial = (i: ExamItem) => i.slides.length + i.readings.length > 0;
const available = (i: ExamItem, r: HelpRung) => ({ nudge: i.nudge, topic: i.topic, material: hasMaterial(i), step: i.firstStep, idea: i.keyIdea, answer: i.answer })[r];

export function HelpCorner({ item, onOpen, onMaterial }: { item: ExamItem; onOpen: (r: HelpRung) => void; onMaterial: () => void }) {
  const [open, setOpen] = useState(false);
  // One tap says "sure?", the next opens it: a slip of the finger gives nothing away.
  const [armed, setArmed] = useState<HelpRung | null>(null);
  const [shown, setShown] = useState<HelpRung[]>([]);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const press = (r: HelpRung) => {
    if (shown.includes(r)) return setShown(shown.filter((x) => x !== r));
    if (armed !== r) return setArmed(r);
    setArmed(null);
    onOpen(r);
    if (r === "material") {
      setOpen(false);
      onMaterial();
    } else setShown([...shown, r]);
  };

  if (!open) return <Button className="shadow-pop" icon={<LifeBuoy className="size-4" />} onClick={() => setOpen(true)}>Help</Button>;
  return (
    <div ref={panel} role="region" aria-label="Help" className="w-[min(22rem,calc(100vw-2rem))] max-h-[min(70vh,34rem)] overflow-y-auto rounded-2xl bg-surface border border-line shadow-pop animate-rise">
      <div className="flex items-center justify-between ps-4 pe-1.5 pt-1.5">
        <span className="font-semibold text-[14px]">How much help?</span>
        <IconButton label="Close help" onClick={() => setOpen(false)}><X className="size-4" /></IconButton>
      </div>
      <ul className="p-1.5">
        {RUNGS.filter((r) => available(item, r)).map((r) => {
          const on = shown.includes(r);
          return (
            <li key={r} className={cx("rounded-xl", on && "bg-surface-2")}>
              <button aria-expanded={on} onClick={() => press(r)} onBlur={() => setArmed((a) => (a === r ? null : a))} className={cx("w-full flex items-center gap-3 px-3 py-2 rounded-xl text-start transition", armed === r ? "bg-accent-soft" : "hover:bg-bg-2")}>
                <span className="flex-1">
                  <span className="block text-[14px] font-medium">{RUNG[r].name}</span>
                  <span className="block text-[12.5px] text-muted">{RUNG[r].gives}</span>
                </span>
                {armed === r ? <span className="text-[12.5px] font-semibold text-accent-ink">Tap again to open</span> : <ChevronDown className={cx("size-4 text-muted transition", on && "rotate-180")} />}
              </button>
              {on && <div className="px-3 pb-3 pt-1 space-y-3"><Rung item={item} rung={r} /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Rung({ item, rung }: { item: ExamItem; rung: HelpRung }) {
  if (rung === "answer") return <FullAnswer item={item} />;
  const text = { nudge: item.nudge, topic: item.topic, step: item.firstStep, idea: item.keyIdea, material: "" }[rung];
  return <Markdown noTerms className="text-[14.5px]!">{text}</Markdown>;
}

export function FullAnswer({ item }: { item: ExamItem }) {
  return (
    <>
      <Markdown noTerms className="text-[15px]!">{item.answer}</Markdown>
      <Blocks blocks={item.blocks} />
      <Source source={item.source} />
    </>
  );
}

/** The slides and pages behind a question, beside it, so your place and your answer stay put. */
export function MaterialDrawer({ detail, item, onClose }: { detail: CourseDetail; item: ExamItem; onClose: () => void }) {
  const [target, setTarget] = useState<MaterialTarget | null>(null);
  const courseId = detail.course.id;
  return (
    <aside aria-label="Course material" className="max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:h-[65%] max-lg:rounded-t-3xl max-lg:shadow-pop lg:w-[400px] shrink-0 z-20 border-line max-lg:border-t lg:border-s bg-surface flex flex-col animate-rise">
      <div className="flex items-center justify-between ps-5 pe-2 py-2 border-b border-line">
        <h2 className="font-semibold text-[15px]">From the course</h2>
        <IconButton label="Close the material" onClick={onClose}><X className="size-4" /></IconButton>
      </div>
      <div className="flex-1 overflow-y-auto p-5 space-y-7">
        {item.slidesWeak && item.slides.length > 0 && <p className="text-[13px] text-muted">These slides were matched by keywords, so they might help or might not.</p>}
        {item.slides.map((s) => <SlideReminder key={`${s.docId}-${s.page}`} detail={detail} slide={s} />)}
        {item.readings.map((r, i) => (
          <section key={i}>
            <h3 className="text-[13px] text-muted" dir="auto">{r.docTitle}, p. {r.page}</h3>
            {r.heading && <div className="font-semibold text-[14.5px]" dir="auto">{r.heading}</div>}
            <p className="mt-1 text-[13.5px] text-ink-2 line-clamp-6" dir="auto">{r.quote}</p>
            <button className="mt-1 min-h-8 text-[13px] font-semibold text-accent-ink hover:underline" onClick={() => setTarget({ courseId, docId: r.docId, page: r.page, pageEnd: r.pageEnd, quote: r.quote.slice(0, 300), title: r.docTitle })}>Open this page</button>
          </section>
        ))}
      </div>
      <MaterialViewer target={target} onClose={() => setTarget(null)} />
    </aside>
  );
}

function SlideReminder({ detail, slide }: { detail: CourseDetail; slide: HomeworkSlide }) {
  const courseId = detail.course.id;
  const doc = detail.docs.find((d) => d.id === slide.docId);
  const exp = useQuery({ queryKey: keys.explanation(courseId, slide.docId, slide.page), queryFn: () => api.explanation(courseId, slide.docId, slide.page), enabled: Boolean(doc) }).data;
  if (!doc) return null; // deleted since
  return (
    <section>
      <div className="relative rounded-xl overflow-hidden border border-line bg-white" style={{ aspectRatio: String(doc.aspect ?? 16 / 9) }}>
        <PageImage courseId={courseId} docId={doc.id} page={slide.page} width={1200} className="absolute inset-0 size-full object-contain" alt={`Slide ${slide.page} of ${doc.title}`} />
      </div>
      <h3 className="mt-2 font-semibold text-[14.5px]" dir="auto">{exp?.slideTitle || slide.title}</h3>
      {exp?.tldr && <Markdown noTerms className="text-[14px]! mt-1">{exp.tldr}</Markdown>}
      {Boolean(exp?.keyTerms.length) && (
        <dl className="mt-2 space-y-1 text-[13px]">
          {exp!.keyTerms.map((t, i) => <div key={i} dir="auto"><dt className="inline font-semibold"><Markdown noTerms className="inline! [&_p]:inline text-[13px]!">{t.term}</Markdown></dt>{" "}<dd className="inline text-ink-2"><Markdown noTerms className="inline! [&_p]:inline text-[13px]! text-ink-2!">{t.definition}</Markdown></dd></div>)}
        </dl>
      )}
      <Link to={`/c/${courseId}/d/${doc.id}?p=${slide.page}`} className="mt-1 min-h-8 inline-flex items-center text-[13px] font-semibold text-accent-ink hover:underline">Open the lecture here</Link>
    </section>
  );
}
