// Courses kept by the app's own server (the desktop app): every call goes to /api.
import type {
  Course,
  CourseSummary,
  DocRecord,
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
} from "../../../../shared/types";
import { ApiError, type Capabilities, type CourseDetail, type DataSource, type DocDetail, type ExplainedList } from "./types";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await fetch(`/api${url}`, init);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status, data?.code);
  return data as T;
}

const c = (courseId: string) => `/courses/${courseId}`;
const d = (courseId: string, docId: string) => `${c(courseId)}/docs/${docId}`;

/** Ask a question about a lecture from slide `page`; streams the answer through onDelta. */
async function streamChat(
  courseId: string,
  docId: string,
  page: number,
  question: string,
  onDelta: (t: string) => void,
  signal?: AbortSignal,
): Promise<ChatMessage> {
  const res = await fetch(`/api${d(courseId, docId)}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, page }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.error ?? "Chat failed", res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, "");
      buf = buf.slice(i + 2);
      if (!line) continue;
      const evt = JSON.parse(line);
      if (evt.delta) onDelta(evt.delta);
      if (evt.error) throw new ApiError(evt.error, 500);
      if (evt.done) return evt.message as ChatMessage;
    }
  }
  throw new ApiError("The answer stream ended early", 500);
}

const ALL: Capabilities = {
  explain: true,
  ask: true,
  driveImport: true,
  upload: true,
  editCourse: true,
  aiSettings: true,
  appUpdate: true,
  exportCourse: true,
  importCourse: true,
};

export const serverSource: DataSource = {
  capabilities: ALL,

  settings: () => req<PublicSettings>("GET", "/settings"),
  update: (force = false) => req<UpdateInfo>("GET", `/update${force ? "?force=1" : ""}`),
  updateStatus: () => req<UpdateStatus>("GET", "/update/status"),
  installUpdate: () => req<UpdateStatus>("POST", "/update/install"),
  saveSettings: (s: Record<string, unknown>) => req<PublicSettings>("PUT", "/settings", s),
  planUsage: () =>
    req<{ provider: "api" | "claude-code"; plan: { updatedAt: string; status: string; windows: Record<string, { utilization: number; resetsAt: number | null; status: string }> } | null }>(
      "GET",
      "/settings/usage",
    ),
  genProgress: (courseId: string, docId: string, page: number) =>
    req<{ phase: "overview" | "reading" | "thinking" | "writing"; chars: number; expected: number; startedAt: number } | null>(
      "GET",
      `${d(courseId, docId)}/explanations/${page}/progress`,
    ),
  claudeCode: () =>
    req<{ available: boolean; loggedIn: boolean; plan: string | null; version: string | null; error?: string; models: { id: string; name: string }[] }>("GET", "/settings/claude-code"),
  testKey: (apiKey?: string, provider: AiProvider = "api", baseUrl?: string) =>
    req<{ ok: boolean; models: { id: string; name: string }[] }>("POST", "/settings/test", { apiKey, provider, baseUrl }),

  courses: () => req<CourseSummary[]>("GET", "/courses"),
  course: (id: string) => req<CourseDetail>("GET", c(id)),
  exportUrl: (id: string, opts: { chats?: boolean; notes?: boolean; explanationsOnly?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (opts.chats) q.set("chats", "1");
    if (opts.notes) q.set("notes", "1");
    if (opts.explanationsOnly) q.set("explanations", "1");
    return `/api${c(id)}/export${q.size ? `?${q}` : ""}`;
  },
  importExplanations: async (courseId: string, file: File): Promise<{ matches: SharedMatch[]; decks: number }> => {
    const form = new FormData();
    form.append("file", file);
    return req("POST", `${c(courseId)}/import-explanations`, form);
  },

  notes: (courseId: string) => req<NoteListItem[]>("GET", `${c(courseId)}/notes`),
  docNotes: (courseId: string, docId: string) => req<Record<string, SlideNote>>("GET", `${d(courseId, docId)}/notes`),
  saveNote: (courseId: string, docId: string, page: number, text: string) => req<SlideNote | null>("PUT", `${d(courseId, docId)}/notes/${page}`, { text }),

  summary: (courseId: string) => req<SummaryState>("GET", `${c(courseId)}/summary`),
  updateSummary: (courseId: string, rebuild = false) => req<SummaryState>("POST", `${c(courseId)}/summary`, { rebuild }),

  quiz: (courseId: string, scope: { docId?: string; sectionId?: string; n?: number }) => {
    const q = new URLSearchParams();
    if (scope.docId) q.set("docId", scope.docId);
    if (scope.sectionId) q.set("sectionId", scope.sectionId);
    q.set("n", String(scope.n ?? 10));
    return req<{ questions: QuizQuestion[]; total: number; records: Record<string, QuizRecord> }>("GET", `${c(courseId)}/study/quiz?${q}`);
  },
  answerQuiz: (courseId: string, id: string, right: boolean) => req<QuizRecord>("POST", `${c(courseId)}/study/quiz/${encodeURIComponent(id)}`, { right }),
  cards: (courseId: string) =>
    req<{ cards: { entry: GlossaryEntry; state: CardState | null }[]; due: number; fresh: number; total: number; nextDue: string | null }>("GET", `${c(courseId)}/study/cards`),
  reviewCard: (courseId: string, id: string, grade: CardGrade) => req<CardState>("POST", `${c(courseId)}/study/cards/${id}`, { grade }),
  resetStudy: (courseId: string, what: "cards" | "quiz") => req<{ ok: true }>("POST", `${c(courseId)}/study/reset`, { what }),

  search: (courseId: string, q: string) => req<SearchHit[]>("GET", `${c(courseId)}/search?q=${encodeURIComponent(q)}`),
  exams: (courseId: string) => req<ExamMap>("GET", `${c(courseId)}/exams`),
  importCourse: async (file: File): Promise<Course> => {
    const form = new FormData();
    form.append("file", file);
    const r = await fetch("/api/courses/import", { method: "POST", body: form });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error ?? `Import failed (${r.status})`);
    return body as Course;
  },
  createCourse: (body: Partial<Course>) => req<Course>("POST", "/courses", body),
  updateCourse: (id: string, body: Partial<Course>) => req<Course>("PATCH", c(id), body),
  deleteCourse: (id: string) => req<{ ok: boolean }>("DELETE", c(id)),

  addSection: (courseId: string, title: string, kind: SectionKind) => req<{ id: string }>("POST", `${c(courseId)}/sections`, { title, kind }),
  updateSection: (courseId: string, sectionId: string, body: { title?: string; kind?: SectionKind; index?: number }) =>
    req<Course>("PATCH", `${c(courseId)}/sections/${sectionId}`, body),
  deleteSection: (courseId: string, sectionId: string) => req<{ ok: boolean }>("DELETE", `${c(courseId)}/sections/${sectionId}`),

  upload: (courseId: string, files: File[], role: DocRole, sectionId: string | null) => {
    const fd = new FormData();
    fd.set("role", role);
    if (sectionId) fd.set("sectionId", sectionId);
    for (const f of files) fd.append("files", f, f.name);
    return req<{ added: { doc: DocRecord; job: JobInfo }[]; errors: { name: string; error: string }[] }>("POST", `${c(courseId)}/docs`, fd);
  },
  doc: (courseId: string, docId: string) => req<DocDetail>("GET", d(courseId, docId)),
  updateDoc: (courseId: string, docId: string, body: Partial<Pick<DocRecord, "title" | "role" | "sectionId" | "order" | "solutionId">>) =>
    req<DocRecord>("PATCH", d(courseId, docId), body),
  deleteDoc: (courseId: string, docId: string) => req<{ ok: boolean }>("DELETE", d(courseId, docId)),
  reprocess: (courseId: string, docId: string) => req<JobInfo>("POST", `${d(courseId, docId)}/reprocess`),
  loadPageImage: async ({ courseId, docId, page, width = 1600, attempt }) => ({
    url: `/api${d(courseId, docId)}/pages/${page}.jpg?w=${width}&v=2${attempt ? `&r=${attempt}-${Date.now() % 100000}` : ""}`,
    release: () => {}, // a plain address: the browser's cache looks after it
  }),
  docFileUrl: (courseId, docId) => `/api${d(courseId, docId)}/file`,
  markViewed: (courseId: string, docId: string, page: number) => req<Progress>("POST", `${d(courseId, docId)}/progress`, { page }),

  overview: (courseId: string, docId: string) => req<DeckOverview | null>("GET", `${d(courseId, docId)}/overview`),
  makeOverview: (courseId: string, docId: string, force = false) => req<DeckOverview>("POST", `${d(courseId, docId)}/overview`, { force }),
  homework: (courseId, docId) => req<HomeworkState>("GET", `${d(courseId, docId)}/homework`),
  summarizeHomework: (courseId, docId) => req<JobInfo>("POST", `${d(courseId, docId)}/homework`),
  exam: (courseId, docId) => req<ExamState>("GET", `${d(courseId, docId)}/exam`),
  prepareExam: (courseId, docId) => req<JobInfo>("POST", `${d(courseId, docId)}/exam`),
  startExam: (courseId, docId, opts = {}) => req<ExamAttempt>("POST", `${d(courseId, docId)}/exam/attempt`, opts),
  setExamHelp: (courseId, docId, help) => req<ExamAttempt>("PATCH", `${d(courseId, docId)}/exam/attempt`, { help }),
  saveExamAnswer: (courseId, docId, itemId, patch) => req<ExamAttempt>("PUT", `${d(courseId, docId)}/exam/attempt/${itemId}`, patch),
  markExam: (courseId, docId, ids) => req<ExamAttempt>("POST", `${d(courseId, docId)}/exam/mark`, { ids }),
  glossary: (courseId: string) =>
    req<{
      entries: GlossaryEntry[];
      docs: Record<string, string>;
      /** Entries not in the course's explanation language, when there are any. */
      language: { expected: string; otherIds: string[] } | null;
    }>("GET", `${c(courseId)}/glossary`),
  translateGlossary: (courseId: string) => req<{ translated: number }>("POST", `${c(courseId)}/glossary/translate`),
  updateTerm: (courseId: string, id: string, body: { term?: string; definition?: string }) => req<GlossaryEntry>("PATCH", `${c(courseId)}/glossary/${id}`, body),
  deleteTerm: (courseId: string, id: string) => req<{ ok: true }>("DELETE", `${c(courseId)}/glossary/${id}`),
  explained: (courseId: string, docId: string) => req<ExplainedList>("GET", `${d(courseId, docId)}/explanations`),
  explanation: (courseId: string, docId: string, page: number) => req<SlideExplanation | null>("GET", `${d(courseId, docId)}/explanations/${page}`),
  translateExplanation: (courseId: string, docId: string, page: number) =>
    req<SlideExplanation>("POST", `${d(courseId, docId)}/explanations/${page}/translate`),
  explain: (courseId: string, docId: string, page: number, force = false) =>
    req<SlideExplanation>("POST", `${d(courseId, docId)}/explanations/${page}`, { force }),
  explainAll: (courseId: string, docId: string) => req<JobInfo>("POST", `${d(courseId, docId)}/explain-all`),
  chat: (courseId: string, docId: string) => req<{ messages: ChatMessage[]; costUsd: number }>("GET", `${d(courseId, docId)}/chat`),
  clearChat: (courseId: string, docId: string) => req<{ ok: boolean }>("DELETE", `${d(courseId, docId)}/chat`),

  jobs: (courseId?: string) => req<JobInfo[]>("GET", `/jobs${courseId ? `?courseId=${courseId}` : ""}`),
  job: (id: string) => req<JobInfo>("GET", `/jobs/${id}`),
  cancelJob: (id: string) => req<{ ok: boolean }>("POST", `/jobs/${id}/cancel`),

  driveScan: (url: string) => req<JobInfo>("POST", "/drive/scan", { url }),
  drivePlan: (scan: DriveScan, courseId?: string) =>
    req<{ plan: ImportPlan; ai: boolean; aiError?: string; refresh?: boolean }>("POST", "/drive/plan", { scan, courseId }),
  driveImport: (scan: DriveScan, plan: ImportPlan, courseId?: string) => req<JobInfo>("POST", "/drive/import", { scan, plan, courseId }),
  streamChat,
};
