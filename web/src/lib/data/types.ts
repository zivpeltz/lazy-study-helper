// What the screens need from wherever the courses live. The desktop app asks its server
// (data/server.ts); a version that keeps courses on the device implements the same interface.
import type {
  Course,
  CourseSummary,
  DocRecord,
  PageInfo,
  Progress,
  SlideExplanation,
  DeckOverview,
  ChatMessage,
  PublicSettings,
  JobInfo,
  DriveScan,
  ImportPlan,
  DocRole,
  SectionKind,
  GlossaryEntry,
  AiProvider,
  UpdateInfo,
  UpdateStatus,
  SlideNote,
  NoteListItem,
  SummaryState,
  QuizQuestion,
  QuizRecord,
  CardState,
  CardGrade,
  SearchHit,
  ExamMap,
  SharedMatch,
  HomeworkState,
  ExamState,
  ExamAttempt,
  ExamAnswer,
  HelpLevel,
  HelpRung,
} from "../../../../shared/types";
import type { DueCards } from "../../../../shared/study/quiz";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** What changed about an answer. null clears a field. */
export interface AnswerPatch {
  text?: string;
  picks?: number[];
  status?: ExamAnswer["status"] | null;
  opened?: HelpRung;
  mark?: ExamAnswer["mark"] | null;
}

export interface CourseDetail {
  course: Course;
  docs: DocRecord[];
  progress: Record<string, Progress>;
  explained: Record<string, number>;
  /** Per homework file: whether it has a summary, and which file holds its solution. */
  homework: Record<string, { summarized: boolean; solutionId: string | null }>;
  /** The same for each exam: whether it's ready to practise. */
  exams: Record<string, { prepared: boolean; solutionId: string | null }>;
  /** The language explanations should be in, and whether it's the course's choice, the default or detected. */
  language: { name: string | null; from: "course" | "default" | "detected" | "none" };
  /** What "Auto" resolves to for this course: the default language, else detected from the slides. */
  autoLanguage: { name: string | null; from: "course" | "default" | "detected" | "none" };
}

export interface DocDetail {
  doc: DocRecord;
  pages: PageInfo[];
  outline: { title: string; page: number; depth: number }[];
  progress: Progress | null;
}

export interface ExplainedList {
  items: { page: number; importance: string; title: string }[];
  stats: { pageCount: number; explained: number; avgCost: number | null };
  job: JobInfo | null;
}

/** What this version of the app can do. Screens hide what it can't: they never ask what device they run on. */
export interface Capabilities {
  /** Write explanations and lecture overviews, translate them, and update the course summary. */
  explain: boolean;
  /** Ask questions about a lecture. */
  ask: boolean;
  driveImport: boolean;
  /** Add files to a course. */
  upload: boolean;
  /** Create, change and delete courses, sections, files and dictionary terms. */
  editCourse: boolean;
  /** Choose the AI provider and model, and see its usage. */
  aiSettings: boolean;
  /** Check for new versions of the app and install them. */
  appUpdate: boolean;
  exportCourse: boolean;
  /** Open a course file, or add a classmate's explanations. */
  importCourse: boolean;
}

export interface PageImageRequest {
  courseId: string;
  docId: string;
  /** 1-based. */
  page: number;
  /** Wanted width in pixels; the source may give the nearest it has. */
  width?: number;
  /** How many times this image has failed already, so a retry isn't answered from a cache. */
  attempt?: number;
}

/** An image ready for an <img>. Call release when it's no longer shown: it may be an object URL holding memory. */
export interface LoadedImage {
  url: string;
  release: () => void;
}

export interface DataSource {
  capabilities: Capabilities;

  settings: () => Promise<PublicSettings>;
  update: (force?: boolean) => Promise<UpdateInfo>;
  updateStatus: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<UpdateStatus>;
  saveSettings: (s: Record<string, unknown>) => Promise<PublicSettings>;
  planUsage: () => Promise<{
    provider: "api" | "claude-code";
    plan: { updatedAt: string; status: string; windows: Record<string, { utilization: number; resetsAt: number | null; status: string }> } | null;
  }>;
  genProgress: (courseId: string, docId: string, page: number) => Promise<{ phase: "overview" | "reading" | "thinking" | "writing"; chars: number; expected: number; startedAt: number } | null>;
  claudeCode: () => Promise<{ available: boolean; loggedIn: boolean; plan: string | null; version: string | null; error?: string; models: { id: string; name: string }[] }>;
  testKey: (apiKey?: string, provider?: AiProvider, baseUrl?: string) => Promise<{ ok: boolean; models: { id: string; name: string }[] }>;

  courses: () => Promise<CourseSummary[]>;
  course: (id: string) => Promise<CourseDetail>;
  /** Where to download the course as a file. Only with the exportCourse capability. */
  exportUrl: (id: string, opts?: { chats?: boolean; notes?: boolean; explanationsOnly?: boolean }) => string;
  importExplanations: (courseId: string, file: File) => Promise<{ matches: SharedMatch[]; decks: number }>;
  importCourse: (file: File) => Promise<Course>;
  createCourse: (body: Partial<Course>) => Promise<Course>;
  updateCourse: (id: string, body: Partial<Course>) => Promise<Course>;
  deleteCourse: (id: string) => Promise<{ ok: boolean }>;

  notes: (courseId: string) => Promise<NoteListItem[]>;
  docNotes: (courseId: string, docId: string) => Promise<Record<string, SlideNote>>;
  saveNote: (courseId: string, docId: string, page: number, text: string) => Promise<SlideNote | null>;

  summary: (courseId: string) => Promise<SummaryState>;
  updateSummary: (courseId: string, rebuild?: boolean) => Promise<SummaryState>;

  quiz: (courseId: string, scope: { docId?: string; sectionId?: string; n?: number }) => Promise<{ questions: QuizQuestion[]; total: number; records: Record<string, QuizRecord> }>;
  answerQuiz: (courseId: string, id: string, right: boolean) => Promise<QuizRecord>;
  cards: (courseId: string) => Promise<DueCards>;
  reviewCard: (courseId: string, id: string, grade: CardGrade) => Promise<CardState>;
  resetStudy: (courseId: string, what: "cards" | "quiz") => Promise<{ ok: true }>;
  search: (courseId: string, q: string) => Promise<SearchHit[]>;
  exams: (courseId: string) => Promise<ExamMap>;

  addSection: (courseId: string, title: string, kind: SectionKind) => Promise<{ id: string }>;
  updateSection: (courseId: string, sectionId: string, body: { title?: string; kind?: SectionKind; index?: number }) => Promise<Course>;
  deleteSection: (courseId: string, sectionId: string) => Promise<{ ok: boolean }>;

  upload: (courseId: string, files: File[], role: DocRole, sectionId: string | null) => Promise<{ added: { doc: DocRecord; job: JobInfo }[]; errors: { name: string; error: string }[] }>;
  doc: (courseId: string, docId: string) => Promise<DocDetail>;
  updateDoc: (courseId: string, docId: string, body: Partial<Pick<DocRecord, "title" | "role" | "sectionId" | "order" | "solutionId">>) => Promise<DocRecord>;
  deleteDoc: (courseId: string, docId: string) => Promise<{ ok: boolean }>;
  reprocess: (courseId: string, docId: string) => Promise<JobInfo>;
  markViewed: (courseId: string, docId: string, page: number) => Promise<Progress>;
  /** A page drawn as an image. Screens use <PageImage>, which also releases it. */
  loadPageImage: (r: PageImageRequest) => Promise<LoadedImage>;
  /** An address that opens the document in a new tab, or null when there is none. */
  docFileUrl: (courseId: string, docId: string) => string | null;

  overview: (courseId: string, docId: string) => Promise<DeckOverview | null>;
  makeOverview: (courseId: string, docId: string, force?: boolean) => Promise<DeckOverview>;
  homework: (courseId: string, docId: string) => Promise<HomeworkState>;
  /** Write (or rewrite) a homework's summary, in the background. */
  summarizeHomework: (courseId: string, docId: string) => Promise<JobInfo>;
  exam: (courseId: string, docId: string) => Promise<ExamState>;
  /** Find an exam's questions and write their help, answers and marking guide, in the background. */
  prepareExam: (courseId: string, docId: string) => Promise<JobInfo>;
  startExam: (courseId: string, docId: string, opts?: { only?: string[]; help?: HelpLevel }) => Promise<ExamAttempt>;
  setExamHelp: (courseId: string, docId: string, help: HelpLevel) => Promise<ExamAttempt>;
  saveExamAnswer: (courseId: string, docId: string, itemId: string, patch: AnswerPatch) => Promise<ExamAttempt>;
  /** Have the AI mark written answers. */
  markExam: (courseId: string, docId: string, ids: string[]) => Promise<ExamAttempt>;
  glossary: (courseId: string) => Promise<{
    entries: GlossaryEntry[];
    docs: Record<string, string>;
    /** Entries not in the course's explanation language, when there are any. */
    language: { expected: string; otherIds: string[] } | null;
  }>;
  translateGlossary: (courseId: string) => Promise<{ translated: number }>;
  updateTerm: (courseId: string, id: string, body: { term?: string; definition?: string }) => Promise<GlossaryEntry>;
  deleteTerm: (courseId: string, id: string) => Promise<{ ok: true }>;
  explained: (courseId: string, docId: string) => Promise<ExplainedList>;
  explanation: (courseId: string, docId: string, page: number) => Promise<SlideExplanation | null>;
  translateExplanation: (courseId: string, docId: string, page: number) => Promise<SlideExplanation>;
  explain: (courseId: string, docId: string, page: number, force?: boolean) => Promise<SlideExplanation>;
  explainAll: (courseId: string, docId: string) => Promise<JobInfo>;

  chat: (courseId: string, docId: string) => Promise<{ messages: ChatMessage[]; costUsd: number }>;
  clearChat: (courseId: string, docId: string) => Promise<{ ok: boolean }>;
  /** Ask a question about a lecture from slide `page`; streams the answer through onDelta. */
  streamChat: (courseId: string, docId: string, page: number, question: string, onDelta: (t: string) => void, signal?: AbortSignal) => Promise<ChatMessage>;

  jobs: (courseId?: string) => Promise<JobInfo[]>;
  job: (id: string) => Promise<JobInfo>;
  cancelJob: (id: string) => Promise<{ ok: boolean }>;

  driveScan: (url: string) => Promise<JobInfo>;
  drivePlan: (scan: DriveScan, courseId?: string) => Promise<{ plan: ImportPlan; ai: boolean; aiError?: string; refresh?: boolean }>;
  driveImport: (scan: DriveScan, plan: ImportPlan, courseId?: string) => Promise<JobInfo>;
}
