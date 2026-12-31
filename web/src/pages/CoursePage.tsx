import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Plus,
  Play,
  BookOpen,
  FileText,
  Presentation,
  ClipboardList,
  GraduationCap,
  MoreHorizontal,
  Trash2,
  Pencil,
  RefreshCw,
  FolderInput,
  Settings2,
  BookA,
  AlertTriangle,
  Sparkles,
  CloudDownload,
  Library as LibraryIcon,
  Download,
  Upload,
  Brain,
  Check,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { api, can, type CourseDetail } from "../lib/api";
import { keys, useJobs } from "../lib/hooks";
import { ACCEPT, KIND_LABEL, LANGUAGES, ROLE_HINT, ROLE_LABEL, courseByline, cx, hueStyle, pct, plural } from "../lib/util";
import { Badge, Button, Dropzone, EmptyState, Field, Input, inputCls, Menu, MenuItem, Modal, PageImage, ProgressBar, Segmented, Select, Spinner } from "../components/ui";
import { solutionOwners } from "../../../shared/study/homework";
import type { DocRecord, DocRole, Section, SectionKind } from "../../../shared/types";

const ROLE_ICON: Record<DocRole, typeof Presentation> = {
  slides: Presentation,
  reading: BookOpen,
  homework: ClipboardList,
  exam: GraduationCap,
  other: FileText,
};
const ROLE_ORDER: DocRole[] = ["slides", "reading", "homework", "exam", "other"];

export function CoursePage() {
  const { courseId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, error } = useQuery({ queryKey: keys.course(courseId), queryFn: () => api.course(courseId) });
  useJobs(); // keeps the page fresh while files process
  const qc = useQueryClient();
  const uploadAndRefresh = async (files: File[], role: DocRole, sectionId: string | null) => {
    const res = await api.upload(courseId, files, role, sectionId);
    if (res.errors.length) alert(res.errors.map((e) => `${e.name}: ${e.error}`).join("\n"));
    qc.invalidateQueries({ queryKey: keys.course(courseId) });
    qc.invalidateQueries({ queryKey: keys.jobs });
  };
  const [newSection, setNewSection] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addTo, setAddTo] = useState<{ sectionId: string | null; role: DocRole } | null>(null);

  useEffect(() => {
    if (params.get("new") === "1" && data && can.editCourse) {
      setNewSection(true);
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, data, setParams]);

  if (isLoading) return <div className="grid place-items-center py-24"><Spinner /></div>;
  if (error || !data) return <EmptyState mascot="confused" title="Course not found" action={<Link to="/"><Button>Back to courses</Button></Link>} />;

  const { course, docs } = data;
  const courseWide = docs.filter((d) => d.sectionId === null);
  const continueAt = lastRead(data);

  return (
    <div style={hueStyle(course.hue)}>
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-5">
        <ArrowLeft className="size-4" /> All courses
      </Link>

      <Hero data={data} continueAt={continueAt} onSettings={() => setSettingsOpen(true)} />

      <div className="grid lg:grid-cols-[1fr_320px] gap-6 mt-8 items-start">
        <div className="space-y-4 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">Sections</h2>
            <div className="flex gap-2">
              {!can.driveImport ? null : course.source?.type === "drive" ? (
                <Link
                  to={`/import?courseId=${course.id}&refresh=1`}
                  title={`Look for new files in the course's Google Drive folder${course.source.checkedAt ? ` (last checked ${new Date(course.source.checkedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })})` : ""}`}
                >
                  <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />}>
                    Check Drive
                  </Button>
                </Link>
              ) : (
                <Link to={`/import?courseId=${course.id}`}>
                  <Button size="sm" variant="ghost" icon={<CloudDownload className="size-4" />}>
                    From Drive
                  </Button>
                </Link>
              )}
              {can.editCourse && (
                <Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewSection(true)}>
                  New section
                </Button>
              )}
            </div>
          </div>
          {course.sections.length === 0 && (
            <div className="rounded-3xl border border-dashed border-line-2 bg-surface/60">
              <EmptyState
                icon={<Presentation className="size-7" />}
                title="No sections yet"
                action={
                  can.editCourse && (
                    <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewSection(true)}>
                      Add the first lecture
                    </Button>
                  )
                }
              >
                {can.editCourse && "A section is one lecture, week or topic. Add its slides and, if you have them, the matching book chapter or summary."}
              </EmptyState>
            </div>
          )}
          {course.sections.map((s, i) => (
            <SectionCard
              key={s.id}
              data={data}
              section={s}
              index={i}
              onAdd={(role) => setAddTo({ sectionId: s.id, role })}
            />
          ))}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <div className="rounded-3xl bg-surface border border-line shadow-card p-5">
            <div className="flex items-center gap-2 mb-1">
              <LibraryIcon className="size-4 text-accent" />
              <h3 className="font-semibold">Course material</h3>
            </div>
            <p className="text-[13px] text-muted mb-4">The course book, full summaries, syllabus. Explanations in every section can cite these.</p>
            <div className="space-y-1.5 mb-3">
              {withSolutions(courseWide, data).map((d) => (
                <DocRow key={d.id} doc={d} data={data} siblings={courseWide.filter((x) => x.role === d.role)} compact />
              ))}
            </div>
            {can.upload && <Dropzone compact accept={ACCEPT} title="Add book or summary" hint="PDF, Word, text" onFiles={(files) => uploadAndRefresh(files, "reading", null)} />}
          </div>
        </aside>
      </div>

      <NewSectionModal open={newSection} onClose={() => setNewSection(false)} courseId={course.id} count={course.sections.length} />
      <CourseSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} data={data} />
      {addTo && <AddFilesModal courseId={course.id} target={addTo} sections={course.sections} onClose={() => setAddTo(null)} />}
    </div>
  );
}

function lastRead(data: CourseDetail): { doc: DocRecord; page: number } | null {
  let best: { doc: DocRecord; page: number; at: string } | null = null;
  for (const d of data.docs) {
    const p = data.progress[d.id];
    if (p && d.role === "slides" && (!best || p.updatedAt > best.at)) best = { doc: d, page: p.lastPage, at: p.updatedAt };
  }
  if (best) return best;
  const first = data.docs.find((d) => d.role === "slides" && d.status === "ready");
  return first ? { doc: first, page: 1 } : null;
}

function Hero({ data, continueAt, onSettings }: { data: CourseDetail; continueAt: { doc: DocRecord; page: number } | null; onSettings: () => void }) {
  const { course, docs, progress, explained } = data;
  const decks = docs.filter((d) => d.role === "slides" && d.status === "ready");
  const total = decks.reduce((s, d) => s + d.pageCount, 0);
  const viewed = decks.reduce((s, d) => s + (progress[d.id]?.viewed.length ?? 0), 0);
  const expl = decks.reduce((s, d) => s + (explained[d.id] ?? 0), 0);
  return (
    <div
      className="relative overflow-hidden rounded-[28px] p-7 sm:p-9 text-white shadow-pop"
      style={{ background: `linear-gradient(130deg, oklch(0.5 0.15 ${course.hue}), oklch(0.42 0.16 ${course.hue + 45}))` }}
    >
      <div className="absolute inset-0 opacity-30" style={{ backgroundImage: "radial-gradient(circle at 90% 0%, white 0, transparent 40%), radial-gradient(circle at 0% 120%, white 0, transparent 35%)" }} />
      <div className="relative flex flex-wrap items-end gap-6 justify-between">
        <div className="min-w-0">
          <div className="text-xs font-bold tracking-widest uppercase text-white/75">{course.code || "Course"}</div>
          <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight mt-2 leading-[1.05] text-left" dir="auto">
            {course.name}
          </h1>
          {(courseByline(course) || course.lecturer) && (
            <div className="mt-2 text-[15px] text-white/90" dir="auto">
              {[courseByline(course), course.lecturer].filter(Boolean).join(" · ")}
            </div>
          )}
          {!!course.tags?.length && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {course.tags.map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-full bg-white/15 text-[12px] font-medium" dir="auto">
                  {t}
                </span>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/85">
            <span>{plural(course.sections.length, "section")}</span>
            <span>{plural(decks.length, "slide deck")} · {plural(total, "slide")}</span>
            <span className="inline-flex items-center gap-1">
              <Sparkles className="size-3.5" /> {expl} explained
            </span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex gap-2">
            <Link to={`/c/${course.id}/study`} className="h-10 px-3 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur text-sm font-medium flex items-center gap-2 transition">
              <Brain className="size-4" /> Study
            </Link>
            <Link to={`/c/${course.id}/glossary`} className="h-10 px-3 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur text-sm font-medium flex items-center gap-2 transition">
              <BookA className="size-4" /> Dictionary
            </Link>
            {can.editCourse && (
              <button onClick={onSettings} className="h-10 px-3 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur text-sm font-medium flex items-center gap-2 transition">
                <Settings2 className="size-4" /> Course settings
              </button>
            )}
            {continueAt && (
              <Link
                to={`/c/${course.id}/d/${continueAt.doc.id}?p=${continueAt.page}`}
                className="h-10 px-4 rounded-xl bg-white text-[oklch(0.3_0.08_265)] text-sm font-semibold flex items-center gap-2 shadow-lg hover:scale-[1.02] transition"
              >
                <Play className="size-4 fill-current" />
                {progress[continueAt.doc.id] ? "Continue" : "Start"}: <span className="max-w-48 truncate" dir="auto">{continueAt.doc.title}</span>
              </Link>
            )}
          </div>
          {total > 0 && (
            <div className="w-64">
              <div className="flex justify-between text-xs text-white/80 mb-1.5">
                <span>Caught up</span>
                <span>{pct(viewed, total)}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/20 overflow-hidden">
                <div className="h-full bg-white rounded-full transition-[width] duration-700" style={{ width: `${pct(viewed, total)}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionCard({ data, section, index, onAdd }: { data: CourseDetail; section: Section; index: number; onAdd: (role: DocRole) => void }) {
  const qc = useQueryClient();
  const docs = data.docs.filter((d) => d.sectionId === section.id);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(section.title);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.course(data.course.id) });
  const rename = useMutation({ mutationFn: () => api.updateSection(data.course.id, section.id, { title }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.deleteSection(data.course.id, section.id), onSuccess: refresh });
  const move = useMutation({ mutationFn: (to: number) => api.updateSection(data.course.id, section.id, { index: to }), onSuccess: refresh });
  const setKind = useMutation({ mutationFn: (kind: SectionKind) => api.updateSection(data.course.id, section.id, { kind }), onSuccess: refresh });

  const decks = docs.filter((d) => d.role === "slides" && d.status === "ready");
  const total = decks.reduce((s, d) => s + d.pageCount, 0);
  const viewed = decks.reduce((s, d) => s + (data.progress[d.id]?.viewed.length ?? 0), 0);

  return (
    <section className="rounded-3xl bg-surface border border-line shadow-card animate-rise" style={{ animationDelay: `${index * 30}ms` }}>
      <div className="flex items-center gap-3 px-5 pt-4 pb-3">
        <div className="size-9 shrink-0 rounded-xl grid place-items-center bg-accent-soft text-accent-ink font-display font-semibold">{index + 1}</div>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setEditing(false);
                if (title.trim() && title !== section.title) rename.mutate();
              }}
            >
              <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => setEditing(false)} className="h-9" dir="auto" />
            </form>
          ) : (
            <h3 className="font-semibold text-[17px] truncate" dir="auto">
              {section.title}
            </h3>
          )}
          <div className="text-xs text-muted mt-0.5 flex items-center gap-2">
            <span>{KIND_LABEL[section.kind]}</span>
            {total > 0 && (
              <>
                <span>·</span>
                <span>{pct(viewed, total)}% read</span>
              </>
            )}
          </div>
        </div>
        {can.editCourse && <Menu label={`Section actions: ${section.title}`} trigger={<span className="size-9 grid place-items-center rounded-xl text-muted hover:bg-bg-2 cursor-pointer"><MoreHorizontal className="size-4" /></span>}>
          {(close) => (
            <>
              {can.upload && <MenuItem icon={<Plus className="size-4" />} onClick={() => { close(); onAdd("slides"); }}>Add files</MenuItem>}
              <MenuItem icon={<Pencil className="size-4" />} onClick={() => { close(); setTitle(section.title); setEditing(true); }}>Rename</MenuItem>
              {index > 0 && <MenuItem icon={<ArrowLeft className="size-4 rotate-90" />} onClick={() => { close(); move.mutate(index - 1); }}>Move up</MenuItem>}
              {index < data.course.sections.length - 1 && <MenuItem icon={<ArrowLeft className="size-4 -rotate-90" />} onClick={() => { close(); move.mutate(index + 1); }}>Move down</MenuItem>}
              <div className="my-1 border-t border-line" />
              <div className="px-3 py-1 text-[11px] font-semibold text-muted uppercase tracking-wide">Type</div>
              {(Object.keys(KIND_LABEL) as SectionKind[]).map((k) => (
                <MenuItem key={k} icon={<Check className={cx("size-4", k !== section.kind && "invisible")} />} onClick={() => { close(); if (k !== section.kind) setKind.mutate(k); }}>
                  {KIND_LABEL[k]}
                </MenuItem>
              ))}
              <div className="my-1 border-t border-line" />
              <MenuItem danger icon={<Trash2 className="size-4" />} onClick={() => { close(); if (confirm(`Delete "${section.title}" and its ${docs.length} files?`)) del.mutate(); }}>Delete section</MenuItem>
            </>
          )}
        </Menu>}
      </div>
      <div className="px-3 pb-3 space-y-1">
        {withSolutions(ROLE_ORDER.flatMap((role) => docs.filter((d) => d.role === role)), data).map((d) => (
          <DocRow key={d.id} doc={d} data={data} siblings={docs.filter((x) => x.role === d.role)} />
        ))}
        {docs.length === 0 && <div className="text-sm text-muted px-3 py-2">No files yet.</div>}
        {can.upload && <div className="flex gap-1.5 px-1 pt-1.5">
          <button onClick={() => onAdd("slides")} className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-accent-ink hover:bg-accent-soft transition inline-flex items-center gap-1.5">
            <Plus className="size-3.5" /> Slides
          </button>
          <button onClick={() => onAdd("reading")} className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-accent-ink hover:bg-accent-soft transition inline-flex items-center gap-1.5">
            <Plus className="size-3.5" /> Reading
          </button>
          <button onClick={() => onAdd("homework")} className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-accent-ink hover:bg-accent-soft transition inline-flex items-center gap-1.5">
            <Plus className="size-3.5" /> Homework
          </button>
        </div>}
      </div>
    </section>
  );
}

/** The same files, with each homework's solution right after it. */
function withSolutions(docs: DocRecord[], data: CourseDetail): DocRecord[] {
  const owners = solutionOwners(data.docs);
  const here = (d: DocRecord) => docs.some((x) => x.id === d.id);
  const moved = docs.filter((d) => owners.has(d.id) && here(owners.get(d.id)!));
  return docs.filter((d) => !moved.includes(d)).flatMap((d) => [d, ...moved.filter((m) => owners.get(m.id)!.id === d.id)]);
}

/** A file in a section or in the course material. `siblings` are the files listed with it (same place and kind), in order. */
function DocRow({ doc, data, siblings, compact }: { doc: DocRecord; data: CourseDetail; siblings: DocRecord[]; compact?: boolean }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const courseId = data.course.id;
  const refresh = () => qc.invalidateQueries({ queryKey: keys.course(courseId) });
  const update = useMutation({ mutationFn: (body: Partial<DocRecord>) => api.updateDoc(courseId, doc.id, body), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.deleteDoc(courseId, doc.id), onSuccess: refresh });
  const redo = useMutation({ mutationFn: () => api.reprocess(courseId, doc.id), onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: keys.jobs }); } });
  // Renumber the whole group, so files that share an order number still move.
  const reorder = useMutation({
    mutationFn: async (to: number) => {
      const list = siblings.filter((x) => x.id !== doc.id);
      list.splice(to, 0, doc);
      await Promise.all(list.map((x, i) => (x.order === i ? null : api.updateDoc(courseId, x.id, { order: i }))));
    },
    onSuccess: refresh,
  });
  const at = siblings.findIndex((x) => x.id === doc.id);
  // Renamed in place: the desktop app has no prompt() dialog.
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(doc.title);
  const finishRename = () => {
    setEditing(false);
    if (title.trim() && title.trim() !== doc.title) update.mutate({ title: title.trim() });
  };
  const Icon = ROLE_ICON[doc.role];
  const p = data.progress[doc.id];
  const explained = data.explained[doc.id] ?? 0;
  const ready = doc.status === "ready";
  const href = `/c/${courseId}/d/${doc.id}${p && doc.role !== "homework" && doc.role !== "exam" ? `?p=${p.lastPage}` : ""}`;
  const solves = solutionOwners(data.docs).get(doc.id);
  const homework = solves ? undefined : data.homework[doc.id];
  const exam = solves ? undefined : data.exams[doc.id];
  const solutionId = (homework ?? exam)?.solutionId;
  const solution = solutionId ? data.docs.find((d) => d.id === solutionId) : undefined;
  const isDeck = doc.role === "slides" && doc.kind === "pdf";

  return (
    <div
      onClick={() => ready && !editing && nav(href)}
      className={cx(
        "group flex items-center gap-3 rounded-2xl px-2 py-2 transition",
        ready ? "cursor-pointer hover:bg-surface-2" : "opacity-90",
      )}
    >
      {isDeck && ready && !compact ? (
        <div className="relative w-[92px] shrink-0 rounded-lg overflow-hidden border border-line bg-bg-2" style={{ aspectRatio: String(doc.aspect ?? 16 / 9) }}>
          <PageImage courseId={courseId} docId={doc.id} page={1} width={320} className="absolute inset-0 size-full object-cover" loading="lazy" />
        </div>
      ) : (
        <div className={cx("shrink-0 grid place-items-center rounded-xl bg-bg-2 text-ink-2", compact ? "size-9" : "size-11")}>
          <Icon className="size-[18px]" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        {editing ? (
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              finishRename();
            }}
          >
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={finishRename}
              onKeyDown={(e) => e.key === "Escape" && (setTitle(doc.title), setEditing(false))}
              className="h-8 text-[14px]"
              dir="auto"
            />
          </form>
        ) : (
          <div className="text-[14px] font-medium truncate" dir="auto">
            {doc.title}
          </div>
        )}
        <div className="text-xs text-muted mt-0.5 flex items-center gap-2 flex-wrap">
          {!ready ? (
            doc.status === "error" ? (
              <span className="text-bad inline-flex items-center gap-1" title={doc.error}>
                <AlertTriangle className="size-3.5" /> {doc.error?.slice(0, 80) ?? "Failed"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="size-3" /> Processing…
              </span>
            )
          ) : (
            <>
              <span>{ROLE_LABEL[doc.role]}</span>
              <span>·</span>
              <span>{doc.kind === "text" ? "text" : `${doc.pageCount} ${doc.role === "slides" ? "slides" : "pages"}`}</span>
              {isDeck && explained > 0 && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-accent-ink">
                    <Sparkles className="size-3" /> {explained}/{doc.pageCount}
                  </span>
                </>
              )}
              {doc.role !== "slides" && !doc.hasText && <Badge tone="warn">no text found</Badge>}
              {homework?.summarized && <Badge tone="accent">summarized</Badge>}
              {homework && !homework.summarized && can.explain && <span className="text-accent-ink font-medium">open to summarize</span>}
              {exam && (exam.prepared ? <Badge tone="accent">ready to practise</Badge> : can.explain && <span className="text-accent-ink font-medium">open to practise</span>)}
              {solution && <span className="truncate" dir="auto">· solution: {solution.title}</span>}
              {solves && <span className="truncate" dir="auto">· solution of {solves.title}</span>}
            </>
          )}
        </div>
        {isDeck && ready && !compact && p && <ProgressBar className="mt-2 max-w-56" value={pct(p.viewed.length, doc.pageCount)} tone={p.viewed.length >= doc.pageCount ? "good" : "accent"} />}
      </div>
      {can.editCourse && <div onClick={(e) => e.stopPropagation()}>
        <Menu label={`File actions: ${doc.title}`} trigger={<span className="size-8 grid place-items-center rounded-lg text-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100 hover:bg-bg-2 cursor-pointer transition"><MoreHorizontal className="size-4" /></span>}>
          {(close) => (
            <>
              <MenuItem icon={<Pencil className="size-4" />} onClick={() => { close(); setTitle(doc.title); setEditing(true); }}>Rename</MenuItem>
              {at > 0 && <MenuItem icon={<ArrowUp className="size-4" />} onClick={() => { close(); reorder.mutate(at - 1); }}>Move up</MenuItem>}
              {at >= 0 && at < siblings.length - 1 && <MenuItem icon={<ArrowDown className="size-4" />} onClick={() => { close(); reorder.mutate(at + 1); }}>Move down</MenuItem>}
              {ROLE_ORDER.filter((r) => r !== doc.role).map((r) => {
                const RI = ROLE_ICON[r];
                return (
                  <MenuItem key={r} icon={<RI className="size-4" />} onClick={() => { close(); update.mutate({ role: r }); }}>
                    Mark as {ROLE_LABEL[r].toLowerCase()}
                  </MenuItem>
                );
              })}
              <div className="my-1 border-t border-line" />
              <div className="px-3 py-1 text-[11px] font-semibold text-muted uppercase tracking-wide">Move to</div>
              {doc.sectionId !== null && <MenuItem icon={<FolderInput className="size-4" />} onClick={() => { close(); update.mutate({ sectionId: null }); }}>Course material</MenuItem>}
              {data.course.sections.filter((s) => s.id !== doc.sectionId).slice(0, 12).map((s) => (
                <MenuItem key={s.id} icon={<FolderInput className="size-4" />} onClick={() => { close(); update.mutate({ sectionId: s.id }); }}>
                  <span className="truncate max-w-52" dir="auto">{s.title}</span>
                </MenuItem>
              ))}
              <div className="my-1 border-t border-line" />
              {can.upload && <MenuItem icon={<RefreshCw className="size-4" />} onClick={() => { close(); redo.mutate(); }}>Re-process file</MenuItem>}
              <MenuItem danger icon={<Trash2 className="size-4" />} onClick={() => { close(); if (confirm(`Delete "${doc.title}"?`)) del.mutate(); }}>Delete</MenuItem>
            </>
          )}
        </Menu>
      </div>}
    </div>
  );
}

function FileList({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (!files.length) return null;
  return (
    <ul className="mt-2 space-y-1">
      {files.map((f, i) => (
        <li key={i} className="flex items-center gap-2 text-sm rounded-lg bg-bg-2 px-3 py-1.5">
          <FileText className="size-4 text-muted" />
          <span className="truncate flex-1" dir="auto">{f.name}</span>
          <span className="text-xs text-muted">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
          <button className="text-muted hover:text-bad" onClick={() => onRemove(i)}>
            <Trash2 className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function NewSectionModal({ open, onClose, courseId, count }: { open: boolean; onClose: () => void; courseId: string; count: number }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<SectionKind>("lecture");
  const [slides, setSlides] = useState<File[]>([]);
  const [reading, setReading] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const placeholder = `${KIND_LABEL[kind]} ${count + 1}`;

  const reset = () => {
    setTitle("");
    setSlides([]);
    setReading([]);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const s = await api.addSection(courseId, title.trim() || placeholder, kind);
      const errors: string[] = [];
      if (slides.length) errors.push(...(await api.upload(courseId, slides, "slides", s.id)).errors.map((e) => `${e.name}: ${e.error}`));
      if (reading.length) errors.push(...(await api.upload(courseId, reading, "reading", s.id)).errors.map((e) => `${e.name}: ${e.error}`));
      if (errors.length) alert(errors.join("\n"));
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
      qc.invalidateQueries({ queryKey: keys.jobs });
      reset();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="New section"
      subtitle="One lecture, week or topic. Add its slides, and any written material that goes with it."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {slides.length + reading.length ? `Create & upload ${slides.length + reading.length} file${slides.length + reading.length > 1 ? "s" : ""}` : "Create section"}
          </Button>
        </>
      }
    >
      <div className="grid sm:grid-cols-[1fr_180px] gap-3 mb-5">
        <Field label="Title">
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder} dir="auto" />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={setKind} options={(Object.keys(KIND_LABEL) as SectionKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        </Field>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <div className="text-[13px] font-semibold text-ink-2 mb-1.5 flex items-center gap-1.5">
            <Presentation className="size-4 text-accent" /> Slides
          </div>
          <Dropzone accept={ACCEPT} title="Drop presentations" hint="PDF, PowerPoint, Keynote export, images" onFiles={(f) => setSlides((s) => [...s, ...f])} />
          <FileList files={slides} onRemove={(i) => setSlides((s) => s.filter((_, j) => j !== i))} />
        </div>
        <div>
          <div className="text-[13px] font-semibold text-ink-2 mb-1.5 flex items-center gap-1.5">
            <BookOpen className="size-4 text-accent" /> Written material <span className="font-normal text-muted">(optional)</span>
          </div>
          <Dropzone accept={ACCEPT} title="Book chapter, summary, notes" hint="Explanations will quote and cite these" onFiles={(f) => setReading((s) => [...s, ...f])} />
          <FileList files={reading} onRemove={(i) => setReading((s) => s.filter((_, j) => j !== i))} />
        </div>
      </div>
      <p className="text-xs text-muted mt-4">Tip: the whole course book belongs in "Course material" on the course page, so every section can use it.</p>
    </Modal>
  );
}

function AddFilesModal({ courseId, target, sections, onClose }: { courseId: string; target: { sectionId: string | null; role: DocRole }; sections: Section[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [role, setRole] = useState<DocRole>(target.role);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const section = sections.find((s) => s.id === target.sectionId);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Add to ${section?.title ?? "course material"}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!files.length}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.upload(courseId, files, role, target.sectionId);
                if (r.errors.length) alert(r.errors.map((e) => `${e.name}: ${e.error}`).join("\n"));
                qc.invalidateQueries({ queryKey: keys.course(courseId) });
                qc.invalidateQueries({ queryKey: keys.jobs });
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            Upload
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-5 gap-1.5 mb-4">
        {ROLE_ORDER.map((r) => {
          const RI = ROLE_ICON[r];
          return (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={cx("rounded-xl border p-2.5 text-center transition", role === r ? "border-accent bg-accent-soft text-accent-ink" : "border-line-2 text-muted hover:text-ink")}
            >
              <RI className="size-4 mx-auto mb-1" />
              <div className="text-[12px] font-semibold">{ROLE_LABEL[r]}</div>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted mb-3">{ROLE_HINT[role]}</p>
      <Dropzone accept={ACCEPT} title="Drop files or click to browse" onFiles={(f) => setFiles((s) => [...s, ...f])} />
      <FileList files={files} onRemove={(i) => setFiles((s) => s.filter((_, j) => j !== i))} />
    </Modal>
  );
}

function CourseSettingsModal({ open, onClose, data }: { open: boolean; onClose: () => void; data: CourseDetail }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const c = data.course;
  const [name, setName] = useState(c.name);
  const [code, setCode] = useState(c.code ?? "");
  const [details, setDetails] = useState(() => detailsOf(c));
  const [lang, setLang] = useState(c.explanationLanguage);
  const [hue, setHue] = useState(c.hue);
  useEffect(() => {
    if (open) {
      setName(c.name);
      setCode(c.code ?? "");
      setDetails(detailsOf(c));
      setLang(c.explanationLanguage);
      setHue(c.hue);
    }
  }, [open, c]);
  const save = useMutation({
    mutationFn: () => api.updateCourse(c.id, { name, code, ...details, tags: details.tags.split(","), explanationLanguage: lang, hue }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.course(c.id) });
      qc.invalidateQueries({ queryKey: keys.courses });
      onClose();
    },
  });
  const del = useMutation({ mutationFn: () => api.deleteCourse(c.id), onSuccess: () => { qc.invalidateQueries({ queryKey: keys.courses }); nav("/"); } });
  const hues = useMemo(() => [262, 300, 340, 20, 55, 145, 190, 225], []);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Course settings"
      footer={
        <>
          <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} onClick={() => confirm(`Delete "${c.name}" and everything in it?`) && del.mutate()}>
            Delete
          </Button>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} dir="auto" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course number"><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS 201" /></Field>
          <Field label="Explanations in" hint="New explanations use this. Older ones in another language get a Translate button in the reader.">
            <Select
              value={lang}
              onChange={setLang}
              options={LANGUAGES.map((l) => ({
                value: l,
                label:
                  l === "auto"
                    ? data.autoLanguage?.name
                      ? `Auto: ${data.autoLanguage.name} (${data.autoLanguage.from === "default" ? "your default" : "from the slides"})`
                      : "Auto (same language as the slides)"
                    : l,
              }))}
            />
          </Field>
        </div>
        <CourseDetailsFields value={details} onChange={setDetails} />
        <Field label="Color">
          <div className="flex gap-2">
            {hues.map((h) => (
              <button key={h} type="button" onClick={() => setHue(h)} className={cx("size-8 rounded-full transition-transform", hue === h ? "ring-2 ring-offset-2 ring-offset-surface ring-ink/40 scale-110" : "hover:scale-110")} style={{ background: `linear-gradient(135deg, oklch(0.62 0.15 ${h}), oklch(0.55 0.17 ${h + 40}))` }} />
            ))}
          </div>
        </Field>
        {(can.exportCourse || can.importCourse) && <ShareCourse courseId={c.id} />}
      </div>
    </Modal>
  );
}

type Details = { university: string; faculty: string; lecturer: string; term: string; tags: string; description: string };

const detailsOf = (c: CourseDetail["course"]): Details => ({
  university: c.university ?? "",
  faculty: c.faculty ?? "",
  lecturer: c.lecturer ?? "",
  term: c.term ?? "",
  tags: (c.tags ?? []).join(", "),
  description: c.description ?? "",
});

/** Where and when the course ran: shown on the course and carried in exported course files. */
function CourseDetailsFields({ value, onChange }: { value: Details; onChange: (d: Details) => void }) {
  const set = (k: keyof Details) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="University"><Input value={value.university} onChange={set("university")} placeholder="e.g. Tel Aviv University" dir="auto" /></Field>
      <Field label="Faculty or department"><Input value={value.faculty} onChange={set("faculty")} placeholder="e.g. Computer Science" dir="auto" /></Field>
      <Field label="Lecturer"><Input value={value.lecturer} onChange={set("lecturer")} dir="auto" /></Field>
      <Field label="Term"><Input value={value.term} onChange={set("term")} placeholder="e.g. Fall 2026" dir="auto" /></Field>
      <div className="col-span-2">
        <Field label="Tags" hint="Separated by commas, e.g. algorithms, year 2, exam prep.">
          <Input value={value.tags} onChange={set("tags")} dir="auto" />
        </Field>
      </div>
      <div className="col-span-2">
        <Field label="Description">
          <textarea value={value.description} onChange={set("description")} rows={2} dir="auto" className={cx(inputCls, "h-auto py-2 resize-y")} />
        </Field>
      </div>
    </div>
  );
}

/** Export the course to one file to give classmates, and add explanations a classmate shared. */
function ShareCourse({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"explanations" | "full">("explanations");
  const [chats, setChats] = useState(false);
  const [notes, setNotes] = useState(false);
  const add = useMutation({
    meta: { inlineError: true }, // shown next to the button, not as a toast
    mutationFn: (file: File) => api.importExplanations(courseId, file),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
      qc.invalidateQueries({ queryKey: ["explanation"] });
      qc.invalidateQueries({ queryKey: ["explained"] });
    },
  });
  const r = add.data;
  const copied = r?.matches.reduce((n, m) => n + m.copied, 0) ?? 0;
  return (
    <div className="rounded-2xl border border-line bg-surface-2 p-4 space-y-3">
      {can.exportCourse && <>
      <div>
        <div className="text-sm font-semibold">Share with classmates</div>
        <p className="text-[12.5px] text-muted mt-1">
          Saves one <b>.lshcourse</b> file. Your progress, flashcards and API keys are never included.
        </p>
      </div>
      <Segmented<"explanations" | "full">
        value={mode}
        onChange={setMode}
        options={[
          { value: "explanations", label: "Explanations only" },
          { value: "full", label: "Everything" },
        ]}
      />
      <p className="text-[12.5px] text-muted">
        {mode === "explanations"
          ? "The explanations and lecture overviews, without the slides or books: small, and it doesn't pass the lecturer's files around. Each explanation lands on the matching slide of your classmate's own copy, even if their deck has a slide more or less."
          : "The slides, books, explanations, overviews and dictionary: a complete copy of the course for someone who doesn't have the files."}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
          Include my notes
        </label>
        {mode === "full" && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={chats} onChange={(e) => setChats(e.target.checked)} />
            Include my Ask chats
          </label>
        )}
      </div>
      <a href={api.exportUrl(courseId, { chats: mode === "full" && chats, notes, explanationsOnly: mode === "explanations" })} download className="inline-block">
        <Button size="sm" icon={<Download className="size-4" />}>Export</Button>
      </a>
      </>}

      {can.importCourse && <div className="pt-3 border-t border-line">
        <div className="text-sm font-semibold">Add a classmate's explanations</div>
        <p className="text-[12.5px] text-muted mt-1">
          Open a course file someone shared: its explanations attach to the matching slides of your decks here, and to decks you add later. Your own explanations are never replaced.
        </p>
        <label className="inline-block mt-2">
          <input
            type="file"
            accept=".lshcourse"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) add.mutate(f);
              e.target.value = "";
            }}
          />
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-medium bg-surface border border-line-2 hover:bg-surface-2 shadow-card cursor-pointer">
            {add.isPending ? <Spinner className="size-4" /> : <Upload className="size-4" />} Open course file
          </span>
        </label>
        {add.error && <p className="text-[12.5px] text-bad mt-2">{(add.error as Error).message}</p>}
        {r && (
          <div className="text-[12.5px] mt-2 space-y-1">
            {r.matches.length ? (
              <>
                <p className="text-ink-2 font-medium">
                  Added {copied} explanation{copied === 1 ? "" : "s"} to {r.matches.length} deck{r.matches.length === 1 ? "" : "s"}:
                </p>
                <ul className="text-muted list-disc ms-5">
                  {r.matches.map((m) => (
                    <li key={m.docId} dir="auto">
                      {m.docTitle}: {m.matchedPages} matching slides{m.copied < m.matchedPages ? `, ${m.copied} new` : ""}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-muted">None of your decks match yet. The explanations are kept: they attach when you add the same slides.</p>
            )}
          </div>
        )}
      </div>}
    </div>
  );
}
