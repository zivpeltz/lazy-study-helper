// Course search on the server: loads the course from disk and keeps its index for a while.
// The search itself is in shared/study/search.ts.
import * as study from "../../shared/study/search.ts";
import { materialIndex } from "../retrieval/retrieve.ts";
import { getPages } from "../store/courses.ts";
import { getGlossary } from "../store/glossary.ts";
import { listNotes } from "../store/notes.ts";
import { allExplanations, homeworkSummaries } from "./collect.ts";
import type { SearchHit } from "../../shared/types.ts";

const cache = new Map<string, { at: number; index: study.SearchIndex }>();

/** Built per course and kept for a minute: searching as you type reuses it. */
function index(courseId: string): study.SearchIndex {
  const hit = cache.get(courseId);
  if (hit && Date.now() - hit.at < 60_000) return hit.index;
  const built = study.buildSearchIndex({
    decks: allExplanations(courseId).map((d) => ({ ...d, pages: getPages(courseId, d.doc.id) })),
    notes: listNotes(courseId),
    glossary: getGlossary(courseId),
    homework: homeworkSummaries(courseId),
  });
  cache.set(courseId, { at: Date.now(), index: built });
  return built;
}

export function invalidateSearch(courseId: string): void {
  cache.delete(courseId);
}

export const searchCourse = (courseId: string, query: string, limit?: number): SearchHit[] =>
  study.search(index(courseId), () => materialIndex(courseId), query, limit);

/** Slides only, best first (used to match exam questions to the lectures). */
export const searchSlides = (courseId: string, query: string, k?: number): study.SlideHit[] => study.searchSlides(index(courseId), query, k);
