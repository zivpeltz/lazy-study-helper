import { paths, DATA_DIR, findSoffice } from "../config.ts";
import { hasPowerPoint } from "../ingest/powerpoint.ts";
import { readJson, writeJson } from "./fsutil.ts";
import { findClaude } from "../ai/claudeCode.ts";
import type { AiProvider, Effort, ImageDetail, PublicSettings } from "../../shared/types.ts";

export interface Settings {
  /** Which AI explains the slides. See AiProvider. */
  provider: AiProvider;
  anthropicApiKey: string;
  openaiApiKey: string;
  geminiApiKey: string;
  /** Any OpenAI-compatible server: OpenRouter, Ollama, LM Studio, Groq, DeepSeek, Mistral… */
  compatibleBaseUrl: string;
  compatibleApiKey: string;
  /** The model picked for each provider. */
  models: Partial<Record<AiProvider, string>>;
  /** The model of the current provider (derived from `models`; kept for older settings files). */
  model: string;
  effort: Effort;
  imageDetail: ImageDetail;
  prefetchAhead: number;
  defaultLanguage: string;
  googleApiKey: string;
}

export const PROVIDERS: AiProvider[] = ["api", "claude-code", "openai", "gemini", "compatible"];

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  api: "claude-opus-5-5",
  "claude-code": "claude-sonnet-5-5",
  openai: "gpt-5",
  gemini: "gemini-2.5-flash",
  compatible: "",
};
export const DEFAULT_MODEL = DEFAULT_MODELS.api;

const defaults: Settings = {
  provider: "api",
  anthropicApiKey: "",
  openaiApiKey: "",
  geminiApiKey: "",
  compatibleBaseUrl: "",
  compatibleApiKey: "",
  models: {},
  model: DEFAULT_MODEL,
  effort: "medium",
  imageDetail: "standard",
  prefetchAhead: 2,
  defaultLanguage: "auto",
  googleApiKey: "",
};

type Stored = Partial<Settings>;

export function getSettings(): Settings {
  const stored = readJson<Stored>(paths.settings(), {});
  const s: Settings = { ...defaults, ...stored, models: { ...(stored.models ?? {}) } };
  // Env vars work too, for people who already export them.
  if (!s.anthropicApiKey && process.env.ANTHROPIC_API_KEY) s.anthropicApiKey = process.env.ANTHROPIC_API_KEY;
  if (!s.openaiApiKey && process.env.OPENAI_API_KEY) s.openaiApiKey = process.env.OPENAI_API_KEY;
  if (!s.geminiApiKey && (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) s.geminiApiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  if (!s.compatibleBaseUrl && process.env.LSH_OPENAI_BASE_URL) s.compatibleBaseUrl = process.env.LSH_OPENAI_BASE_URL;
  // Never chosen: whatever is set up, else the Claude subscription when Claude Code is installed.
  if (!stored.provider) {
    s.provider = s.anthropicApiKey ? "api" : s.openaiApiKey ? "openai" : s.geminiApiKey ? "gemini" : findClaude() ? "claude-code" : "api";
  }
  // Older files kept one `model`, for the provider chosen at the time.
  const legacyOwner = stored.provider ?? "api";
  if (stored.model && !s.models[legacyOwner]) s.models[legacyOwner] = stored.model;
  s.model = s.models[s.provider] || DEFAULT_MODELS[s.provider];
  return s;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const effective = getSettings(); // includes the provider worked out when none was chosen yet
  const current: Settings = { ...defaults, ...readJson<Stored>(paths.settings(), {}), provider: effective.provider };
  current.models = { ...effective.models };
  const next: Settings = { ...current };
  for (const [k, v] of Object.entries(patch) as [keyof Settings, unknown][]) {
    if (v === undefined || k === "model" || k === "models") continue;
    (next as unknown as Record<string, unknown>)[k] = typeof v === "string" ? v.trim() : v;
  }
  // A model choice belongs to the provider it was made for.
  if (typeof patch.model === "string" && patch.model.trim()) {
    const provider = (patch.provider ?? effective.provider) as AiProvider;
    next.models = { ...next.models, [provider]: patch.model.trim() };
  }
  if (next.compatibleBaseUrl) next.compatibleBaseUrl = next.compatibleBaseUrl.replace(/\/+$/, "");
  next.prefetchAhead = Math.max(0, Math.min(5, Number(next.prefetchAhead) || 0));
  delete (next as Partial<Settings>).model;
  writeJson(paths.settings(), next, 0o600);
  return getSettings();
}

function hint(key: string): string | null {
  return key ? `${key.slice(0, 5)}…${key.slice(-4)}` : null;
}

export function providerReady(s: Settings): boolean {
  switch (s.provider) {
    case "claude-code":
      return Boolean(findClaude());
    case "openai":
      return Boolean(s.openaiApiKey);
    case "gemini":
      return Boolean(s.geminiApiKey);
    case "compatible":
      return Boolean(s.compatibleBaseUrl && s.models.compatible);
    default:
      return Boolean(s.anthropicApiKey);
  }
}

export function publicSettings(): PublicSettings {
  const s = getSettings();
  return {
    provider: s.provider,
    claudeCodeAvailable: Boolean(findClaude()),
    aiReady: providerReady(s),
    hasApiKey: Boolean(s.anthropicApiKey),
    apiKeyHint: hint(s.anthropicApiKey),
    keys: {
      api: hint(s.anthropicApiKey),
      openai: hint(s.openaiApiKey),
      gemini: hint(s.geminiApiKey),
      compatible: hint(s.compatibleApiKey),
    },
    compatibleBaseUrl: s.compatibleBaseUrl,
    model: s.model,
    models: Object.fromEntries(PROVIDERS.map((p) => [p, s.models[p] || DEFAULT_MODELS[p]])) as Record<AiProvider, string>,
    effort: s.effort,
    imageDetail: s.imageDetail,
    prefetchAhead: s.prefetchAhead,
    defaultLanguage: s.defaultLanguage,
    hasGoogleApiKey: Boolean(s.googleApiKey),
    dataDir: DATA_DIR,
    sofficeAvailable: Boolean(findSoffice()),
    powerPointAvailable: hasPowerPoint(),
  };
}
