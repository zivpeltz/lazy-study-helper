import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, CloudDownload, FolderOpen, BookOpen, Presentation, Sparkles, MoreHorizontal, Trash2 } from "lucide-react";
import { api, can } from "../lib/api";
import { keys } from "../lib/hooks";
import { courseByline, cx, hueStyle, pct, plural, timeAgo, LANGUAGES } from "../lib/util";
import { Button, EmptyState, Field, Input, Menu, MenuItem, Modal, ProgressBar, Select, Spinner } from "../components/ui";
import type { CourseSummary } from "../../../shared/types";

const HUES = [262, 300, 340, 20, 55, 145, 190, 225];

export function Library() {
  const { data: courses, isLoading } = useQuery({ queryKey: keys.courses, queryFn: api.courses });
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [importing, setImporting] = useState(false);
  const openFile = (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    api
      .importCourse(file)
      .then((c) => {
        qc.invalidateQueries({ queryKey: keys.courses });
        nav(`/c/${c.id}`);
      })
      .catch((e) => alert(e.message))
      .finally(() => setImporting(false));
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Your courses</h1>
          <p className="text-muted mt-2">Pick up where you left off, or bring in a new course.</p>
        </div>
        <div className="flex gap-2">
          {can.importCourse && <label title="Open a course a classmate exported (.lshcourse)">
            <input type="file" accept=".lshcourse,.zip" className="hidden" onChange={(e) => openFile(e.target.files?.[0])} disabled={importing} />
            <span className="inline-flex">
              <Button loading={importing} icon={<FolderOpen className="size-4" />} onClick={(e) => (e.currentTarget.parentElement?.previousElementSibling as HTMLInputElement | null)?.click()}>
                Open course file
              </Button>
            </span>
          </label>}
          {can.driveImport && (
            <Link to="/import">
              <Button icon={<CloudDownload className="size-4" />}>Import from Drive</Button>
            </Link>
          )}
          {can.editCourse && (
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              New course
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="grid place-items-center py-24">
          <Spinner />
        </div>
      ) : !courses?.length ? (
        <Welcome onCreate={() => setCreating(true)} />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c, i) => (
            <CourseCard key={c.id} course={c} index={i} />
          ))}
        </div>
      )}
      <NewCourseModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function Welcome({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-[28px] border border-line bg-surface shadow-card overflow-hidden">
      <EmptyState mascot="sleepy" title="Behind on a course? Let's fix that.">
        {can.explain
          ? "Add the lecture slides and the AI explains every slide next to it: what it means, what to look at, and where the book covers it."
          : "Open a course file (.lshcourse) exported from the app on a computer, with its slides and explanations."}
      </EmptyState>
      <div className="grid sm:grid-cols-2 gap-4 px-6 pb-8 max-w-3xl mx-auto">
        {can.editCourse && <button onClick={onCreate} className="text-left rounded-2xl border border-line-2 p-5 hover:border-accent hover:bg-accent-soft/40 transition group">
          <Presentation className="size-6 text-accent mb-3" />
          <div className="font-semibold">Upload slides</div>
          <div className="text-sm text-muted mt-1">Create a course and drop in PDF or PowerPoint decks, plus any book or summary you have.</div>
        </button>}
        {can.driveImport && <Link to="/import" className="text-left rounded-2xl border border-line-2 p-5 hover:border-accent hover:bg-accent-soft/40 transition">
          <CloudDownload className="size-6 text-accent mb-3" />
          <div className="font-semibold">Import a Google Drive folder</div>
          <div className="text-sm text-muted mt-1">Paste the course's shared folder link. The AI sorts lectures, readings and homework for you.</div>
        </Link>}
      </div>
    </div>
  );
}

function CourseCard({ course: c, index }: { course: CourseSummary; index: number }) {
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: () => api.deleteCourse(c.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.courses }),
  });
  const read = pct(c.pagesViewed, c.pagesTotal);
  return (
    <Link
      to={`/c/${c.id}`}
      style={{ ...hueStyle(c.hue), animationDelay: `${index * 40}ms` }}
      className="group animate-rise rounded-[24px] bg-surface border border-line shadow-card hover:shadow-pop hover:-translate-y-0.5 transition-all overflow-hidden flex flex-col"
    >
      <div
        className="relative h-28 px-5 pt-4"
        style={{
          background: `linear-gradient(135deg, oklch(0.62 0.15 ${c.hue}), oklch(0.55 0.17 ${c.hue + 40}))`,
        }}
      >
        <div className="absolute inset-0 opacity-25" style={{ backgroundImage: "radial-gradient(circle at 85% 20%, white 0, transparent 45%)" }} />
        <div className="relative flex items-start justify-between">
          <span className="text-[11px] font-bold tracking-wider uppercase text-white/85">{c.code || "Course"}</span>
          {can.editCourse && <Menu
            label={`Course actions: ${c.name}`}
            trigger={
              <span className="size-8 grid place-items-center rounded-lg text-white/80 hover:bg-white/15">
                <MoreHorizontal className="size-4" />
              </span>
            }
          >
            {(close) => (
              <MenuItem
                danger
                icon={<Trash2 className="size-4" />}
                onClick={() => {
                  close();
                  if (confirm(`Delete "${c.name}" and all its files and explanations?`)) del.mutate();
                }}
              >
                Delete course
              </MenuItem>
            )}
          </Menu>}
        </div>
        <BookOpen className="absolute right-5 bottom-3 size-10 text-white/20" />
      </div>
      <div className="p-5 pt-4 flex-1 flex flex-col">
        <h3 className="font-display text-xl font-semibold leading-snug line-clamp-2" dir="auto">
          {c.name}
        </h3>
        {courseByline(c) && (
          <div className="mt-1 text-[13px] text-ink-2 truncate" dir="auto">
            {courseByline(c)}
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
          <span>{plural(c.sections.length, "section")}</span>
          <span>{plural(c.slideDecks, "deck")}</span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="size-3.5" />
            {c.explainedPages} explained
          </span>
        </div>
        <div className="mt-auto pt-5">
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-medium text-ink-2">{c.pagesTotal ? `${read}% read` : "No slides yet"}</span>
            <span className="text-muted">{timeAgo(c.updatedAt)}</span>
          </div>
          <ProgressBar value={read} />
        </div>
      </div>
    </Link>
  );
}

export function NewCourseModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [university, setUniversity] = useState("");
  const [term, setTerm] = useState("");
  const [lang, setLang] = useState("auto");
  const [hue, setHue] = useState(HUES[Math.floor(Math.random() * HUES.length)]);
  const create = useMutation({
    mutationFn: () => api.createCourse({ name, code, university, term, hue, explanationLanguage: lang }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: keys.courses });
      onClose();
      setName("");
      setCode("");
      setUniversity("");
      setTerm("");
      nav(`/c/${c.id}?new=1`);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New course"
      subtitle="You'll add sections and slides next."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!name.trim()} loading={create.isPending} onClick={() => create.mutate()}>
            Create course
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <Field label="Course name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Algorithms 1" dir="auto" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course number (optional)">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS 201" />
          </Field>
          <Field label="Explanations in">
            <Select value={lang} onChange={setLang} options={LANGUAGES.map((l) => ({ value: l, label: l === "auto" ? "Same as slides" : l }))} />
          </Field>
          <Field label="University (optional)">
            <Input value={university} onChange={(e) => setUniversity(e.target.value)} placeholder="e.g. Tel Aviv University" dir="auto" />
          </Field>
          <Field label="Term (optional)">
            <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. Fall 2026" dir="auto" />
          </Field>
        </div>
        <Field label="Color">
          <div className="flex gap-2">
            {HUES.map((h) => (
              <button
                type="button"
                key={h}
                onClick={() => setHue(h)}
                className={cx("size-8 rounded-full transition-transform", hue === h ? "ring-2 ring-offset-2 ring-offset-surface scale-110" : "hover:scale-110")}
                style={{ background: `linear-gradient(135deg, oklch(0.62 0.15 ${h}), oklch(0.55 0.17 ${h + 40}))`, ["--tw-ring-color" as string]: `oklch(0.62 0.15 ${h})` }}
              />
            ))}
          </div>
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
