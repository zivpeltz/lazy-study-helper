// Types shared by the server and the web UI.
import type { Block } from "./blocks/index.ts";

export type DocRole = "slides" | "reading" | "homework" | "exam" | "other";
export type SectionKind = "lecture" | "tutorial" | "week" | "topic" | "other";

export interface Section {
  id: string;
  title: string;
  kind: SectionKind;
  createdAt: string;
}

export interface Course {
  id: string;
  name: string;
  code?: string;
  description?: string;
  /** Hue 0-360 used for the course's accent color. */
  hue: number;
  /** "auto" = same language as the slides; otherwise a language name such as "English" or "Hebrew". */
  explanationLanguage: string;
  sections: Section[];
  createdAt: string;
  updatedAt: string;
  /** Stable id that travels with the course through export and import (the local `id` doesn't),
   *  so copies of the same course shared between people can be recognized as one. */
  uid?: string;
  university?: string;
  /** Faculty or department, e.g. "Computer Science". */
  faculty?: string;
  lecturer?: string;
  /** When the course ran, e.g. "Fall 2026" or "2026 Semester A". */
  term?: string;
  /** Free tags for browsing, lowercase. */
  tags?: string[];
  /** Set when this copy was opened from a course file. */
  importedFrom?: { exportedAt?: string; appVersion?: string; importedAt: string };
  /** The Google Drive folder the course was imported from; "Check Drive" looks there for new files. */
  source?: { type: "drive"; folderId: string; url: string; checkedAt?: string };
}

export type DocStatus = "queued" | "processing" | "ready" | "error";

export interface DocRecord {
  id: string;
  courseId: string;
  /** null = course-wide (e.g. the course book). */
  sectionId: string | null;
  role: DocRole;
  title: string;
  originalName: string;
  /** Extension of the stored original, e.g. ".pptx". */
  ext: string;
  status: DocStatus;
  error?: string;
  pageCount: number;
  /** Width/height of page 1 in PDF points, for layout before images load. */
  aspect?: number;
  /** "pdf" when we have a PDF to render; "text" for plain text / markdown material. */
  kind: "pdf" | "text";
  hasText: boolean;
  createdAt: string;
  order: number;
  source?: { type: "upload" } | { type: "drive"; fileId: string; path: string };
  /** Homework and exams: the file with its solution. Missing = matched by file name; null = none, chosen by the user. */
  solutionId?: string | null;
}

/** A text block on a page: coordinates normalized 0..1 from the top-left. */
export interface TextBlock {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

export interface PageInfo {
  index: number; // 0-based
  width: number; // PDF points
  height: number;
  text: string;
  blocks: TextBlock[];
}

export interface Chunk {
  id: string;
  docId: string;
  page: number; // 1-based
  pageEnd: number;
  heading?: string;
  text: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Pointer {
  n: number;
  label: string;
  note: string;
  /** Normalized boxes on the slide (union of text blocks, or the model's own box). */
  boxes: Box[];
}

export interface Citation {
  n: number;
  docId: string;
  docTitle: string;
  page: number;
  pageEnd: number;
  heading?: string;
  quote: string;
  note: string;
}

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

/** What made an AI result: the provider, model and effort at the time, and the app version. */
export interface Provenance {
  provider: AiProvider;
  model: string;
  effort?: Effort;
  appVersion: string;
}

export type Importance = "core" | "supporting" | "skippable";

export interface SlideExplanation {
  docId: string;
  page: number; // 1-based
  slideTitle: string;
  tldr: string;
  /** Markdown. Pointer markers look like [[p1]], citation markers like [[c1]]. */
  explanation: string;
  importance: Importance;
  pointers: Pointer[];
  citations: Citation[];
  keyTerms: { term: string; definition: string }[];
  checkYourself: { question: string; answer: string } | null;
  usage: Usage;
  createdAt: string;
  usedMaterial: boolean;
  /** Part of a step-by-step sequence of slides (the first slide explains the whole of it). */
  sequence?: SlideSequence;
  /** What wrote it (missing on stubs and on explanations from before this was recorded). */
  generatedBy?: Provenance;
  /** What translated it, when it was translated. */
  translatedBy?: Provenance;
  /** Copied from someone else's shared explanations, matched to this deck by its slides' text. */
  sharedFrom?: { courseName: string; exportedAt?: string };
  /** A skippable slide noted without asking the AI. */
  stub?: boolean;
  /** Added when served (not stored): the course's language and whether this one differs. */
  language?: { expected: string; mismatch: boolean } | null;
}

export interface DeckOverview {
  docId: string;
  title: string;
  summary: string; // markdown
  keyConcepts: { term: string; explanation: string }[];
  prerequisites: string[];
  outline: { page: number; title: string }[];
  relevantMaterial: { docId: string; docTitle: string; fromPage: number; toPage: number; why: string }[];
  searchTerms: string[];
  /** Slides with nothing to learn: they get a short note instead of an AI explanation. */
  skippable?: number[];
  /** Slides that carry a main idea: explained at the user's effort; the rest at low effort.
   *  Missing on overviews written before this was added (then every slide gets the user's effort). */
  core?: number[];
  /** Runs of slides that build one thing step by step: explained once, then step by step. */
  sequences?: SlideSequence[];
  usage: Usage;
  generatedBy?: Provenance;
  createdAt: string;
}

export interface SlideSequence {
  first: number;
  last: number;
  title: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  at: string;
  /** On a question: the slide the student was viewing when they asked it. */
  page?: number;
}

export interface Progress {
  lastPage: number;
  viewed: number[];
  updatedAt: string;
}

export type ImageDetail = "standard" | "high";
export type Effort = "low" | "medium" | "high";

/** "api": Anthropic API key · "claude-code": the local Claude Code CLI (Claude subscription) ·
 *  "openai": OpenAI API key · "gemini": Google Gemini API key ·
 *  "compatible": any OpenAI-compatible server (OpenRouter, Ollama, LM Studio, Groq, DeepSeek…). */
export type AiProvider = "api" | "claude-code" | "openai" | "gemini" | "compatible";

export interface PublicSettings {
  provider: AiProvider;
  claudeCodeAvailable: boolean;
  /** True when explanations can be generated with the current provider. */
  aiReady: boolean;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  /** A hint of each saved key (never the key itself), or null. */
  keys: { api: string | null; openai: string | null; gemini: string | null; compatible: string | null };
  compatibleBaseUrl: string;
  /** Model of the current provider. */
  model: string;
  /** Chosen (or default) model per provider. */
  models: Record<AiProvider, string>;
  effort: Effort;
  imageDetail: ImageDetail;
  prefetchAhead: number;
  defaultLanguage: string;
  hasGoogleApiKey: boolean;
  dataDir: string;
  sofficeAvailable: boolean;
  /** Microsoft PowerPoint is installed and converts presentations (Windows only). */
  powerPointAvailable: boolean;
}

export interface JobInfo {
  id: string;
  type: "process-doc" | "drive-import" | "explain-deck" | "drive-scan" | "summarize-homework" | "prepare-exam";
  title: string;
  courseId?: string;
  docId?: string;
  status: "running" | "done" | "error" | "cancelled";
  done: number;
  total: number;
  message: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
  costUsd?: number;
  result?: unknown;
}

// ---- Google Drive import ----

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  /** Folder path from the root, e.g. "Lectures/Week 3". Empty for root. */
  path: string;
  isFolder: boolean;
  importable: boolean;
}

export interface DriveScan {
  rootId: string;
  rootName: string;
  url: string;
  files: DriveFile[];
}

export interface ImportPlanItem {
  fileId: string;
  name: string;
  path: string;
  /** Section index in plan.sections, or -1 for course-wide. */
  section: number;
  role: DocRole | "skip";
}

export interface ImportPlan {
  courseName: string;
  /** `id` marks a section that already exists in the course (when checking for new files). */
  sections: { title: string; kind: SectionKind; id?: string }[];
  items: ImportPlanItem[];
  notes: string;
}

export interface CourseSummary extends Course {
  docCount: number;
  slideDecks: number;
  pagesTotal: number;
  pagesViewed: number;
  explainedPages: number;
}

/** One entry of a course's dictionary of terms, collected from the explanations. */
export interface GlossaryEntry {
  id: string;
  term: string;
  aliases: string[];
  definition: string;
  /** Slides where the term was defined or used, first one first (at most 12). */
  sources: { docId: string; page: number }[];
  updatedAt: string;
}

// ---------- app updates ----------

/** How this copy was installed: decides how it updates. "source" = `npm start` from a checkout. */
export type InstallKind = "exe" | "dmg" | "appimage" | "rpm" | "deb" | "source" | "manual";

export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  publishedAt: string;
  releaseUrl: string;
  kind: InstallKind;
  /** This copy can download and install the update itself. */
  canInstall: boolean;
  /** Download size in bytes, when there's a file for this computer. */
  size: number | null;
  /** Set when GitHub couldn't be asked: `latest` is then empty and `available` false. */
  error?: string;
}

export type UpdateStatus =
  | { state: "idle" }
  | { state: "downloading"; received: number; total: number }
  | { state: "installing" }
  | { state: "restarting" }
  /** Mac: the disk image is open, for dragging the new app into Applications. */
  | { state: "opened"; file: string }
  | { state: "error"; error: string };

// ---------- notes ----------

/** Your own note on a slide (private: left out of exports unless you include them). */
export interface SlideNote {
  text: string;
  updatedAt: string;
}

export interface NoteListItem {
  docId: string;
  docTitle: string;
  page: number;
  text: string;
  updatedAt: string;
}

// ---------- course summary ----------

/** One lecture's place in the course summary. */
export interface SummaryUnit {
  docId: string;
  title: string;
  /** Markdown, 2-4 sentences: what this lecture adds to the course. */
  gist: string;
  /** Earlier lectures this one builds on. */
  buildsOn: string[];
}

/** A summary of the course so far, built lecture by lecture from the lecture overviews. */
export interface CourseSummaryDoc {
  /** Markdown: what the course is about and where it has got to. */
  overview: string;
  units: SummaryUnit[];
  themes: { name: string; description: string; docIds: string[] }[];
  /** Each covered deck, with the date of the overview it was written from. */
  covered: Record<string, string>;
  usage: Usage;
  generatedBy?: Provenance;
  updatedAt: string;
}

export interface SummaryState {
  summary: CourseSummaryDoc | null;
  /** Decks whose overview is new or changed since the summary was written. */
  pending: { docId: string; title: string }[];
  /** Slide decks that have no lecture overview yet (opening them or Explain all makes one). */
  missingOverview: { docId: string; title: string }[];
}

// ---------- study: quiz and flashcards ----------

export interface QuizQuestion {
  /** docId:page */
  id: string;
  docId: string;
  docTitle: string;
  sectionId: string | null;
  page: number;
  slideTitle: string;
  question: string;
  answer: string;
}

/** Spaced repetition state of one card (SM-2 style). */
export interface CardState {
  /** Days until the next review. */
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  due: string;
  lastAt: string;
}

export interface QuizRecord {
  right: number;
  wrong: number;
  lastAt: string;
  lastRight: boolean;
}

export interface StudyState {
  cards: Record<string, CardState>;
  quiz: Record<string, QuizRecord>;
}

export type CardGrade = "again" | "hard" | "good" | "easy";

// ---------- search ----------

export interface SearchHit {
  kind: "slide" | "note" | "term" | "material" | "homework";
  docId?: string;
  docTitle?: string;
  page?: number;
  /** Slide title, term name or material heading. */
  title: string;
  snippet: string;
  score: number;
  termId?: string;
  /** On homework: the exercise to open. */
  exerciseId?: string;
}

// ---------- homework summaries ----------

/** How an exercise is drawn. The AI picks one per exercise; see shared/study/homework.ts. */
export type HomeworkLayout = "cards" | "staircase" | "proof" | "blueprint" | "sheet" | "lab" | "argument" | "spec";

/** A strip of a page, 0..1 from its top. */
export interface HomeworkPlace {
  page: number; // 1-based
  top: number;
  bottom: number;
}

export interface HomeworkSlide {
  docId: string;
  docTitle: string;
  page: number;
  title: string;
}

export interface HomeworkPart {
  /** As the homework names it: "a", "2.1", "ג". */
  label: string;
  asked: string;
  answer: string;
  keyIdea: string;
  /** Whether the answer comes from the solution file or was worked out by the AI. */
  source: "solution" | "ai";
  where: HomeworkPlace[];
  /** Earlier parts it uses (their labels), and what it takes from them. */
  uses: string[];
  takes: string;
  /** Multiple choice and true/false. */
  options: { text: string; correct: boolean; why: string }[];
  /** Shown after the answer: a plot, a derivation, a tree… See shared/blocks/. */
  blocks?: Block[];
}

export interface HomeworkExercise {
  id: string;
  label: string;
  title: string;
  topic: string;
  gist: string;
  layout: HomeworkLayout;
  layoutReason: string;
  where: HomeworkPlace[];
  slides: HomeworkSlide[];
  parts: HomeworkPart[];
  proof?: { claim: string; moves: { move: string; why: string; trick: boolean }[] };
  blueprint?: { built: string; pieces: { name: string; role: string; from: string[] }[]; tricky: string[]; code?: { caption: string; language: string; text: string } };
  lab?: { question: string; method: string; result: string; meaning: string };
  argument?: { prompt: string; position: string; pro: string[]; con: string[] };
  spec?: { given: string[]; requirements: { what: string; detail: string }[]; submit: string[]; traps: string[] };
}

export interface HomeworkSummary {
  docId: string;
  title: string;
  whatHappened: string;
  taught: { idea: string; slides: HomeworkSlide[] }[];
  exercises: HomeworkExercise[];
  /** The solution file it was written with. */
  solutionId: string | null;
  usage: Usage;
  generatedBy?: Provenance;
  createdAt: string;
}

export interface HomeworkState {
  summary: HomeworkSummary | null;
  solutionId: string | null;
  /** The solution file was added or changed after the summary was written. */
  stale: boolean;
}

// ---------- past exams ----------

export interface ExamQuestionMatch {
  docId: string;
  docTitle: string;
  page: number;
  slideTitle: string;
  score: number;
}

export interface ExamQuestion {
  n: string;
  page: number;
  text: string;
  matches: ExamQuestionMatch[];
}

export interface ExamMap {
  exams: { docId: string; title: string; questions: ExamQuestion[] }[];
  /** How many exam questions point at each slide deck, most examined first. */
  byDeck: { docId: string; title: string; questions: number }[];
}

// ---------- sharing explanations ----------

export interface SharedMatch {
  docId: string;
  docTitle: string;
  matchedPages: number;
  copied: number;
}

// ---------- practising exams ----------

/** How a question is answered; see web/src/components/exam/inputs.tsx. */
export type ExamInput =
  | { kind: "text" | "math" | "code" }
  | { kind: "number"; value: number; unit: string }
  | { kind: "choice"; options: { text: string; correct: boolean }[] }
  | { kind: "order"; steps: string[] };

/** One thing to answer: a question, or one part of it. */
export interface ExamItem {
  id: string;
  /** The question it belongs to, e.g. "2", and its own label within it, e.g. "b" (empty without parts). */
  question: string;
  part: string;
  /** Text shared by the question's parts. */
  stem: string;
  asked: string;
  /** Shown with the question when its text alone isn't enough. */
  figure: boolean;
  where: HomeworkPlace[];
  points: number;
  input: ExamInput;
  topic: string;
  nudge: string;
  firstStep: string;
  keyIdea: string;
  slides: HomeworkSlide[];
  /** The slides were only matched by keywords. */
  slidesWeak: boolean;
  readings: { docId: string; docTitle: string; page: number; pageEnd: number; heading?: string; quote: string }[];
  answer: string;
  blocks?: Block[];
  source: "solution" | "ai";
  guide: { what: string; points: number }[];
}

export interface ExamPaper {
  docId: string;
  instructions: string;
  minutes: number | null;
  rule: string;
  items: ExamItem[];
  solutionId: string | null;
  usage: Usage;
  generatedBy?: Provenance;
  createdAt: string;
}

/** What the help corner can reveal, least first. */
export type HelpRung = "nudge" | "topic" | "material" | "step" | "idea" | "answer";
/** No help · ask first · the material always open. */
export type HelpLevel = "none" | "ask" | "open";

export interface ExamMark {
  points: number;
  by: "self" | "ai" | "auto";
  feedback?: string;
  missing?: string[];
}

export interface ExamAnswer {
  text?: string;
  /** Choice: the options picked. Order: the steps' positions, as arranged. */
  picks?: number[];
  status?: "done" | "later";
  /** Help opened before the answer was checked. */
  opened?: HelpRung[];
  mark?: ExamMark;
  updatedAt: string;
}

export interface ExamAttempt {
  /** Which version of the paper it's for (its createdAt). */
  paper: string;
  startedAt: string;
  help: HelpLevel;
  /** Only these questions (a retry); missing = the whole exam. */
  only?: string[];
  answers: Record<string, ExamAnswer>;
}

export interface ExamState {
  paper: ExamPaper | null;
  attempt: ExamAttempt | null;
  solutionId: string | null;
  stale: boolean;
}
