// Translating the course dictionary into the course's language, for entries written in another
// one (made before the language was set, or by explanations in another language).
import { callJson } from "./client.ts";
import { expectedLanguage, languageCheck } from "./language.ts";
import { termsTranslateSchema, termsTranslateJsonSchema } from "./schemas.ts";
import { TERMS_TRANSLATE_SYSTEM } from "./prompts.ts";
import { getGlossary, replaceTerms } from "../store/glossary.ts";
import type { GlossaryEntry } from "../../shared/types.ts";

/** Entries per request: enough to be cheap, few enough that a long answer isn't cut off. */
const BATCH = 40;

/** The entries not in the course's explanation language (only told apart when the scripts differ). */
export function termsInOtherLanguage(courseId: string, entries = getGlossary(courseId)): GlossaryEntry[] {
  return entries.filter((e) => languageCheck(courseId, [e.term, e.definition])?.mismatch);
}

const running = new Map<string, Promise<{ translated: number }>>();

/** Translate every entry that isn't in the course's language. One AI request per 40 entries. */
export function translateDictionary(courseId: string): Promise<{ translated: number }> {
  const busy = running.get(courseId);
  if (busy) return busy;
  const job = (async () => {
    const target = expectedLanguage(courseId).name;
    if (!target) throw Object.assign(new Error("Pick the course's explanation language in its settings first"), { status: 400 });
    const todo = termsInOtherLanguage(courseId);
    let translated = 0;
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH).map((e) => ({ id: e.id, term: e.term, definition: e.definition }));
      const { data } = await callJson(termsTranslateSchema, termsTranslateJsonSchema, {
        system: TERMS_TRANSLATE_SYSTEM,
        max_tokens: 16000,
        effort: "low", // a faithful translation needs no deep reasoning
        messages: [{ role: "user", content: `Translate into ${target}:\n\n${JSON.stringify(batch, null, 2)}` }],
      });
      const ids = new Set(batch.map((b) => b.id));
      translated += replaceTerms(courseId, data.terms.filter((t) => ids.has(t.id) && t.term.trim() && t.definition.trim()));
    }
    return { translated };
  })().finally(() => running.delete(courseId));
  running.set(courseId, job);
  return job;
}
