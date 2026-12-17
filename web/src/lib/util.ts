import type { AiProvider, Course, DocRole, Provenance, SectionKind } from "../../../shared/types";

export const ROLE_LABEL: Record<DocRole, string> = {
  slides: "Slides",
  reading: "Reading",
  homework: "Homework",
  exam: "Exam",
  other: "Other",
};

export const ROLE_HINT: Record<DocRole, string> = {
  slides: "Presentations you'll read with AI explanations",
  reading: "Book chapters, notes, summaries: explanations cite these",
  homework: "Assignments and problem sets",
  exam: "Past exams and quizzes",
  other: "Syllabus and anything else",
};

export const KIND_LABEL: Record<SectionKind, string> = {
  lecture: "Lecture",
  tutorial: "Tutorial",
  week: "Week",
  topic: "Topic",
  other: "Section",
};

export const LANGUAGES = ["auto", "English", "Hebrew", "Arabic", "Russian", "Spanish", "French", "German", "Chinese"];

export const ACCEPT = ".pdf,.pptx,.ppt,.odp,.key,.pps,.ppsx,.docx,.doc,.odt,.rtf,.txt,.md,.png,.jpg,.jpeg";

export const money = (usd: number | null | undefined) =>
  usd == null ? "—" : usd < 0.01 ? `<$0.01` : usd < 1 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(2)}`;

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function hueStyle(hue: number | undefined): React.CSSProperties {
  return { ["--hue" as string]: String(hue ?? 262) } as React.CSSProperties;
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** "Tel Aviv University · Computer Science · Fall 2026": the course's details, as one line. */
export const courseByline = (c: Pick<Course, "university" | "faculty" | "term">) => [c.university, c.faculty, c.term].filter(Boolean).join(" · ");

const PROVIDER_LABEL: Record<AiProvider, string> = {
  api: "Anthropic API",
  "claude-code": "Claude subscription",
  openai: "OpenAI",
  gemini: "Gemini",
  compatible: "OpenAI-compatible server",
};

/** "Claude subscription · medium effort · app 0.1.5" */
export const provenanceLabel = (p: Provenance) =>
  [PROVIDER_LABEL[p.provider] ?? p.provider, p.effort ? `${p.effort} effort` : "", `app ${p.appVersion}`].filter(Boolean).join(" · ");

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export const cx = (...parts: (string | number | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

// ---- text direction ----
// `dir="auto"` goes by the *first* strong letter, so a Hebrew sentence that starts with an
// English term or a bit of code flips to left-to-right. Count letters instead, ignoring
// code spans, math and our [[p1]] markers.
const RTL_RE = /[֐-׿؀-ۿיִ-﷿ﹰ-﻿]/g;
const LTR_RE = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/g;

export function stripForDir(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\$[^$\n]*\$/g, " ")
    .replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, " ")
    .replace(/\[\[[^\]]*\]\]/g, " ");
}

/** "rtl" when right-to-left letters make up a good share of the text, else "ltr";
 *  `fallback` when there are no letters at all. */
export function textDir(text: string | null | undefined, fallback: "rtl" | "ltr" = "ltr"): "rtl" | "ltr" {
  if (!text) return fallback;
  const t = stripForDir(text);
  const rtl = (t.match(RTL_RE) ?? []).length;
  const ltr = (t.match(LTR_RE) ?? []).length;
  if (!rtl && !ltr) return fallback;
  // Hebrew prose routinely carries English terms; it is still Hebrew prose.
  return rtl >= ltr * 0.6 ? "rtl" : "ltr";
}
