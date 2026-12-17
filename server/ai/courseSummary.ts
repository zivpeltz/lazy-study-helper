// The course summary: built lecture by lecture from the lecture overviews, so each update
// only reads the lectures that are new since the last one (a small call, not the slides).
import path from "node:path";
import { paths } from "../config.ts";
import { readJson, writeJson } from "../store/fsutil.ts";
import { getCourse } from "../store/courses.ts";
import { slideDecks } from "../study/collect.ts";
import { getOverview, language } from "./explain.ts";
import { callJson, provenance, AiError } from "./client.ts";
import { summarySchema, summaryJsonSchema } from "./schemas.ts";
import { SUMMARY_SYSTEM } from "./prompts.ts";
import type { CourseSummaryDoc, DocRecord, SummaryState } from "../../shared/types.ts";

const file = (courseId: string) => path.join(paths.course(courseId), "summary.json");

export function getSummary(courseId: string): CourseSummaryDoc | null {
  return readJson<CourseSummaryDoc | null>(file(courseId), null);
}

/** Decks in course order: by section, then by their order within it. */
function orderedDecks(courseId: string): DocRecord[] {
  const sections = getCourse(courseId).sections.map((s) => s.id);
  const rank = (d: DocRecord) => (d.sectionId ? sections.indexOf(d.sectionId) : sections.length);
  return slideDecks(courseId).sort((a, b) => rank(a) - rank(b) || a.order - b.order);
}

export function summaryState(courseId: string): SummaryState {
  const summary = getSummary(courseId);
  const pending: SummaryState["pending"] = [];
  const missingOverview: SummaryState["missingOverview"] = [];
  for (const d of orderedDecks(courseId)) {
    const o = getOverview(courseId, d.id);
    if (!o) missingOverview.push({ docId: d.id, title: d.title });
    else if (summary?.covered[d.id] !== o.createdAt) pending.push({ docId: d.id, title: d.title });
  }
  return { summary, pending, missingOverview };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

const inflight = new Map<string, Promise<CourseSummaryDoc>>();

/** Fold the new or changed lectures into the summary; `rebuild` starts again from every lecture. */
export function updateSummary(courseId: string, opts: { rebuild?: boolean; signal?: AbortSignal } = {}): Promise<CourseSummaryDoc> {
  const running = inflight.get(courseId);
  if (running) return running;
  const p = doUpdate(courseId, opts).finally(() => inflight.delete(courseId));
  inflight.set(courseId, p);
  return p;
}

async function doUpdate(courseId: string, opts: { rebuild?: boolean; signal?: AbortSignal }): Promise<CourseSummaryDoc> {
  const course = getCourse(courseId);
  const decks = orderedDecks(courseId);
  const order = new Map(decks.map((d, i) => [d.id, i]));
  const prev = opts.rebuild ? null : getSummary(courseId);
  const sectionTitle = (id: string | null) => course.sections.find((s) => s.id === id)?.title;

  const fresh = decks
    .map((d) => ({ d, o: getOverview(courseId, d.id) }))
    .filter((x): x is { d: DocRecord; o: NonNullable<typeof x.o> } => Boolean(x.o) && prev?.covered[x.d.id] !== x.o!.createdAt);
  if (!fresh.length && prev) return prev;
  if (!fresh.length) throw new AiError("No lecture has an overview yet. Open a slide deck (or use Explain all) first: the summary is built from the lecture overviews.", 400);

  const freshIds = new Set(fresh.map((x) => x.d.id));
  // Lectures already in the summary: title only. Changed ones are sent again in full.
  const keptUnits = (prev?.units ?? []).filter((u) => order.has(u.docId) && !freshIds.has(u.docId));

  const text = [
    `<course name="${course.name}"${course.code ? ` code="${course.code}"` : ""}/>`,
    prev
      ? `<summary_so_far>\n<overview>\n${prev.overview}\n</overview>\n<lectures>\n${keptUnits.map((u) => `- doc_id=${u.docId}: ${u.title}`).join("\n")}\n</lectures>\n<themes>\n${prev.themes.map((t) => `- ${t.name}: ${t.description} [${t.docIds.filter((id) => order.has(id)).join(", ")}]`).join("\n")}\n</themes>\n</summary_so_far>`
      : "<summary_so_far>None yet: this is the first summary.</summary_so_far>",
    `<new_lectures>`,
    ...fresh.map(({ d, o }) =>
      [
        `<lecture doc_id="${d.id}" position="${(order.get(d.id) ?? 0) + 1} of ${decks.length}"${sectionTitle(d.sectionId) ? ` section="${sectionTitle(d.sectionId)}"` : ""} file="${d.title}">`,
        `Title: ${o.title}`,
        clip(o.summary, 2500),
        o.keyConcepts.length ? `Key concepts:\n${o.keyConcepts.slice(0, 12).map((k) => `- ${k.term}: ${clip(k.explanation, 240)}`).join("\n")}` : "",
        o.outline.length ? `Parts: ${o.outline.map((x) => x.title).join(" · ")}` : "",
        `</lecture>`,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
    `</new_lectures>`,
    "",
    language(courseId),
  ].join("\n");

  const { data, usage } = await callJson(summarySchema, summaryJsonSchema, { system: SUMMARY_SYSTEM, messages: [{ role: "user", content: text }] }, opts.signal);

  const known = (id: string) => order.has(id);
  const newUnits = data.new_units
    .filter((u) => freshIds.has(u.doc_id))
    .map((u) => ({ docId: u.doc_id, title: u.title, gist: u.gist, buildsOn: u.builds_on.filter((id) => known(id) && id !== u.doc_id) }));
  // A lecture the model skipped still gets a unit, from its own overview.
  for (const { d, o } of fresh) {
    if (!newUnits.some((u) => u.docId === d.id)) newUnits.push({ docId: d.id, title: o.title, gist: clip(o.summary, 400), buildsOn: [] });
  }
  const units = [...keptUnits, ...newUnits].sort((a, b) => (order.get(a.docId) ?? 0) - (order.get(b.docId) ?? 0));
  const covered: Record<string, string> = {};
  for (const u of units) {
    const o = getOverview(courseId, u.docId);
    if (o) covered[u.docId] = o.createdAt;
  }

  const summary: CourseSummaryDoc = {
    overview: data.overview,
    units,
    themes: data.themes.map((t) => ({ name: t.name, description: t.description, docIds: t.doc_ids.filter(known) })).filter((t) => t.name.trim()),
    covered,
    usage: prev && !opts.rebuild ? { ...usage, costUsd: prev.usage.costUsd + usage.costUsd } : usage,
    generatedBy: provenance(usage.model),
    updatedAt: new Date().toISOString(),
  };
  writeJson(file(courseId), summary);
  return summary;
}
