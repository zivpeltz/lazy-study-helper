// Which language a course is taught in, judged from the text of all its slides.
// Used when the course's explanation language is "auto", so every slide is explained in
// the same language, even a slide that happens to be all English (code, a diagram, a title)
// in a Hebrew course.
import { getCourse, getPages, listDocs } from "../store/courses.ts";
import { getSettings } from "../store/settings.ts";

const SCRIPTS: { name: string; re: RegExp }[] = [
  { name: "Hebrew", re: /[֐-׿]/g },
  { name: "Arabic", re: /[؀-ۿݐ-ݿ]/g },
  { name: "Russian", re: /[Ѐ-ӿ]/g },
  { name: "Greek", re: /[Ͱ-Ͽ]/g },
  { name: "Chinese", re: /[一-鿿]/g },
  { name: "Japanese", re: /[぀-ヿ]/g },
  { name: "Korean", re: /[가-힯]/g },
  { name: "Thai", re: /[฀-๿]/g },
];

const ENGLISH_WORDS = new Set("the of and to in is are for that with on as by this be from it an or we can if not".split(" "));

const cache = new Map<string, string | null>();

function count(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0;
}

/** The course's main language as a name ("Hebrew", "English", …), or null if it can't be told. */
export function courseLanguage(courseId: string): string | null {
  const docs = listDocs(courseId).filter((d) => d.status === "ready");
  const slides = docs.filter((d) => d.role === "slides");
  const pick = slides.length ? slides : docs;
  if (!pick.length) return null;
  const key = `${courseId}:${pick.map((d) => d.id).sort().join(",")}`;
  if (cache.has(key)) return cache.get(key)!;

  let text = "";
  for (const d of pick) {
    try {
      for (const p of getPages(courseId, d.id)) text += p.text + "\n";
    } catch {
      /* a file without extracted text */
    }
    if (text.length > 400_000) break; // plenty to judge by
  }

  const latin = count(text, /[A-Za-zÀ-ɏ]/g);
  let best: { name: string; n: number } | null = null;
  for (const s of SCRIPTS) {
    const n = count(text, s.re);
    if (!best || n > best.n) best = { name: s.name, n };
  }
  let lang: string | null = null;
  // Courses in Hebrew, Arabic, etc. still carry lots of English (code, formulas, terms),
  // so another script wins with a fair share of the letters rather than a majority.
  if (best && best.n >= 200 && best.n >= 0.2 * (best.n + latin)) lang = best.name;
  else if (latin >= 200) {
    const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
    const english = words.filter((w) => ENGLISH_WORDS.has(w)).length;
    if (words.length && english / words.length > 0.04) lang = "English";
  }
  cache.set(key, lang);
  return lang;
}

// ---------------------------------------------------------------------------
// Which language explanations should be in, and which one an explanation is in.
// ---------------------------------------------------------------------------

/** The language a course's explanations should be written in, and where that came from. */
export function expectedLanguage(
  courseId: string,
  opts: { ignoreCourse?: boolean } = {},
): { name: string | null; from: "course" | "default" | "detected" | "none" } {
  const course = getCourse(courseId);
  if (!opts.ignoreCourse && course.explanationLanguage && course.explanationLanguage !== "auto") return { name: course.explanationLanguage, from: "course" };
  const def = getSettings().defaultLanguage;
  if (def && def !== "auto") return { name: def, from: "default" };
  const detected = courseLanguage(courseId);
  return detected ? { name: detected, from: "detected" } : { name: null, from: "none" };
}

type Script = "Hebrew" | "Arabic" | "Cyrillic" | "Greek" | "Han" | "Kana" | "Hangul" | "Thai" | "Latin";

const SCRIPT_OF_LANGUAGE: Record<string, Script> = {
  hebrew: "Hebrew", עברית: "Hebrew", yiddish: "Hebrew",
  arabic: "Arabic", persian: "Arabic", farsi: "Arabic", urdu: "Arabic",
  russian: "Cyrillic", ukrainian: "Cyrillic", bulgarian: "Cyrillic", serbian: "Cyrillic",
  greek: "Greek", chinese: "Han", mandarin: "Han", japanese: "Kana", korean: "Hangul", thai: "Thai",
  english: "Latin", spanish: "Latin", french: "Latin", german: "Latin", italian: "Latin", portuguese: "Latin",
  dutch: "Latin", polish: "Latin", turkish: "Latin", swedish: "Latin", norwegian: "Latin", danish: "Latin",
  finnish: "Latin", czech: "Latin", romanian: "Latin", hungarian: "Latin", indonesian: "Latin", vietnamese: "Latin",
};

const SCRIPT_RE: [Exclude<Script, "Latin">, RegExp][] = [
  ["Hebrew", /[֐-׿]/g],
  ["Arabic", /[؀-ۿݐ-ݿ]/g],
  ["Cyrillic", /[Ѐ-ӿ]/g],
  ["Greek", /[Ͱ-Ͽ]/g],
  ["Han", /[一-鿿]/g],
  ["Kana", /[぀-ヿ]/g],
  ["Hangul", /[가-힯]/g],
  ["Thai", /[฀-๿]/g],
];

/** The script an explanation is written in, ignoring code, math and markers
 *  (a Hebrew explanation is still full of English terms and formulas). */
function writtenScript(text: string): Script | null {
  const prose = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\$[^$\n]*\$/g, " ")
    .replace(/\[\[[^\]]*\]\]/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const latin = count(prose, /[A-Za-zÀ-ɏ]/g);
  let best: [Script, number] | null = null;
  for (const [name, re] of SCRIPT_RE) {
    const n = count(prose, re);
    if (!best || n > best[1]) best = [name, n];
  }
  if (best && best[1] >= 20 && best[1] >= 0.25 * (best[1] + latin)) return best[0];
  return latin >= 30 ? "Latin" : null;
}

/** Is a saved explanation in a different language than the course's? Only judged when the
 *  scripts differ (Hebrew vs English is clear; French vs English isn't told apart). */
export function languageCheck(courseId: string, parts: string[]): { expected: string; mismatch: boolean } | null {
  const { name } = expectedLanguage(courseId);
  if (!name) return null;
  const want = SCRIPT_OF_LANGUAGE[name.trim().toLowerCase()];
  const got = writtenScript(parts.join("\n"));
  if (!want || !got) return null;
  return { expected: name, mismatch: want !== got };
}
