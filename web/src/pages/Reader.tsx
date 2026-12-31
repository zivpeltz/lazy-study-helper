import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  MessageCircle,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  Crosshair,
  Wand2,
  Zap,
  Check,
  RotateCw,
  BookA,
  NotebookPen,
  MoreHorizontal,
  ClipboardList,
} from "lucide-react";
import { api, can, type ExplainedList } from "../lib/api";
import { keys, useJobs, useLocalStorage, useSettings, useWindowSize } from "../lib/hooks";
import { cx, hueStyle, money, pct } from "../lib/util";
import { Button, IconButton, Kbd, Menu, MenuItem, Modal, PageImage, ProgressBar, Spinner, EmptyState } from "../components/ui";
import { UsageMeter, usageKey } from "../components/UsageMeter";
import { GlossaryList, GlossaryProvider, useGlossaryCtx } from "../components/glossary";
import { JobsTray, ThemeMenuItem, ThemeToggle } from "../components/Shell";
import { SlideStage } from "../components/reader/SlideStage";
import { ExplainPanel } from "../components/reader/ExplainPanel";
import { ChatPanel } from "../components/reader/ChatPanel";
import { OverviewPanel } from "../components/reader/OverviewPanel";
import { NotesPanel } from "../components/reader/NotesPanel";
import { MaterialViewer, type MaterialTarget } from "../components/reader/MaterialViewer";
import { HomeworkPage } from "./Homework";
import { ExamPage } from "./Exam";
import { solutionOwners } from "../../../shared/study/homework";
import type { DocRecord, SlideExplanation } from "../../../shared/types";

type Tab = "explain" | "ask" | "notes" | "overview" | "terms";

/** How long a slide must stay open before it (and the next few) are explained automatically. */
const AUTO_EXPLAIN_DWELL_MS = 1500;

/** Generates explanations on demand, with de-duplication and per-page error tracking. */
function useExplainer(courseId: string, docId: string) {
  const qc = useQueryClient();
  const [generating, setGenerating] = useState<Set<number>>(new Set());
  const [errors, setErrors] = useState<Map<number, string>>(new Map());
  const inflight = useRef(new Set<number>());

  const request = useCallback(
    async (page: number, force = false) => {
      if (inflight.current.has(page)) return;
      inflight.current.add(page);
      setGenerating((s) => new Set(s).add(page));
      setErrors((m) => {
        const n = new Map(m);
        n.delete(page);
        return n;
      });
      try {
        const e = await api.explain(courseId, docId, page, force);
        qc.setQueryData(keys.explanation(courseId, docId, page), e);
        qc.invalidateQueries({ queryKey: keys.explained(courseId, docId) });
        if (page === 1 || force) qc.invalidateQueries({ queryKey: keys.overview(courseId, docId) });
        qc.invalidateQueries({ queryKey: usageKey });
        qc.invalidateQueries({ queryKey: keys.glossary(courseId) });
      } catch (err) {
        setErrors((m) => new Map(m).set(page, err instanceof Error ? err.message : String(err)));
      } finally {
        inflight.current.delete(page);
        setGenerating((s) => {
          const n = new Set(s);
          n.delete(page);
          return n;
        });
      }
    },
    [courseId, docId, qc],
  );
  return { generating, errors, request };
}

// Rough per-slide price before we have real numbers (input ~ image + text, output incl. thinking).
function estimatePerSlide(model: string, detail: string): number {
  const [pin, pout] = model.includes("haiku-5")
    ? [0.1, 0.5]
    : model.includes("sonnet")
      ? [2, 10]
      : model.includes("fable")
        ? [8, 40]
        : model.includes("opus-5-5")
          ? [4, 20]
          : [5, 25];
  const inTok = (detail === "high" ? 4800 : 1600) + 2800;
  return (inTok * pin + 1800 * pout) / 1e6;
}

export function Reader() {
  const { courseId = "", docId = "" } = useParams();
  const [params] = useSearchParams();
  // Homework opens on its summary and an exam on its practice board; a link to a page of it (?p=) opens the file itself. Decided
  // here, so the slide reader's keys and progress tracking never run on the summary.
  const detail = useQuery({ queryKey: keys.course(courseId), queryFn: () => api.course(courseId) }).data;
  const doc = detail?.docs.find((d) => d.id === docId);
  if (detail && doc && (doc.role === "homework" || doc.role === "exam") && doc.status === "ready" && !params.has("p") && !solutionOwners(detail.docs).has(docId)) {
    const Page = doc.role === "exam" ? ExamPage : HomeworkPage;
    return <Page key={docId} detail={detail} doc={doc} />;
  }
  return (
    <GlossaryProvider courseId={courseId}>
      <ReaderInner />
    </GlossaryProvider>
  );
}

/** Below this window width the reader stacks the slide over the panel. */
const NARROW = 1000;
/** The thumbnail column's width. */
const RAIL_W = 168;

function ReaderInner() {
  const { courseId = "", docId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const settings = useSettings().data;
  const hasKey = can.explain && Boolean(settings?.aiReady);
  useJobs();

  const docQ = useQuery({ queryKey: keys.doc(courseId, docId), queryFn: () => api.doc(courseId, docId) });
  const courseQ = useQuery({ queryKey: keys.course(courseId), queryFn: () => api.course(courseId) });
  const listQ = useQuery({
    queryKey: keys.explained(courseId, docId),
    queryFn: () => api.explained(courseId, docId),
    refetchInterval: (q) => ((q.state.data as ExplainedList | undefined)?.job?.status === "running" ? 2000 : false),
  });

  const doc = docQ.data?.doc;
  const pageCount = doc?.pageCount ?? 0;
  const page = Math.min(Math.max(1, Number(params.get("p")) || 1), Math.max(1, pageCount));
  const go = useCallback(
    (n: number) => {
      if (!pageCount) return;
      const p = Math.min(Math.max(1, n), pageCount);
      setParams({ p: String(p) }, { replace: true });
    },
    [pageCount, setParams],
  );

  const [savedTab, setTab] = useLocalStorage<Tab>("lsh-tab", "explain");
  const tab = savedTab === "ask" && !can.ask ? "explain" : savedTab;
  const [railOpen, setRailOpen] = useLocalStorage("lsh-rail", true);
  const [autoExplain, setAutoExplain] = useLocalStorage("lsh-auto", true);
  const [showPointers, setShowPointers] = useLocalStorage("lsh-pointers", true);
  const [panelW, setPanelW] = useLocalStorage("lsh-panel-w", 460);
  // Below NARROW px wide (iPad portrait, Split View, a narrow window) the slide sits on top at full
  // width and the panel below it; the thumbnails become a drawer that starts closed.
  const win = useWindowSize();
  const narrow = win.w < NARROW;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [material, setMaterial] = useState<MaterialTarget | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const active = hover ?? pinned;

  const { generating, errors, request } = useExplainer(courseId, docId);

  const expQ = useQuery({
    queryKey: keys.explanation(courseId, docId, page),
    queryFn: () => api.explanation(courseId, docId, page),
    enabled: Boolean(doc),
  });

  const explainedPages = useMemo(() => new Map((listQ.data?.items ?? []).map((i) => [i.page, i])), [listQ.data]);
  const deckJob = listQ.data?.job;

  // A background "explain all" may finish the slide you're looking at.
  useEffect(() => {
    if (explainedPages.has(page) && expQ.data === null && !expQ.isFetching) expQ.refetch();
  }, [explainedPages, page, expQ]);

  // Reset pointer state on page change; record progress.
  useEffect(() => {
    setHover(null);
    setPinned(null);
    if (!doc?.pageCount) return;
    const t = setTimeout(() => {
      api.markViewed(courseId, docId, page).then(() => qc.invalidateQueries({ queryKey: keys.course(courseId) }), () => {});
    }, 700);
    return () => clearTimeout(t);
  }, [page, doc, courseId, docId, qc]);

  // Auto-explain this slide and prefetch the next few, once the student stays on it: flicking
  // through a deck shouldn't explain (and pay for) every slide passed on the way.
  useEffect(() => {
    if (!doc || !hasKey || !autoExplain || !listQ.data || doc.role !== "slides") return;
    const ahead = settings?.prefetchAhead ?? 2;
    const t = setTimeout(() => {
      for (let p = page; p <= Math.min(pageCount, page + ahead); p++) {
        if (!explainedPages.has(p) && !generating.has(p) && !errors.has(p)) request(p);
      }
    }, AUTO_EXPLAIN_DWELL_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, doc?.id, hasKey, autoExplain, listQ.data]);

  // Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("[role=dialog], .fixed.inset-0.z-50")) return;
      // Space and Enter press a focused button or link: they don't turn the page.
      if ((e.key === " " || e.key === "Enter") && t.closest("button, a, [role=button], [role=tab], [role=menuitem]")) return;
      if (e.key === "ArrowRight" || e.key === "j" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        go(page + 1);
      } else if (e.key === "ArrowLeft" || e.key === "k" || e.key === "PageUp") {
        e.preventDefault();
        go(page - 1);
      } else if (e.key === "Home") go(1);
      else if (e.key === "End") go(pageCount);
      else if (e.key === "e" && can.explain) request(page);
      else if (e.key === "p") setShowPointers(!showPointers);
      else if (e.key === "a" && can.ask) setTab("ask");
      else if (e.key === "o") setTab("overview");
      else if (e.key === "x") setTab("explain");
      else if (e.key === "t") setTab("terms");
      else if (e.key === "n") setTab("notes");
      else if (/^[1-9]$/.test(e.key)) setPinned((cur) => (cur === Number(e.key) ? null : Number(e.key)));
      else if (e.key === "Escape") setPinned(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, page, pageCount, request, showPointers, setShowPointers, setTab]);

  const onPointer = useCallback((n: number | null, pin?: boolean) => {
    if (pin) {
      setPinned((cur) => (cur === n ? null : n));
      setTab("explain");
    } else setHover(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resizable panel
  // Pointer events, so a finger or a pen drags it as well as a mouse. The handle captures the
  // pointer, so the drag continues when it leaves the handle.
  const dragging = useRef(false);
  const dragHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      dragging.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      document.body.style.cursor = "col-resize";
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragging.current) setPanelW(Math.min(760, Math.max(340, window.innerWidth - e.clientX)));
    },
    onPointerUp: () => {
      dragging.current = false;
      document.body.style.cursor = "";
    },
  };

  if (docQ.isLoading || courseQ.isLoading) return <div className="h-full grid place-items-center"><Spinner /></div>;
  if (!doc || !courseQ.data) return <EmptyState mascot="confused" title="Document not found" action={<Link to={`/c/${courseId}`}><Button>Back to course</Button></Link>} />;

  const course = courseQ.data.course;
  const section = course.sections.find((s) => s.id === doc.sectionId);
  const hasMaterial = courseQ.data.docs.some((d) => d.role !== "slides" && d.status === "ready" && d.hasText);

  if (doc.status !== "ready") {
    return (
      <div style={hueStyle(course.hue)} className="h-full grid place-items-center">
        <div className="text-center">
          <Spinner className="size-7 mx-auto" />
          <p className="mt-3 text-muted">{doc.status === "error" ? doc.error : "Still processing this file…"}</p>
          <Link to={`/c/${courseId}`} className="text-accent-ink text-sm mt-2 inline-block">Back to course</Link>
        </div>
      </div>
    );
  }

  if (doc.role !== "slides" || doc.kind !== "pdf") return <DocumentView courseId={courseId} docId={docId} courseHue={course.hue} courseName={course.name} courseDocs={courseQ.data.docs} />;

  const info = docQ.data!.pages[page - 1];
  const aspect = info ? info.width / info.height : (doc.aspect ?? 16 / 9);
  const exp = expQ.data as SlideExplanation | null | undefined;
  const explainedCount = listQ.data?.stats.explained ?? 0;
  const remaining = pageCount - explainedCount;
  const perSlide = listQ.data?.stats.avgCost ?? estimatePerSlide(settings?.model ?? "", settings?.imageDetail ?? "standard");
  const viewed = new Set(docQ.data!.progress?.viewed ?? []);

  const thumbs = Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => {
    const ex = explainedPages.get(n);
    return (
      <Thumb
        key={n}
        n={n}
        active={n === page}
        courseId={courseId}
        docId={docId}
        aspect={aspect}
        explained={Boolean(ex)}
        skippable={ex?.importance === "skippable"}
        generating={generating.has(n)}
        viewed={viewed.has(n)}
        onClick={() => {
          go(n);
          setDrawerOpen(false);
        }}
      />
    );
  });
  const rail = railOpen && !narrow;
  const stagePad = narrow ? 12 : win.w < 1280 ? 20 : 32;
  // Narrow: the stage is as tall as a full-width slide needs, up to 60% of the window.
  const stageH = Math.min((win.w - 2 * stagePad) / aspect + 2 * stagePad, win.h * 0.6);
  // Wide: the saved panel width, capped so the slide keeps at least half the window.
  const panelWidth = Math.max(320, Math.min(panelW, win.w - (rail ? RAIL_W : 0) - 2 * stagePad - win.w / 2));

  return (
    <div style={hueStyle(course.hue)} className="h-full flex flex-col bg-bg">
      {/* Top bar */}
      <header className={cx("relative z-30 h-14 shrink-0 flex items-center px-3 border-b border-line bg-surface/80 backdrop-blur-xl", narrow ? "gap-1.5" : "gap-3")}>
        <Link to={`/c/${courseId}`} className="size-9 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2" title="Back to course">
          <ArrowLeft className="size-[18px]" />
        </Link>
        {narrow ? (
          <IconButton label="Show slides" onClick={() => setDrawerOpen(true)}>
            <PanelLeftOpen className="size-[18px]" />
          </IconButton>
        ) : (
          <IconButton label={railOpen ? "Hide slides" : "Show slides"} onClick={() => setRailOpen(!railOpen)}>
            {railOpen ? <PanelLeftClose className="size-[18px]" /> : <PanelLeftOpen className="size-[18px]" />}
          </IconButton>
        )}
        <div className="min-w-0 leading-tight">
          <div className="text-[11.5px] text-muted truncate" dir="auto">
            {course.name}
            {section ? ` · ${section.title}` : ""}
          </div>
          <div className="text-[14.5px] font-semibold truncate" dir="auto">{doc.title}</div>
        </div>

        <div className={cx("ml-auto shrink-0 flex items-center", narrow ? "gap-1" : "gap-2")}>
          {!can.explain ? null : deckJob?.status === "running" ? (
            <div className="flex items-center gap-2.5 h-9 pl-3 pr-2 rounded-xl bg-accent-soft text-accent-ink text-[13px] font-medium">
              <Sparkles className="size-4 animate-pulse" />
              <span className="tabular-nums">{narrow ? `${deckJob.done}/${deckJob.total}` : deckJob.message}</span>
              {!narrow && <ProgressBar className="w-20" value={pct(deckJob.done, deckJob.total)} />}
              <button className="text-[11px] opacity-70 hover:opacity-100 px-1" onClick={() => api.cancelJob(deckJob.id).then(() => listQ.refetch())}>
                Stop
              </button>
            </div>
          ) : remaining > 0 ? (
            <Button size="sm" variant="soft" icon={<Wand2 className="size-4" />} disabled={!hasKey} onClick={() => setConfirmAll(true)} title={narrow ? `Explain all (${remaining})` : undefined}>
              {narrow ? <span className="font-normal">{remaining}</span> : <>Explain all <span className="opacity-70 font-normal">({remaining})</span></>}
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-good font-medium px-2" title="All explained">
              <Check className="size-4" /> {!narrow && "All explained"}
            </span>
          )}
          {narrow ? (
            <>
              <UsageMeter compact />
              <JobsTray />
              <Menu label="More" trigger={<span className="size-9 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2 cursor-pointer"><MoreHorizontal className="size-[18px]" /></span>}>
                {(close) => (
                  <>
                    {can.explain && (
                      <MenuItem icon={<Zap className={cx("size-4", autoExplain && hasKey && "fill-current text-accent-ink")} />} onClick={() => (close(), setAutoExplain(!autoExplain))}>
                        {autoExplain ? "Auto explain: on" : "Auto explain: off"}
                      </MenuItem>
                    )}
                    <MenuItem icon={<Crosshair className="size-4" />} onClick={() => (close(), setShowPointers(!showPointers))}>
                      {showPointers ? "Hide pointers" : "Show pointers"}
                    </MenuItem>
                    <MenuItem icon={<RotateCw className="size-4" />} onClick={() => (close(), window.location.reload())}>
                      Reload
                    </MenuItem>
                    <ThemeMenuItem close={close} />
                  </>
                )}
              </Menu>
            </>
          ) : (
            <>
          {can.explain && <button
            onClick={() => setAutoExplain(!autoExplain)}
            title="Explain slides automatically as you read (and a few ahead)"
            className={cx(
              "h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12.5px] font-medium transition",
              autoExplain && hasKey ? "text-accent-ink bg-accent-soft/60" : "text-muted hover:bg-bg-2",
            )}
          >
            <Zap className={cx("size-4", autoExplain && hasKey && "fill-current")} /> Auto
          </button>}
          <IconButton label={showPointers ? "Hide pointers (P)" : "Show pointers (P)"} onClick={() => setShowPointers(!showPointers)} className={showPointers ? "text-accent-ink" : ""}>
            <Crosshair className="size-[18px]" />
          </IconButton>
          <UsageMeter compact />
          <JobsTray />
          <IconButton label="Reload (fixes images that didn't load)" onClick={() => window.location.reload()}>
            <RotateCw className="size-[17px]" />
          </IconButton>
          <ThemeToggle />
            </>
          )}
        </div>
      </header>
      <DeckProgress page={page} total={pageCount} viewed={viewed.size} explained={explainedPages.size} />

      <div className={cx("flex-1 flex min-h-0", narrow && "flex-col")}>
        {/* Thumbnails: a column beside the slide, or a drawer on narrow screens */}
        {rail && (
          <nav className="shrink-0 border-r border-line overflow-y-auto py-3 px-3 space-y-2.5 bg-bg-2/40" style={{ width: RAIL_W }}>
            {thumbs}
          </nav>
        )}
        {narrow && drawerOpen && (
          <div className="fixed inset-0 z-40">
            <div className="absolute inset-0 bg-[oklch(0.15_0.02_265/0.45)] animate-[rise_.15s_both]" onClick={() => setDrawerOpen(false)} />
            <nav aria-label="Slides" className="absolute inset-y-0 left-0 overflow-y-auto py-3 px-3 space-y-2.5 bg-surface border-r border-line shadow-pop" style={{ width: Math.min(220, win.w * 0.7) }}>
              {thumbs}
            </nav>
          </div>
        )}

        {/* Stage */}
        <main className={cx("min-w-0 flex flex-col", narrow ? "shrink-0" : "flex-1")} style={narrow ? { height: stageH + 56 } : undefined}>
          <div className="flex-1 min-h-0" style={{ padding: stagePad }}>
            <SlideStage
              courseId={courseId}
              docId={docId}
              page={page}
              aspect={aspect}
              pointers={exp?.pointers ?? []}
              active={active}
              showPointers={showPointers}
              onPointer={onPointer}
              onSwipe={(step) => go(page + step)}
            />
          </div>
          <div className="shrink-0 h-14 flex items-center justify-center gap-3 border-t border-line/60">
            <IconButton label="Previous (←)" disabled={page <= 1} onClick={() => go(page - 1)}>
              <ChevronLeft className="size-5" />
            </IconButton>
            <div className="flex items-center gap-1.5 text-sm tabular-nums">
              <input
                className="w-12 h-8 text-center rounded-lg bg-surface border border-line-2 outline-none focus:border-accent"
                value={page}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n) go(n);
                }}
              />
              <span className="text-muted">/ {pageCount}</span>
            </div>
            <IconButton label="Next (→)" disabled={page >= pageCount} onClick={() => go(page + 1)}>
              <ChevronRight className="size-5" />
            </IconButton>
            <div className="hidden xl:flex items-center gap-3 ml-6 text-[11.5px] text-muted">
              <span className="flex items-center gap-1"><Kbd>←</Kbd><Kbd>→</Kbd> navigate</span>
              {can.explain && <span className="flex items-center gap-1"><Kbd>E</Kbd> explain</span>}
              <span className="flex items-center gap-1"><Kbd>1</Kbd>–<Kbd>5</Kbd> pointers</span>
              {can.ask && <span className="flex items-center gap-1"><Kbd>A</Kbd> ask</span>}
              <span className="flex items-center gap-1"><Kbd>N</Kbd> note</span>
            </div>
          </div>
        </main>

        {/* Side panel */}
        <aside
          className={cx("relative bg-surface flex flex-col", narrow ? "flex-1 min-h-0 border-t border-line" : "shrink-0 border-l border-line")}
          style={narrow ? undefined : { width: panelWidth }}
        >
          {!narrow && (
            // 24 px to grab, drawn as the same 8 px strip as before.
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize panel"
              className="group absolute -left-3 top-0 bottom-0 w-6 cursor-col-resize z-10 touch-none"
              {...dragHandlers}
              onPointerCancel={dragHandlers.onPointerUp}
            >
              <div className="absolute inset-y-0 left-2 w-2 group-hover:bg-accent/20 transition" />
            </div>
          )}
          <div className="shrink-0 flex items-center gap-1 p-2 border-b border-line">
            {(
              [
                ["explain", "Explain", Sparkles],
                ["ask", "Ask", MessageCircle],
                ["notes", "Notes", NotebookPen],
                ["overview", "Lecture", Compass],
                ["terms", "Terms", BookA],
              ] as const
            ).filter(([id]) => id !== "ask" || can.ask).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={cx(
                  "flex-1 h-9 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-semibold transition",
                  tab === id ? "bg-accent-soft text-accent-ink" : "text-muted hover:text-ink hover:bg-bg-2",
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
          <div className="flex-1 min-h-0">
            {tab === "explain" && (
              <ExplainPanel
                courseId={courseId}
                docId={docId}
                page={page}
                explanation={exp}
                loading={expQ.isLoading}
                generating={generating.has(page)}
                error={errors.get(page)}
                hasKey={hasKey}
                hasMaterial={hasMaterial}
                active={active}
                onPointer={onPointer}
                onGenerate={(force) => request(page, force)}
                onOpenMaterial={setMaterial}
                onGoTo={(n) => go(n)}
              />
            )}
            {tab === "ask" && <ChatPanel courseId={courseId} docId={docId} page={page} hasKey={hasKey} onGo={go} />}
            {tab === "notes" && <NotesPanel courseId={courseId} docId={docId} page={page} />}
            {tab === "terms" && <TermsTab courseId={courseId} docId={docId} page={page} explanation={exp} />}
            {tab === "overview" && <OverviewPanel courseId={courseId} docId={docId} page={page} hasKey={hasKey} onGo={go} onOpenMaterial={setMaterial} />}
          </div>
        </aside>
      </div>

      <MaterialViewer target={material} onClose={() => setMaterial(null)} />

      <Modal
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title="Explain the whole deck?"
        subtitle="Runs in the background. You can keep reading while it works."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon={<Wand2 className="size-4" />}
              onClick={async () => {
                setConfirmAll(false);
                await api.explainAll(courseId, docId);
                listQ.refetch();
                qc.invalidateQueries({ queryKey: keys.jobs });
              }}
            >
              Explain {remaining} slides
            </Button>
          </>
        }
      >
        {settings?.provider === "claude-code" ? (
          <>
            <div className="rounded-2xl bg-surface-2 border border-line p-4 grid grid-cols-2 gap-4 text-center">
              <Stat label="Slides left" value={String(remaining)} />
              <Stat label="Paid with" value="Subscription" />
            </div>
            <p className="text-sm text-muted mt-4">
              Using <b className="text-ink-2">{settings.model}</b> through your Claude subscription. This uses a good chunk of your plan's usage limit
              (each slide is a full request with an image); if you hit the limit, the job stops and you can resume after it resets. Explanations are saved, so
              each slide is only done once.
            </p>
          </>
        ) : settings?.provider && settings.provider !== "api" ? (
          <>
            <div className="rounded-2xl bg-surface-2 border border-line p-4 grid grid-cols-2 gap-4 text-center">
              <Stat label="Slides left" value={String(remaining)} />
              <Stat label="Model" value={settings.model.length > 16 ? `${settings.model.slice(0, 15)}…` : settings.model} />
            </div>
            <p className="text-sm text-muted mt-4">
              Each slide is one request with an image to <b className="text-ink-2">{settings.model}</b>; the cost depends on your provider's prices.
              Explanations are saved on your computer, so each slide is only done once.
            </p>
          </>
        ) : (
          <>
            <div className="rounded-2xl bg-surface-2 border border-line p-4 grid grid-cols-3 gap-4 text-center">
              <Stat label="Slides left" value={String(remaining)} />
              <Stat label={listQ.data?.stats.avgCost ? "Avg per slide" : "Est. per slide"} value={money(perSlide)} />
              <Stat label="Estimated total" value={`~${money(perSlide * remaining)}`} />
            </div>
            <p className="text-sm text-muted mt-4">
              Using <b className="text-ink-2">{settings?.model}</b>. Explanations are saved on your computer, so you only pay once per slide. A cheaper model can be picked in Settings.
            </p>
          </>
        )}
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-display text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted mt-0.5">{label}</div>
    </div>
  );
}

function Thumb(p: {
  n: number;
  active: boolean;
  courseId: string;
  docId: string;
  aspect: number;
  explained: boolean;
  skippable: boolean;
  generating: boolean;
  viewed: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (p.active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [p.active]);
  return (
    <button ref={ref} onClick={p.onClick} aria-label={`Slide ${p.n}`} className="group block w-full text-left">
      <div
        className={cx(
          "relative rounded-lg overflow-hidden bg-white ring-1 transition-all",
          p.active ? "ring-2 ring-accent shadow-card" : "ring-line group-hover:ring-line-2",
          p.skippable && !p.active && "opacity-55",
        )}
        style={{ aspectRatio: String(p.aspect) }}
      >
        <PageImage courseId={p.courseId} docId={p.docId} page={p.n} width={320} loading="lazy" className="absolute inset-0 size-full object-cover" />
        {p.generating && (
          <div className="absolute inset-0 grid place-items-center bg-surface/60 backdrop-blur-[1px]">
            <Sparkles className="size-4 text-accent animate-pulse" />
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 mt-1 px-0.5 h-4">
        <span className={cx("text-[11px] tabular-nums font-semibold", p.active ? "text-accent-ink" : "text-muted")}>{p.n}</span>
        {p.viewed && <Check className="size-3 text-good" />}
        {p.skippable && <span className="text-[10px] text-muted">skip</span>}
        {p.explained && <Sparkles className="size-3 text-accent ml-auto animate-pop" />}
      </div>
    </button>
  );
}

/** Simple vertical viewer for reading material, homework, etc. */
function DocumentView({ courseId, docId, courseHue, courseName, courseDocs }: { courseId: string; docId: string; courseHue: number; courseName: string; courseDocs: DocRecord[] }) {
  const q = useQuery({ queryKey: keys.doc(courseId, docId), queryFn: () => api.doc(courseId, docId) });
  const [params] = useSearchParams();
  const startPage = Number(params.get("p")) || 1;
  useEffect(() => {
    if (startPage > 1) setTimeout(() => document.getElementById(`pg-${startPage}`)?.scrollIntoView(), 300);
  }, [startPage, q.data]);
  const qc = useQueryClient();
  const toSlides = useMutation({
    mutationFn: () => api.updateDoc(courseId, docId, { role: "slides" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.doc(courseId, docId) });
      qc.invalidateQueries({ queryKey: keys.course(courseId) });
    },
  });
  if (!q.data) return <div className="h-full grid place-items-center"><Spinner /></div>;
  const { doc, pages } = q.data;
  const owner = solutionOwners(courseDocs).get(docId);
  return (
    <div style={hueStyle(courseHue)} className="h-full flex flex-col">
      <header className="relative z-30 h-14 shrink-0 flex items-center gap-3 px-3 border-b border-line bg-surface/80 backdrop-blur-xl">
        <Link to={`/c/${courseId}`} className="size-9 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2">
          <ArrowLeft className="size-[18px]" />
        </Link>
        <div className="min-w-0 leading-tight">
          <div className="text-[11.5px] text-muted truncate" dir="auto">{courseName}</div>
          <div className="text-[14.5px] font-semibold truncate" dir="auto">{doc.title}</div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {(doc.role === "homework" || doc.role === "exam") && (
            <Link to={`/c/${courseId}/d/${owner?.id ?? docId}`}>
              <Button size="sm" icon={<ClipboardList className="size-4" />}>{owner ? (owner.role === "exam" ? "Its exam" : "Its homework") : doc.role === "exam" ? "Practise" : "Summary"}</Button>
            </Link>
          )}
          {doc.kind === "pdf" && doc.role !== "homework" && doc.role !== "exam" && can.explain && can.editCourse && (
            <Button
              variant="primary"
              size="sm"
              icon={<Sparkles className="size-4" />}
              loading={toSlides.isPending}
              onClick={() => toSlides.mutate()}
              title="Treat this file as a slide deck: read it slide by slide with AI explanations"
            >
              Explain with AI
            </Button>
          )}
          <IconButton label="Reload (fixes images that didn't load)" onClick={() => window.location.reload()}>
            <RotateCw className="size-[17px]" />
          </IconButton>
          <ThemeToggle />
        </div>
      </header>
      <div className="flex-1 overflow-y-auto bg-bg-2/50">
        <div className="max-w-3xl mx-auto py-8 px-4 space-y-6">
          {doc.kind === "pdf"
            ? pages.map((p) => (
                <div key={p.index} id={`pg-${p.index + 1}`}>
                  <div className="relative bg-white rounded-xl overflow-hidden ring-1 ring-line shadow-card" style={{ aspectRatio: `${p.width}/${p.height}` }}>
                    <PageImage courseId={courseId} docId={docId} page={p.index + 1} width={1200} loading="lazy" className="absolute inset-0 size-full object-contain" />
                  </div>
                  <div className="text-center text-xs text-muted mt-2">{p.index + 1}</div>
                </div>
              ))
            : pages.map((p) => (
                <div key={p.index} id={`pg-${p.index + 1}`} className="rounded-2xl bg-surface border border-line p-6 prose-study whitespace-pre-wrap" dir="auto">
                  {p.text}
                </div>
              ))}
        </div>
      </div>
    </div>
  );
}

/** Thin bar under the top bar: where you are in the deck, and how much is explained. */
function DeckProgress({ page, total, viewed, explained }: { page: number; total: number; viewed: number; explained: number }) {
  if (!total) return null;
  const at = (page / total) * 100;
  return (
    <div className="group relative h-[5px] shrink-0 bg-bg-2" title={`Slide ${page} of ${total} · ${viewed} seen · ${explained} explained`}>
      <div className="absolute inset-y-0 left-0 bg-accent/25 transition-[width] duration-700 ease-out" style={{ width: `${(explained / total) * 100}%` }} />
      <div className="absolute inset-y-0 left-0 bg-accent transition-[width] duration-500 ease-out rounded-r-full" style={{ width: `${at}%` }} />
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-2.5 rounded-full bg-accent ring-2 ring-surface shadow transition-[left] duration-500 ease-out"
        style={{ left: `${at}%` }}
      />
      <div className="pointer-events-none absolute right-3 top-2 z-20 rounded-lg bg-surface border border-line shadow-card px-2 py-1 text-[11px] text-muted tabular-nums opacity-0 group-hover:opacity-100 transition-opacity">
        {Math.round(at)}% through · {explained}/{total} explained
      </div>
    </div>
  );
}

/** The course dictionary, with this slide's terms on top. */
function TermsTab({ courseId, docId, page, explanation }: { courseId: string; docId: string; page: number; explanation: SlideExplanation | null | undefined }) {
  const ctx = useGlossaryCtx();
  const highlight = useMemo(() => {
    const ids = new Set<string>();
    if (!ctx) return ids;
    for (const e of ctx.entries) if (e.sources.some((s) => s.docId === docId && s.page === page)) ids.add(e.id);
    const text = explanation ? `${explanation.tldr}\n${explanation.explanation}` : "";
    const re = ctx.matcher.re ? new RegExp(ctx.matcher.re.source, ctx.matcher.re.flags) : null;
    if (re && text) for (let m = re.exec(text); m; m = re.exec(text)) {
      const k = m[2].normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
      const hit = ctx.matcher.byName.get(k);
      if (hit) ids.add(hit.id);
    }
    return ids;
  }, [ctx, docId, page, explanation]);
  return (
    <div className="h-full overflow-y-auto">
      <GlossaryList courseId={courseId} highlight={highlight} compact />
      <div className="px-4 pb-4 -mt-1">
        <Link to={`/c/${courseId}/glossary`} className="text-[12.5px] text-accent-ink hover:underline">Open the full dictionary →</Link>
      </div>
    </div>
  );
}
