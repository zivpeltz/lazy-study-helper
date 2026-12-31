import fs from "node:fs";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { paths } from "../config.ts";
import { readJson, writeJson, exists } from "../store/fsutil.ts";
import { getCourse, getDoc, getPages, getOutline, getChunks, listDocs } from "../store/courses.ts";
import { getSettings } from "../store/settings.ts";
import { addTerms, glossaryNamesUsedIn, noteTermUses, translateTerms } from "../store/glossary.ts";
import { getNote } from "../store/notes.ts";
import { expectedLanguage } from "./language.ts";
import { ensurePageImage, THUMB_WIDTH } from "../ingest/process.ts";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { claudeImageSize } from "../ingest/pdf.ts";
import { retrieve, materialDocs, materialToc } from "../retrieval/retrieve.ts";
import { callJson, callStream, visionLimits, AiError, addUsage, provenance } from "./client.ts";
import { slideSchema, slideJsonSchema, sequenceHeadSchema, sequenceHeadJsonSchema, overviewSchema, overviewJsonSchema, translateSchema, translateJsonSchema } from "./schemas.ts";
import { SLIDE_SYSTEM, OVERVIEW_SYSTEM, CHAT_SYSTEM, TRANSLATE_SYSTEM } from "./prompts.ts";
import type { Box, ChatMessage, Citation, DeckOverview, DocRecord, PageInfo, Pointer, SlideExplanation, Usage } from "../../shared/types.ts";

const files = (courseId: string, docId: string) => {
  const dir = paths.ai(courseId, docId);
  return {
    dir,
    overview: path.join(dir, "overview.json"),
    slide: (n: number) => path.join(dir, `slide-${n}.json`),
    chat: path.join(dir, "chat.json"),
    /** Before Ask covered the whole lecture, each slide had its own chat. */
    oldChat: (n: number) => path.join(dir, `chat-${n}.json`),
  };
};

const inflight = new Map<string, Promise<unknown>>();
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = inflight.get(key);
  if (hit) return hit as Promise<T>;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// Live progress of slide explanations being written, for the UI's progress bar.
export interface GenProgress {
  phase: "overview" | "reading" | "thinking" | "writing";
  chars: number;
  expected: number;
  startedAt: number;
}
const progress = new Map<string, GenProgress>();

export function getGenProgress(courseId: string, docId: string, page: number): GenProgress | null {
  return progress.get(`slide:${courseId}:${docId}:${page}`) ?? null;
}

/** Typical length of the model's JSON answer for this deck (saved files carry ~25% extra fields). */
function expectedChars(courseId: string, docId: string): number {
  try {
    const dir = paths.ai(courseId, docId);
    const sizes = fs
      .readdirSync(dir)
      .filter((f) => /^slide-\d+\.json$/.test(f))
      .slice(0, 40)
      .map((f) => fs.statSync(path.join(dir, f)).size);
    if (sizes.length) return Math.max(1200, Math.round((sizes.reduce((a, b) => a + b, 0) / sizes.length) * 0.75));
  } catch {
    /* no saved slides yet */
  }
  return 3500;
}

export function isGenerating(courseId: string, docId: string, page: number): boolean {
  return inflight.has(`slide:${courseId}:${docId}:${page}`);
}

export function language(courseId: string): string {
  const { name, from } = expectedLanguage(courseId);
  if (name && from !== "detected") {
    return `Write everything in ${name}. Keep standard technical terms; you may add the original term in parentheses when the slides use a different language.`;
  }
  // "auto": the course's language, judged once from all its slides, so the explanations
  // don't switch language on a slide that happens to be in another language.
  if (name) {
    const rtl = name === "Hebrew" || name === "Arabic";
    return `Write everything in ${name}, the language this course is taught in, even when this particular slide is in another language (for example English code, a diagram or a title). Keep standard technical terms${rtl ? "; you may add the English term in parentheses" : ""}.`;
  }
  return "Write in the main language of the course's slides (if they mix languages, use the language most of the slide text is in), and use that same language for every slide. Keep standard technical terms; when writing in Hebrew or Arabic you may add the English term in parentheses.";
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Size to render a page at so Claude processes it without resizing (coordinates map 1:1).
 *  `budget` caps the image's token cost below the model's limit. */
export async function aiImage(courseId: string, docId: string, page: PageInfo, budget?: number): Promise<{ data: string; w: number; h: number }> {
  const s = getSettings();
  const limits = visionLimits(s.model, s.imageDetail);
  const maxEdge = limits.maxEdge;
  const maxTokens = budget ? Math.min(budget, limits.maxTokens) : limits.maxTokens;
  const aspect = page.width / page.height || 16 / 9;
  let [w] = claudeImageSize(4000, Math.round(4000 / aspect), maxEdge, maxTokens);
  const heightFor = (width: number) => Math.round(width / aspect);
  const fits = (width: number, height: number) =>
    Math.ceil(width / 28) * 28 <= maxEdge && Math.ceil(height / 28) * 28 <= maxEdge && Math.ceil(width / 28) * Math.ceil(height / 28) <= maxTokens;
  while (w > 100 && !fits(w, heightFor(w))) w--;
  const file = await ensurePageImage(courseId, docId, page.index + 1, w);
  return { data: fs.readFileSync(file).toString("base64"), w, h: heightFor(w) };
}

// ---------------------------------------------------------------------------
// Lecture overview
// ---------------------------------------------------------------------------

export function getOverview(courseId: string, docId: string): DeckOverview | null {
  return readJson<DeckOverview | null>(files(courseId, docId).overview, null);
}

export function generateOverview(courseId: string, docId: string, opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<DeckOverview> {
  if (!opts.force) {
    const existing = getOverview(courseId, docId);
    if (existing) return Promise.resolve(existing);
  }
  return once(`overview:${courseId}:${docId}`, async () => {
    const course = getCourse(courseId);
    const doc = getDoc(courseId, docId);
    const pages = getPages(courseId, docId);
    const section = course.sections.find((s) => s.id === doc.sectionId);
    const budget = Math.max(250, Math.floor(60000 / Math.max(1, pages.length)));
    const deckText = pages.map((p) => `--- Slide ${p.index + 1} ---\n${clip(p.text, budget) || "(no text: image only)"}`).join("\n");
    const toc = materialToc(courseId, (id) => getOutline(courseId, id), doc.sectionId);

    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    // Image-heavy decks (scans, handwriting): let the model see a sample of slides.
    if (!doc.hasText && doc.kind === "pdf") {
      const step = Math.max(1, Math.ceil(pages.length / 16));
      for (let i = 0; i < pages.length; i += step) {
        const file = await ensurePageImage(courseId, docId, i + 1, 640);
        content.push({ type: "text", text: `Slide ${i + 1}:` });
        content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(file).toString("base64") } });
      }
    }
    content.push({
      type: "text",
      text: [
        `<course name="${course.name}"${course.code ? ` code="${course.code}"` : ""}/>`,
        `<lecture file="${doc.title}"${section ? ` section="${section.title}"` : ""} slides="${pages.length}">`,
        deckText,
        `</lecture>`,
        toc ? `<written_material>\n${toc}\n</written_material>` : `<written_material>None uploaded.</written_material>`,
        "",
        language(courseId),
        "Write the overview of this lecture. Search terms must be in the language of the written material (they are used for keyword search there); if there is no material, use the slides' own key terms.",
      ].join("\n"),
    });

    const { data, usage } = await callJson(overviewSchema, overviewJsonSchema, { system: OVERVIEW_SYSTEM, messages: [{ role: "user", content }] }, opts.signal);

    const matDocs = new Map(materialDocs(courseId).map((d) => [d.id, d]));
    const overview: DeckOverview = {
      docId,
      title: data.title,
      summary: data.summary,
      keyConcepts: data.key_concepts.map((k) => ({ term: k.term, explanation: k.explanation })),
      prerequisites: data.prerequisites,
      outline: data.outline
        .filter((o) => o.page >= 1 && o.page <= pages.length)
        .sort((a, b) => a.page - b.page)
        .map((o) => ({ page: o.page, title: o.title })),
      relevantMaterial: data.relevant_material
        .filter((r) => matDocs.has(r.material_id))
        .map((r) => {
          const d = matDocs.get(r.material_id)!;
          const from = Math.max(1, Math.min(r.from_page, r.to_page));
          const to = Math.min(d.pageCount || r.to_page, Math.max(r.from_page, r.to_page));
          return { docId: d.id, docTitle: d.title, fromPage: from, toPage: to, why: r.why };
        }),
      searchTerms: [...new Set(data.outline.flatMap((o) => o.search_terms))],
      skippable: [...new Set(data.skippable_pages)].filter((p) => p >= 1 && p <= pages.length).sort((a, b) => a - b),
      core: [...new Set(data.core_pages)].filter((p) => p >= 1 && p <= pages.length).sort((a, b) => a - b),
      sequences: data.sequences
        .map((q) => ({ first: Math.min(q.first_page, q.last_page), last: Math.max(q.first_page, q.last_page), title: q.title }))
        .filter((q) => q.first >= 1 && q.last <= pages.length && q.last - q.first >= 2 && q.last - q.first <= 15)
        .sort((a, b) => a.first - b.first)
        .filter((q, i, all) => i === 0 || q.first > all[i - 1].last), // no overlaps
      usage,
      createdAt: new Date().toISOString(),
      generatedBy: provenance(usage.model),
    };
    // Per-part search terms, used to bridge languages during retrieval.
    writeJson(path.join(files(courseId, docId).dir, "search-terms.json"), data.outline.map((o) => ({ page: o.page, terms: o.search_terms })));
    writeJson(files(courseId, docId).overview, overview);
    return overview;
  });
}

function termsForPage(courseId: string, docId: string, page: number): string[] {
  const parts = readJson<{ page: number; terms: string[] }[]>(path.join(files(courseId, docId).dir, "search-terms.json"), []);
  let best: string[] = [];
  for (const p of parts.sort((a, b) => a.page - b.page)) if (p.page <= page) best = p.terms;
  return best;
}

// ---------------------------------------------------------------------------
// Slide explanation
// ---------------------------------------------------------------------------

export function getExplanation(courseId: string, docId: string, page: number): SlideExplanation | null {
  return readJson<SlideExplanation | null>(files(courseId, docId).slide(page), null);
}

export function listExplained(courseId: string, docId: string): { page: number; importance: string; title: string }[] {
  const dir = files(courseId, docId).dir;
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((f) => /^slide-(\d+)\.json$/.exec(f))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => {
      const e = readJson<SlideExplanation | null>(path.join(dir, m[0]), null);
      return { page: Number(m[1]), importance: e?.importance ?? "supporting", title: e?.slideTitle ?? "" };
    })
    .sort((a, b) => a.page - b.page);
}

/** Image token budgets. A slide with a text layer is also sent as text with exact block
 *  positions, so a smaller picture is enough for layout and figures; scans keep full size. */
const IMAGE_BUDGET_TEXT = 1000;
const IMAGE_BUDGET_STEP = 700;
/** A slide that is nothing but its text: the text blocks carry the content and the pointers,
 *  so the picture only shows layout. */
const IMAGE_BUDGET_TEXT_ONLY = 500;

/** True when nothing but text is drawn on the slide: no diagram, plot, photo, table rules or
 *  decoration outside the text blocks. Checked on the thumbnail: pixels that differ from the
 *  background and fall outside every (padded) text block count as ink. Any doubt means false,
 *  so the slide keeps the larger image. */
async function isTextOnly(courseId: string, docId: string, info: PageInfo): Promise<boolean> {
  if (!info.blocks.length || info.text.length < 40) return false;
  try {
    const img = await loadImage(await ensurePageImage(courseId, docId, info.index + 1, THUMB_WIDTH));
    const w = img.width;
    const h = img.height;
    const ctx = createCanvas(w, h).getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, w, h).data;
    // Background: the most common colour (coarsely quantised, so JPEG noise doesn't split it).
    const counts = new Map<number, number>();
    for (let i = 0; i < px.length; i += 4) {
      const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const bgKey = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const bg = [((bgKey >> 8) & 15) * 16 + 8, ((bgKey >> 4) & 15) * 16 + 8, (bgKey & 15) * 16 + 8];
    const padX = 0.015;
    const padY = 0.02;
    const inText = (x: number, y: number) =>
      info.blocks.some((b) => x >= b.x - padX && x <= b.x + b.w + padX && y >= b.y - padY && y <= b.y + b.h + padY);
    let ink = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const diff = Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]);
        if (diff > 60 && !inText(x / w, y / h)) ink++;
      }
    }
    return ink / (w * h) < 0.01;
  } catch {
    return false;
  }
}

/** Only the glossary terms this slide (or its neighbours) actually uses: the whole list grows all semester. */
const relevantGlossary = (courseId: string, haystack: string): string[] => glossaryNamesUsedIn(courseId, haystack, 40);

const POINTER_PAD = 0.006;
const padBox = (b: Box): Box => ({
  x: Math.max(0, b.x - POINTER_PAD),
  y: Math.max(0, b.y - POINTER_PAD),
  w: Math.min(1 - Math.max(0, b.x - POINTER_PAD), b.w + POINTER_PAD * 2),
  h: Math.min(1 - Math.max(0, b.y - POINTER_PAD), b.h + POINTER_PAD * 2),
});

/** Pointers: prefer exact text-block geometry, fall back to the model's pixel box. */
function toPointers(
  info: PageInfo,
  raw: { n: number; label: string; note?: string; block_ids: string[]; box?: number[] }[],
  img: { w: number; h: number } | null,
): Pointer[] {
  const blockById = new Map(info.blocks.map((b) => [b.id, b]));
  return raw
    .map((p) => {
      let boxes: Box[] = p.block_ids.map((id) => blockById.get(id)).filter((b): b is NonNullable<typeof b> => Boolean(b));
      if (!boxes.length && img && p.box?.length === 4) {
        const [x1, y1, x2, y2] = p.box;
        const cx = (v: number, m: number) => Math.min(1, Math.max(0, v / m));
        const b = { x: cx(Math.min(x1, x2), img.w), y: cx(Math.min(y1, y2), img.h), w: 0, h: 0 };
        b.w = cx(Math.max(x1, x2), img.w) - b.x;
        b.h = cx(Math.max(y1, y2), img.h) - b.y;
        if (b.w > 0.005 && b.h > 0.005) boxes = [b];
      }
      return { n: p.n, label: p.label, note: p.note ?? "", boxes: boxes.map((b) => padBox({ x: b.x, y: b.y, w: b.w, h: b.h })) };
    })
    .filter((p) => p.boxes.length > 0);
}

function deckContext(courseId: string, doc: DocRecord, overview: DeckOverview, pageCount: number): string {
  const course = getCourse(courseId);
  const section = course.sections.find((s) => s.id === doc.sectionId);
  return [
    `<course name="${course.name}"${course.code ? ` code="${course.code}"` : ""}/>`,
    `<lecture title="${overview.title}" file="${doc.title}"${section ? ` section="${section.title}"` : ""} slides="${pageCount}">`,
    `<summary>\n${overview.summary}\n</summary>`,
    `<parts>\n${overview.outline.map((o) => `- slide ${o.page}: ${o.title}`).join("\n")}\n</parts>`,
    `</lecture>`,
    language(courseId),
  ].join("\n");
}

export function explainSlide(courseId: string, docId: string, page: number, opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<SlideExplanation> {
  if (!opts.force) {
    const existing = getExplanation(courseId, docId, page);
    if (existing) return Promise.resolve(existing);
  }
  const key = `slide:${courseId}:${docId}:${page}`;
  return once(key, async () => {
    const prog: GenProgress = { phase: "reading", chars: 0, expected: expectedChars(courseId, docId), startedAt: Date.now() };
    progress.set(key, prog);
    try {
      return await explainSlideInner(courseId, docId, page, opts, prog);
    } finally {
      progress.delete(key);
    }
  });
}

async function explainSlideInner(
  courseId: string,
  docId: string,
  page: number,
  opts: { force?: boolean; signal?: AbortSignal },
  prog: GenProgress,
): Promise<SlideExplanation> {
  {
    const doc = getDoc(courseId, docId);
    if (doc.kind !== "pdf") throw new AiError("Only slide decks can be explained slide by slide.", 400);
    const pages = getPages(courseId, docId);
    const info = pages[page - 1];
    if (!info) throw new AiError("No such slide", 404);

    if (!fs.existsSync(files(courseId, docId).overview)) prog.phase = "overview";
    const overview = await generateOverview(courseId, docId, { signal: opts.signal });
    prog.phase = "reading";
    const zeroUsage: Usage = { ...overview.usage, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
    let usage: Usage = zeroUsage;

    const seq = overview.sequences?.find((q) => page >= q.first && page <= q.last);
    const isStep = Boolean(seq && page > seq.first);

    // Nothing to learn here (title, agenda, admin…): a short note, no AI call.
    // "Explain anyway" (force) still gets a real explanation.
    if (!opts.force && !seq && overview.skippable?.includes(page)) {
      const firstLine = info.text.split("\n").map((l) => l.trim()).find(Boolean);
      const stub: SlideExplanation = {
        docId,
        page,
        slideTitle: clip(firstLine ?? `Slide ${page}`, 80),
        tldr: "Nothing to learn on this slide (a title, agenda or admin slide), so it wasn't sent to the AI.",
        explanation: "",
        importance: "skippable",
        pointers: [],
        citations: [],
        keyTerms: [],
        checkYourself: null,
        usage,
        createdAt: new Date().toISOString(),
        usedMaterial: false,
        stub: true,
      };
      writeJson(files(courseId, docId).slide(page), stub);
      return stub;
    }

    // A later step of a sequence builds on the sequence's first slide, which explains the whole run.
    const head = seq && isStep ? await explainSlide(courseId, docId, seq.first, { signal: opts.signal }) : null;
    // The sequence's first slide usually writes the step notes too: nothing left to ask.
    if (head && !opts.force) {
      const ready = getExplanation(courseId, docId, page);
      if (ready) return ready;
    }

    const imageBudget = !info.blocks.length
      ? undefined // a scan or a picture: the image is all there is, so full size
      : (await isTextOnly(courseId, docId, info))
        ? IMAGE_BUDGET_TEXT_ONLY
        : isStep
          ? IMAGE_BUDGET_STEP
          : IMAGE_BUDGET_TEXT;
    const img = await aiImage(courseId, docId, info, imageBudget);
    const px = (b: { x: number; y: number; w: number; h: number }) =>
      `(${Math.round(b.x * img.w)},${Math.round(b.y * img.h)})-(${Math.round((b.x + b.w) * img.w)},${Math.round((b.y + b.h) * img.h)})`;

    // Retrieval: the slide's own words, plus the overview's search terms for this part of the
    // lecture (written in the material's language, which bridges e.g. Hebrew slides and an English book).
    const terms = termsForPage(courseId, docId, page);
    const query = `${info.text}\n${terms.join(" ")}`;
    // Steps of a sequence skip the material: the sequence's explanation already drew on it.
    const hits = materialDocs(courseId).length && !isStep
      ? retrieve(courseId, query, { sectionId: doc.sectionId, ranges: overview.relevantMaterial, k: 3 })
      : [];
    const excerpts = hits.map((h, i) => ({ id: `E${i + 1}`, ...h }));

    const neighbor = (n: number) => (pages[n - 1] ? clip(pages[n - 1].text, 600) || "(image only)" : null);
    const prev = neighbor(page - 1);
    const next = isStep ? null : neighbor(page + 1);
    // Later steps are listed with their text-block ids, so this call can write their notes too.
    const stepSlide = (n: number) => {
      const p = pages[n - 1];
      if (!p) return "";
      if (!p.blocks.length) return `<slide n="${n}" image_only="true">\n${clip(p.text, 500) || "(image only)"}\n</slide>`;
      return `<slide n="${n}">\n${clip(p.blocks.map((b) => `${b.id}: ${clip(b.text, 200)}`).join("\n"), 1200)}\n</slide>`;
    };
    const isHead = Boolean(seq && !isStep);
    // Reasoning goes where it matters. Low effort for a sequence's later steps, and for slides the
    // overview didn't mark core (examples, recaps, details: 60-150 words that need little thought).
    // A sequence's first slide explains the whole run, so it keeps full effort. "Explain anyway" or
    // regenerate (force) always gets full effort, as do decks whose overview predates core marking.
    const lightSlide = !isHead && !opts.force && Boolean(overview.core?.length) && !overview.core!.includes(page);
    const effortCap = isStep || lightSlide ? ("low" as const) : undefined;
    const sequenceSlides =
      seq && isHead
        ? `<sequence_slides>\n${Array.from({ length: seq.last - seq.first }, (_, i) => stepSlide(seq.first + 1 + i)).join("\n")}\n</sequence_slides>`
        : "";

    const slideText = [
      `This is slide ${page} of ${pages.length}. The image above is ${img.w}x${img.h} pixels; give any pixel box in that coordinate system.`,
      info.blocks.length
        ? `<text_blocks>\n${info.blocks.map((b) => `${b.id} ${px(b)}: ${clip(b.text, 400)}`).join("\n")}\n</text_blocks>`
        : `<text_blocks>None: the slide is an image (scan, handwriting or figure). Read it from the picture.</text_blocks>`,
      prev ? `<previous_slide n="${page - 1}">\n${prev}\n</previous_slide>` : "",
      sequenceSlides || (next ? `<next_slide n="${page + 1}">\n${next}\n</next_slide>` : ""),
      head && seq ? `<sequence_explanation slides="${seq.first}-${seq.last}" title="${seq.title}">\n${clip(head.explanation, 3500)}\n</sequence_explanation>` : "",
      excerpts.length
        ? `<material_excerpts>\n${excerpts
            .map(
              (e) =>
                `<excerpt id="${e.id}" source="${e.doc.title}" pages="${e.chunk.page === e.chunk.pageEnd ? e.chunk.page : `${e.chunk.page}-${e.chunk.pageEnd}`}"${e.chunk.heading ? ` heading="${e.chunk.heading}"` : ""}>\n${clip(e.chunk.text, 1500)}\n</excerpt>`,
            )
            .join("\n")}\n</material_excerpts>`
        : `<material_excerpts>No written material matched this slide. Do not cite anything.</material_excerpts>`,
      (() => {
        const names = relevantGlossary(courseId, [info.text, prev ?? "", next ?? "", sequenceSlides].join("\n"));
        return names.length
          ? `<course_glossary>\nTerms already in the course dictionary that this slide may use. Write them with this exact name in the explanation, so they link to their entry; don't repeat them in key_terms:\n${names.join("; ")}\n</course_glossary>`
          : "";
      })(),
      "",
      seq && !isStep
        ? `Slide ${page} starts a sequence (slides ${seq.first}-${seq.last}): "${seq.title}". Explain the whole sequence here: what it builds and how it unfolds step by step, referring to the later slides by number (their text is above). The later slides will each get only a short note, so this is where the full explanation goes. Pointers and text blocks refer to this slide only.\nAlso fill steps: one entry for each later slide in <sequence_slides> that is not image_only, in order. The student reads each step's note on that slide right after this explanation, so don't repeat it: say only what that slide adds or changes, with pointers to its own block ids.`
        : isStep && seq
          ? `Slide ${page} is step ${page - seq.first + 1} of ${seq.last - seq.first + 1} in the sequence explained above, which the student has already read. Explain only what this slide adds or changes, in 2-4 sentences, with 1-3 pointers to where it shows. One short tldr sentence. No key terms unless the slide brings in a new one; leave check_yourself empty.`
          : `Explain slide ${page}.`,
    ]
      .filter(Boolean)
      .join("\n");

    const { data, usage: u } = await callJson(
      isHead ? sequenceHeadSchema : slideSchema,
      isHead ? sequenceHeadJsonSchema : slideJsonSchema,
      {
        // The deck context is the same for every slide of the deck, so it lives in the system
        // prompt: that's the part every provider caches (the Claude Code CLI only caches the
        // system prompt and the whole message, which differs per slide).
        system: [
          { type: "text", text: SLIDE_SYSTEM },
          { type: "text", text: deckContext(courseId, doc, overview, pages.length), cache_control: { type: "ephemeral" } },
        ],
        ...(effortCap ? { effort: effortCap } : {}),
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.data } },
              { type: "text", text: slideText },
            ],
          },
        ],
      },
      opts.signal,
      (n, kind) => {
        prog.phase = kind;
        prog.chars += n;
      },
    );
    usage = addUsage(usage, u);

    const pointers = toPointers(info, data.pointers, img);

    const byExcerpt = new Map(excerpts.map((e) => [e.id, e]));
    const citations: Citation[] = data.citations
      .filter((c) => byExcerpt.has(c.excerpt_id))
      .map((c) => {
        const e = byExcerpt.get(c.excerpt_id)!;
        return {
          n: c.n,
          docId: e.doc.id,
          docTitle: e.doc.title,
          page: e.chunk.page,
          pageEnd: e.chunk.pageEnd,
          heading: e.chunk.heading,
          quote: c.quote,
          note: c.note,
        };
      });

    const result: SlideExplanation = {
      docId,
      page,
      slideTitle: data.slide_title,
      tldr: data.tldr,
      explanation: data.explanation,
      importance: data.importance,
      pointers,
      citations,
      keyTerms: data.key_terms,
      checkYourself: data.check_yourself?.question ? data.check_yourself : null,
      usage,
      createdAt: new Date().toISOString(),
      usedMaterial: excerpts.length > 0,
      ...(seq ? { sequence: seq } : {}),
      generatedBy: provenance(u.model, effortCap),
    };
    writeJson(files(courseId, docId).slide(page), result);
    try {
      addTerms(courseId, docId, page, result.keyTerms);
      noteTermUses(courseId, docId, page, info.text);
    } catch {
      /* the dictionary is a bonus; never fail an explanation over it */
    }

    // The sequence's later steps, written in the same call: save them so they need no call of their own.
    if (seq && isHead) {
      const steps = sequenceHeadSchema.shape.steps.parse((data as { steps?: unknown }).steps ?? []);
      for (const step of steps) {
        const n = step.page;
        const stepInfo = pages[n - 1];
        if (n <= seq.first || n > seq.last || !stepInfo?.blocks.length) continue;
        if (!opts.force && getExplanation(courseId, docId, n)) continue;
        const stepResult: SlideExplanation = {
          docId,
          page: n,
          slideTitle: step.slide_title,
          tldr: step.tldr,
          explanation: step.note,
          importance: "supporting",
          pointers: toPointers(stepInfo, step.pointers, null),
          citations: [],
          keyTerms: [],
          checkYourself: null,
          usage: zeroUsage, // paid for by the sequence's first slide
          createdAt: result.createdAt,
          usedMaterial: false,
          sequence: seq,
          generatedBy: result.generatedBy,
        };
        writeJson(files(courseId, docId).slide(n), stepResult);
        try {
          noteTermUses(courseId, docId, n, stepInfo.text);
        } catch {
          /* the dictionary is a bonus */
        }
      }
    }
    return result;
  }
}

/** Translate a saved explanation into the course's language, keeping its pointers, citations
 *  and math. The version before translation is kept next to it as a backup. */
export function translateExplanation(courseId: string, docId: string, page: number): Promise<SlideExplanation> {
  return once(`translate:${courseId}:${docId}:${page}`, async () => {
    const exp = getExplanation(courseId, docId, page);
    if (!exp) throw Object.assign(new Error("This slide has no explanation yet"), { status: 404 });
    const target = expectedLanguage(courseId).name;
    if (!target) throw Object.assign(new Error("Pick the course's explanation language in its settings first"), { status: 400 });

    const source = {
      slide_title: exp.slideTitle,
      tldr: exp.tldr,
      explanation: exp.explanation,
      pointers: exp.pointers.map((p) => ({ n: p.n, label: p.label, note: p.note })),
      citation_notes: exp.citations.map((c) => ({ n: c.n, note: c.note })),
      key_terms: exp.keyTerms,
      check_question: exp.checkYourself?.question ?? "",
      check_answer: exp.checkYourself?.answer ?? "",
    };
    const { data, usage } = await callJson(translateSchema, translateJsonSchema, {
      system: TRANSLATE_SYSTEM,
      max_tokens: 16000,
      effort: "low", // a faithful translation needs no deep reasoning
      messages: [{ role: "user", content: `Translate into ${target}:\n\n${JSON.stringify(source, null, 2)}` }],
    });

    const f = files(courseId, docId);
    fs.copyFileSync(f.slide(page), f.slide(page).replace(/\.json$/, ".before-translation.json"));
    const pointerText = new Map(data.pointers.map((p) => [p.n, p]));
    const citeNote = new Map(data.citation_notes.map((c) => [c.n, c.note]));
    const result: SlideExplanation = {
      ...exp,
      slideTitle: data.slide_title,
      tldr: data.tldr,
      explanation: data.explanation,
      pointers: exp.pointers.map((p) => ({ ...p, label: pointerText.get(p.n)?.label ?? p.label, note: pointerText.get(p.n)?.note ?? p.note })),
      // Quotes stay in the material's own language: they're what the book actually says.
      citations: exp.citations.map((c) => ({ ...c, note: citeNote.get(c.n) ?? c.note })),
      keyTerms: data.key_terms.length ? data.key_terms : exp.keyTerms,
      checkYourself: exp.checkYourself && data.check_question ? { question: data.check_question, answer: data.check_answer } : exp.checkYourself,
      usage: addUsage(exp.usage, usage),
      translatedBy: provenance(usage.model, "low"),
    };
    writeJson(f.slide(page), result);
    try {
      // The dictionary follows the translation: rename the entries of this slide's terms
      // (paired by position: the translation keeps their order) rather than adding the
      // translated names as aliases of the old ones.
      if (data.key_terms.length === exp.keyTerms.length) {
        translateTerms(courseId, docId, page, exp.keyTerms.map((k, i) => ({ from: k.term, to: data.key_terms[i] })));
      } else addTerms(courseId, docId, page, result.keyTerms);
    } catch {
      /* the dictionary is a bonus */
    }
    return result;
  });
}

// ---------------------------------------------------------------------------
// Ask: one conversation per lecture. Each question carries the slide the student is on.
// ---------------------------------------------------------------------------

interface ChatFile {
  messages: ChatMessage[];
  costUsd: number;
}

function oldChatPages(dir: string): number[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((f) => /^chat-(\d+)\.json$/.exec(f)?.[1])
    .filter((n): n is string => Boolean(n))
    .map(Number);
}

export function getChat(courseId: string, docId: string): ChatFile {
  const f = files(courseId, docId);
  if (fs.existsSync(f.chat)) return readJson<ChatFile>(f.chat, { messages: [], costUsd: 0 });
  // Merge the old per-slide chats into one, in the order they were asked, each question
  // marked with its slide. A question and its answer share a timestamp, so pairs stay together.
  const pages = oldChatPages(f.dir);
  if (!pages.length) return { messages: [], costUsd: 0 };
  const merged: ChatFile = { messages: [], costUsd: 0 };
  const turns: { at: string; msgs: ChatMessage[] }[] = [];
  for (const n of pages) {
    const old = readJson<ChatFile>(f.oldChat(n), { messages: [], costUsd: 0 });
    merged.costUsd += old.costUsd ?? 0;
    for (let i = 0; i < old.messages.length; i++) {
      const m = old.messages[i];
      if (m.role === "user") turns.push({ at: m.at, msgs: [{ ...m, page: n }] });
      else if (turns.length) turns[turns.length - 1].msgs.push(m);
    }
  }
  turns.sort((a, b) => a.at.localeCompare(b.at));
  merged.messages = turns.flatMap((t) => t.msgs);
  writeJson(f.chat, merged);
  for (const n of pages) fs.rmSync(f.oldChat(n), { force: true });
  return merged;
}

export function clearChat(courseId: string, docId: string): void {
  const f = files(courseId, docId);
  fs.rmSync(f.chat, { force: true });
  for (const n of oldChatPages(f.dir)) fs.rmSync(f.oldChat(n), { force: true });
}

/** The whole lecture in brief, one line or two per slide: what an explanation said, else the slide's text. */
function lectureOutline(courseId: string, docId: string, pages: PageInfo[]): string {
  const overview = getOverview(courseId, docId);
  const titles = new Map(overview?.outline.map((o) => [o.page, o.title]) ?? []);
  return pages
    .map((p, i) => {
      const n = i + 1;
      const exp = getExplanation(courseId, docId, n);
      const title = titles.get(n);
      const body = exp?.tldr || clip(p.text.replace(/\s+/g, " ").trim(), 300) || "(image only)";
      return `<slide n="${n}"${title ? ` title="${title.replace(/"/g, "'")}"` : ""}>${body}</slide>`;
    })
    .join("\n");
}

export async function chatAboutLecture(
  courseId: string,
  docId: string,
  page: number,
  question: string,
  onText: (delta: string) => void,
  signal?: AbortSignal,
): Promise<ChatMessage> {
  const doc = getDoc(courseId, docId);
  const pages = getPages(courseId, docId);
  const info = pages[page - 1];
  if (!info) throw new AiError("No such slide", 404);
  const chat = getChat(courseId, docId);
  const explanation = getExplanation(courseId, docId, page);
  const overview = getOverview(courseId, docId);

  const hits = materialDocs(courseId).length
    ? retrieve(courseId, `${question}\n${info.text}\n${termsForPage(courseId, docId, page).join(" ")}`, {
        sectionId: doc.sectionId,
        ranges: overview?.relevantMaterial,
        k: 4,
      })
    : [];

  // The lecture as a whole sits in the system prompt: it stays the same on every turn, so it's
  // read from the cache instead of resent (the Claude Code CLI folds the turns into one new
  // message each time, and caches only the system prompt).
  const lectureContext = [
    `<course name="${getCourse(courseId).name}"/>`,
    overview ? `<lecture title="${overview.title}" slides="${pages.length}">\n${overview.summary}\n</lecture>` : `<lecture file="${doc.title}" slides="${pages.length}"/>`,
    `<lecture_outline>\n${lectureOutline(courseId, docId, pages)}\n</lecture_outline>`,
    language(courseId),
  ].join("\n");

  // The slide the student is on goes with the question: its picture, text, explanation and note.
  // A slide with a text layer gets the same image budget as its explanation; a scan keeps full size.
  const viewing: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (doc.kind === "pdf") {
    const img = await aiImage(courseId, docId, info, info.blocks.length ? IMAGE_BUDGET_TEXT : undefined);
    viewing.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.data } });
  }
  const note = getNote(courseId, docId, page);
  const slideText = [
    `<current_slide n="${page}">\n${info.text || "(image only)"}\n</current_slide>`,
    explanation ? `<explanation_already_shown slide="${page}">\n${explanation.tldr}\n\n${clip(explanation.explanation, 6000)}\n</explanation_already_shown>` : "",
    note ? `<student_note slide="${page}">\nThe student's own note on this slide (it may help to know what they already understood or asked themselves):\n${clip(note.text, 3000)}\n</student_note>` : "",
    hits.length
      ? `<material_excerpts>\n${hits
          .map((h) => `<excerpt source="${h.doc.title}" pages="${h.chunk.page}">\n${clip(h.chunk.text, 1800)}\n</excerpt>`)
          .join("\n")}\n</material_excerpts>`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  // Earlier turns go back as text only, each question marked with the slide it was asked from.
  // They don't change between turns: cache them up to the last one.
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  chat.messages.forEach((m, i) => {
    const text = m.role === "user" && m.page ? `(Asked while viewing slide ${m.page}.)\n${m.content}` : m.content;
    const last = i === chat.messages.length - 1;
    messages.push({ role: m.role, content: last ? [{ type: "text", text, cache_control: { type: "ephemeral" } }] : text });
  });
  messages.push({ role: "user", content: [...viewing, { type: "text", text: `${slideText}\n\n<question>\n${question}\n</question>` }] });

  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: CHAT_SYSTEM },
    { type: "text", text: lectureContext, cache_control: { type: "ephemeral" } },
  ];
  const { text, usage } = await callStream({ system, messages, max_tokens: 16000 }, onText, signal);
  const now = new Date().toISOString();
  const reply: ChatMessage = { role: "assistant", content: text, at: now };
  chat.messages.push({ role: "user", content: question, at: now, page }, reply);
  chat.costUsd += usage.costUsd;
  writeJson(files(courseId, docId).chat, chat);
  return reply;
}

// ---------------------------------------------------------------------------
// Explain a whole deck
// ---------------------------------------------------------------------------

export function deckStats(courseId: string, docId: string) {
  const doc = getDoc(courseId, docId);
  const explained = listExplained(courseId, docId);
  const spent = explained.reduce((s, e) => s + (getExplanation(courseId, docId, e.page)?.usage.costUsd ?? 0), 0);
  return { pageCount: doc.pageCount, explained: explained.length, avgCost: explained.length ? spent / explained.length : null };
}

export function deleteAiForDoc(courseId: string, docId: string): void {
  fs.rmSync(files(courseId, docId).dir, { recursive: true, force: true });
}

export { listDocs, getChunks };
