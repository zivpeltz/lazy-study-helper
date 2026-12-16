import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudDownload, Folder, Sparkles, ArrowRight, CheckCircle2, AlertCircle, RefreshCw, Plus, Trash2, FileText, Presentation, BookOpen, ClipboardList, GraduationCap, Ban } from "lucide-react";
import { api } from "../lib/api";
import { keys, useJob, useSettings } from "../lib/hooks";
import { KIND_LABEL, ROLE_LABEL, cx } from "../lib/util";
import { Button, Field, Input, ProgressBar, Select, Spinner, Badge } from "../components/ui";
import type { DocRole, DriveScan, ImportPlan, SectionKind } from "../../../shared/types";

type Step = "link" | "scanning" | "planning" | "review" | "uptodate" | "importing" | "done";
type PlanRole = DocRole | "skip";

const ROLE_OPTS: { value: PlanRole; label: string }[] = [
  ...(["slides", "reading", "homework", "exam", "other"] as DocRole[]).map((r) => ({ value: r as PlanRole, label: ROLE_LABEL[r] })),
  { value: "skip", label: "Skip" },
];
const ROLE_ICON: Record<PlanRole, typeof FileText> = { slides: Presentation, reading: BookOpen, homework: ClipboardList, exam: GraduationCap, other: FileText, skip: Ban };

export function DriveImport() {
  const [params] = useSearchParams();
  const intoCourse = params.get("courseId") ?? undefined;
  // "Check Drive" on a course page: read the course's saved folder straight away.
  const checkDrive = params.get("refresh") === "1";
  const nav = useNavigate();
  const qc = useQueryClient();
  const settings = useSettings().data;
  const courseQ = useQuery({ queryKey: keys.course(intoCourse ?? ""), queryFn: () => api.course(intoCourse!), enabled: Boolean(intoCourse) });

  const [step, setStep] = useState<Step>("link");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scanJobId, setScanJobId] = useState<string | null>(null);
  const [importJobId, setImportJobId] = useState<string | null>(null);
  const [scan, setScan] = useState<DriveScan | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(false);
  const savedUrl = courseQ.data?.course.source?.url;

  // Fill in the folder the course was imported from.
  useEffect(() => {
    if (savedUrl && !url) setUrl(savedUrl);
  }, [savedUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const scanJob = useJob(scanJobId);
  const importJob = useJob(importJobId);

  // Scan finished → ask for a plan.
  useEffect(() => {
    const j = scanJob.data;
    if (!j || step !== "scanning") return;
    if (j.status === "error") {
      setError(j.error ?? "Couldn't read that folder");
      setStep("link");
    } else if (j.status === "done") {
      const s = j.result as DriveScan;
      setScan(s);
      setStep("planning");
      api
        .drivePlan(s, intoCourse)
        .then((r) => {
          setPlan(r.plan);
          setRefresh(Boolean(r.refresh));
          qc.invalidateQueries({ queryKey: keys.course(intoCourse ?? "") });
          if (r.refresh && !r.plan.items.length) {
            setStep("uptodate");
            return;
          }
          setPlanNote(
            r.ai || !r.aiError
              ? r.plan.notes
              : r.refresh
                ? `${r.plan.notes} (AI placement unavailable: ${r.aiError}. Each file was put next to the file with the closest name.)`
                : `AI planning unavailable (${r.aiError}). Organised by folder instead.`,
          );
          setStep("review");
        })
        .catch((e) => {
          setError(e.message);
          setStep("link");
        });
    }
  }, [scanJob.data, step]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const j = importJob.data;
    if (j && j.status !== "running" && step === "importing") {
      setStep("done");
      qc.invalidateQueries({ queryKey: keys.courses });
    }
  }, [importJob.data, step, qc]);

  const start = async (link = url) => {
    setError(null);
    try {
      const j = await api.driveScan(link);
      setScanJobId(j.id);
      setStep("scanning");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Opened with "Check Drive": start reading the saved folder right away.
  const [autoStarted, setAutoStarted] = useState(false);
  useEffect(() => {
    if (checkDrive && savedUrl && !autoStarted && step === "link") {
      setAutoStarted(true);
      start(savedUrl);
    }
  }, [checkDrive, savedUrl, autoStarted, step]); // eslint-disable-line react-hooks/exhaustive-deps

  const runImport = async () => {
    if (!scan || !plan) return;
    const j = await api.driveImport(scan, plan, intoCourse);
    setImportJobId(j.id);
    setStep("importing");
  };

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-2">
        <div className="size-11 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">
          <CloudDownload className="size-6" />
        </div>
        <h1 className="font-display text-4xl font-semibold tracking-tight">{checkDrive ? "Check Drive for new files" : "Import from Google Drive"}</h1>
      </div>
      <p className="text-muted mb-8">
        {intoCourse && courseQ.data ? (
          <>Adding to <b className="text-ink-2" dir="auto">{courseQ.data.course.name}</b>. </>
        ) : null}
        {checkDrive
          ? "Reads the course's Google Drive folder and lists the files that aren't in the course yet."
          : "Paste the link to the course's shared folder. The AI looks at the whole folder tree and figures out which files are lectures, readings and homework, and which belong together."}
      </p>

      <Stepper step={step} />

      {(step === "link" || step === "scanning") && (
        <div className="rounded-3xl bg-surface border border-line shadow-card p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (url.trim()) start();
            }}
            className="flex gap-2"
          >
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" disabled={step === "scanning"} />
            <Button variant="primary" type="submit" loading={step === "scanning"} disabled={!url.trim()} icon={<ArrowRight className="size-4" />}>
              Read folder
            </Button>
          </form>
          {step === "scanning" && <div className="mt-4 text-sm text-muted flex items-center gap-2"><Spinner className="size-4" /> {scanJob.data?.message ?? "Reading folder…"}</div>}
          {error && <div className="mt-4 text-sm text-bad flex items-start gap-2"><AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}</div>}
          <ul className="mt-5 text-[13px] text-muted space-y-1 list-disc pl-5">
            <li>The folder must be shared as <b>Anyone with the link can view</b>.</li>
            <li>PDF, PowerPoint, Word, Google Slides and Google Docs are imported (Google files are exported as PDF).</li>
            {!settings?.aiReady && <li className="text-[oklch(0.55_0.13_75)] dark:text-warn">Without AI connected, files are organised by folder name instead of by AI.</li>}
          </ul>
        </div>
      )}

      {step === "planning" && (
        <div className="rounded-3xl bg-surface border border-line shadow-card p-10 text-center">
          <Sparkles className="size-8 text-accent mx-auto animate-pulse" />
          <h3 className="font-display text-xl font-semibold mt-3">Organising {scan?.files.filter((f) => f.importable).length} files…</h3>
          <p className="text-sm text-muted mt-1">Working out the lectures, tutorials and what each file is.</p>
        </div>
      )}

      {step === "review" && scan && plan && (
        <Review scan={scan} plan={plan} setPlan={setPlan} note={planNote} intoCourse={Boolean(intoCourse)} refresh={refresh} onImport={runImport} />
      )}

      {step === "uptodate" && scan && (
        <div className="rounded-3xl bg-surface border border-line shadow-card p-10 text-center">
          <CheckCircle2 className="size-10 text-good mx-auto" />
          <h3 className="font-display text-2xl font-semibold mt-3">Everything's already here</h3>
          <p className="text-sm text-muted mt-1">
            All {scan.files.filter((f) => f.importable).length} files in the Drive folder are in this course. Check again when new lectures are posted.
          </p>
          <div className="flex justify-center gap-2 mt-6">
            <Button icon={<RefreshCw className="size-4" />} onClick={() => start()}>Check again</Button>
            <Button variant="primary" onClick={() => nav(`/c/${intoCourse}`)}>Back to course <ArrowRight className="size-4" /></Button>
          </div>
        </div>
      )}

      {(step === "importing" || step === "done") && importJob.data && (
        <div className="rounded-3xl bg-surface border border-line shadow-card p-8">
          {step === "importing" ? (
            <>
              <div className="flex items-center gap-3">
                <Spinner />
                <h3 className="font-semibold text-lg">Importing…</h3>
              </div>
              <p className="text-sm text-muted mt-2">{importJob.data.message}</p>
              <ProgressBar className="mt-4" value={importJob.data.total ? (importJob.data.done / importJob.data.total) * 100 : 5} />
              <p className="text-xs text-muted mt-3">You can leave this page: it keeps going in the background.</p>
            </>
          ) : importJob.data.status === "done" ? (
            <div className="text-center">
              <CheckCircle2 className="size-10 text-good mx-auto" />
              <h3 className="font-display text-2xl font-semibold mt-3">{importJob.data.message}</h3>
              {(importJob.data.result as { failed?: { name: string; error: string }[] })?.failed?.length ? (
                <ul className="text-sm text-left max-w-lg mx-auto mt-4 space-y-1">
                  {(importJob.data.result as { failed: { name: string; error: string }[] }).failed.map((f) => (
                    <li key={f.name} className="text-bad"><b>{f.name}</b>: {f.error}</li>
                  ))}
                </ul>
              ) : null}
              <Button variant="primary" className="mt-6" onClick={() => nav(`/c/${(importJob.data!.result as { courseId: string }).courseId}`)}>
                Open course <ArrowRight className="size-4" />
              </Button>
            </div>
          ) : (
            <div className="text-center">
              <AlertCircle className="size-10 text-bad mx-auto" />
              <h3 className="font-semibold text-lg mt-3">Import stopped</h3>
              <p className="text-sm text-muted mt-1">{importJob.data.error ?? importJob.data.message}</p>
              <Link to="/"><Button className="mt-5">Back to courses</Button></Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Stepper({ step }: { step: Step }) {
  const steps = [
    { id: "link", label: "Folder link" },
    { id: "review", label: "Review plan" },
    { id: "importing", label: "Import" },
  ];
  const idx = step === "link" || step === "scanning" ? 0 : step === "planning" || step === "review" || step === "uptodate" ? 1 : 2;
  return (
    <div className="flex items-center gap-3 mb-6">
      {steps.map((s, i) => (
        <div key={s.id} className="flex items-center gap-3">
          <div className={cx("flex items-center gap-2 text-sm font-medium", i <= idx ? "text-ink" : "text-muted")}>
            <span className={cx("size-6 rounded-full grid place-items-center text-xs font-bold", i < idx ? "bg-good text-white" : i === idx ? "bg-accent text-white" : "bg-bg-2 text-muted")}>
              {i < idx ? "✓" : i + 1}
            </span>
            {s.label}
          </div>
          {i < steps.length - 1 && <div className="w-10 h-px bg-line-2" />}
        </div>
      ))}
    </div>
  );
}

function Review({
  scan,
  plan,
  setPlan,
  note,
  intoCourse,
  refresh = false,
  onImport,
}: {
  scan: DriveScan;
  plan: ImportPlan;
  setPlan: (p: ImportPlan) => void;
  note: string | null;
  intoCourse: boolean;
  /** Only new files: the course's existing sections are listed but not editable. */
  refresh?: boolean;
  onImport: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const it of plan.items) c[it.role] = (c[it.role] ?? 0) + 1;
    return c;
  }, [plan.items]);
  const setItem = (fileId: string, patch: Partial<ImportPlan["items"][number]>) =>
    setPlan({ ...plan, items: plan.items.map((it) => (it.fileId === fileId ? { ...it, ...patch } : it)) });
  const groups: { index: number; title: string }[] = [{ index: -1, title: "Course-wide material" }, ...plan.sections.map((s, i) => ({ index: i, title: s.title }))];
  const sectionOpts = groups.map((g) => ({ value: String(g.index), label: g.index === -1 ? "Course-wide" : `${g.index + 1}. ${g.title}` }));
  const importing = plan.items.filter((i) => i.role !== "skip").length;

  return (
    <div className="space-y-5">
      {note && (
        <div className="rounded-2xl bg-accent-soft/60 border border-[var(--accent-line)]/30 px-4 py-3 text-sm flex gap-2.5">
          <Sparkles className="size-4 text-accent-ink shrink-0 mt-0.5" />
          <span className="text-ink-2">{note}</span>
        </div>
      )}
      <div className="rounded-3xl bg-surface border border-line shadow-card p-5 flex flex-wrap items-end gap-4">
        {!intoCourse && (
          <div className="flex-1 min-w-64">
            <Field label="Course name">
              <Input value={plan.courseName} onChange={(e) => setPlan({ ...plan, courseName: e.target.value })} dir="auto" />
            </Field>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(counts).map(([r, n]) => (
            <Badge key={r} tone={r === "skip" ? "neutral" : "accent"}>
              {n} {r === "skip" ? "skipped" : ROLE_LABEL[r as DocRole].toLowerCase()}
            </Badge>
          ))}
        </div>
      </div>

      {groups.map((g) => {
        const items = plan.items.filter((it) => it.section === g.index);
        const sec = g.index >= 0 ? plan.sections[g.index] : null;
        // Empty course-wide group, or (when adding new files) an existing section getting none.
        if (!items.length && (g.index === -1 || (refresh && sec?.id))) return null;
        return (
          <div key={g.index} className="rounded-3xl bg-surface border border-line shadow-card">
            <div className="flex items-center gap-3 px-5 pt-4 pb-2">
              <div className="size-8 rounded-lg grid place-items-center bg-accent-soft text-accent-ink text-sm font-display font-semibold shrink-0">
                {g.index === -1 ? <Folder className="size-4" /> : g.index + 1}
              </div>
              {sec?.id ? (
                <>
                  <h3 className="font-semibold flex-1 min-w-0 truncate" dir="auto">{sec.title}</h3>
                  <Badge>In the course</Badge>
                </>
              ) : sec ? (
                <>
                  <Input
                    className="h-9 font-semibold"
                    value={sec.title}
                    dir="auto"
                    onChange={(e) => setPlan({ ...plan, sections: plan.sections.map((s, i) => (i === g.index ? { ...s, title: e.target.value } : s)) })}
                  />
                  <div className="w-36 shrink-0">
                  <Select
                    className="h-9"
                    value={sec.kind}
                    onChange={(v) => setPlan({ ...plan, sections: plan.sections.map((s, i) => (i === g.index ? { ...s, kind: v as SectionKind } : s)) })}
                    options={(Object.keys(KIND_LABEL) as SectionKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                  />
                  </div>
                  <button
                    title="Remove section (files become course-wide)"
                    className="size-9 grid place-items-center rounded-xl text-muted hover:text-bad hover:bg-bad/10 shrink-0"
                    onClick={() =>
                      setPlan({
                        ...plan,
                        sections: plan.sections.filter((_, i) => i !== g.index),
                        items: plan.items.map((it) => ({ ...it, section: it.section === g.index ? -1 : it.section > g.index ? it.section - 1 : it.section })),
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </button>
                </>
              ) : (
                <h3 className="font-semibold">{g.title}</h3>
              )}
            </div>
            <div className="px-3 pb-3">
              {items.length === 0 && <div className="text-sm text-muted px-3 py-2">No files. Move files here with the section menus.</div>}
              {items.map((it) => {
                const Icon = ROLE_ICON[it.role];
                return (
                  <div key={it.fileId} className={cx("flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-2", it.role === "skip" && "opacity-50")}>
                    <Icon className="size-4 text-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] truncate" dir="auto">{it.name}</div>
                      {it.path && <div className="text-[11.5px] text-muted truncate" dir="auto">{it.path}</div>}
                    </div>
                    <div className="w-32 shrink-0">
                      <Select className="h-8 text-[13px]" value={it.role} onChange={(v) => setItem(it.fileId, { role: v as PlanRole })} options={ROLE_OPTS} />
                    </div>
                    <div className="w-52 shrink-0">
                      <Select className="h-8 text-[13px]" value={String(it.section)} onChange={(v) => setItem(it.fileId, { section: Number(v) })} options={sectionOpts} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="flex items-center justify-between gap-3 sticky bottom-4 rounded-2xl bg-surface/90 backdrop-blur-xl border border-line shadow-pop px-4 py-3">
        <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPlan({ ...plan, sections: [...plan.sections, { title: `Section ${plan.sections.length + 1}`, kind: "lecture" }] })}>
          Add section
        </Button>
        <div className="text-sm text-muted ml-auto">
          {refresh ? `${plan.items.length} new of ${scan.files.filter((f) => f.importable).length} in the folder` : `${scan.files.filter((f) => f.importable).length} files found`} · {importing} to import
        </div>
        <Button variant="primary" loading={busy} disabled={!importing} onClick={() => { setBusy(true); onImport(); }} icon={<CloudDownload className="size-4" />}>
          Import {importing} files
        </Button>
      </div>
    </div>
  );
}
