import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { getSettings } from "../store/settings.ts";
import { MOCK, mockJson, mockStream } from "./mock.ts";
import type { Usage } from "../../shared/types.ts";
import { runClaude, CliError } from "./claudeCode.ts";
import { toPlain } from "./plain.ts";
import { openaiJson, openaiStream, openaiModels, OPENAI_BASE, type OpenAiTarget } from "./openai.ts";
import { geminiJson, geminiStream, geminiModels } from "./gemini.ts";
import type { AiProvider, Effort, Provenance } from "../../shared/types.ts";
import { APP_VERSION } from "../config.ts";
import type { Settings } from "../store/settings.ts";

import { AiError } from "./errors.ts";
export { AiError };

let cached: { key: string; client: Anthropic } | null = null;

export function getClient(): Anthropic {
  const { anthropicApiKey } = getSettings();
  if (!anthropicApiKey) {
    throw new AiError("Add your Anthropic API key in Settings to generate explanations.", 401, "no_key");
  }
  if (!cached || cached.key !== anthropicApiKey) {
    cached = { key: anthropicApiKey, client: new Anthropic({ apiKey: anthropicApiKey, maxRetries: 3 }) };
  }
  return cached.client;
}

export function clientForKey(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, maxRetries: 1 });
}

// ---- model capabilities ----

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-5)/;
/** Models in the high-resolution vision tier (Claude 4.7 and later). */
const HIRES_MODELS = /^claude-(fable|mythos|opus-5|opus-4-[78]|sonnet-5|haiku-5)/;
const EFFORT_MODELS = /^claude-(fable|mythos|opus-5|opus-4-[5-8]|sonnet-5|sonnet-4-6|haiku-5)/;

export function visionLimits(model: string, detail: "standard" | "high"): { maxEdge: number; maxTokens: number } {
  if (detail === "high" && HIRES_MODELS.test(model)) return { maxEdge: 2576, maxTokens: 4784 };
  return { maxEdge: 1568, maxTokens: 1568 };
}

// USD per million tokens: [input, output, cache read]. Cache writes bill at 1.25x input.
const PRICES: [RegExp, number, number, number][] = [
  [/^claude-fable-5-2|^claude-mythos-5-2/, 8, 40, 0.2],
  [/^claude-fable-5|^claude-mythos-5/, 10, 50, 1],
  [/^claude-opus-5-5/, 4, 20, 0.2],
  [/^claude-opus-(5|4)/, 5, 25, 0.5],
  [/^claude-sonnet-5-5/, 2, 10, 0.1],
  [/^claude-sonnet-5/, 2, 10, 0.2],
  [/^claude-sonnet-4/, 3, 15, 0.3],
  [/^claude-haiku-5-5/, 0.1, 0.5, 0.01],
  [/^claude-haiku-4/, 1, 5, 0.1],
];

export function priceFor(model: string): { input: number; output: number; cacheRead: number } {
  const row = PRICES.find(([re]) => re.test(model));
  const [, input, output, cacheRead] = row ?? [null, 4, 20, 0.2];
  return { input, output, cacheRead };
}

export function toUsage(model: string, u: Anthropic.Beta.BetaUsage | undefined): Usage {
  const p = priceFor(model);
  const inputTokens = u?.input_tokens ?? 0;
  const outputTokens = u?.output_tokens ?? 0;
  const cacheReadTokens = u?.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = u?.cache_creation_input_tokens ?? 0;
  const costUsd =
    (inputTokens * p.input + cacheWriteTokens * p.input * 1.25 + cacheReadTokens * p.cacheRead + outputTokens * p.output) / 1_000_000;
  return { model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd };
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    model: b.model,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    costUsd: a.costUsd + b.costUsd,
  };
}

// ---- errors ----

export function friendlyError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof CliError) return new AiError(err.message, err.status, err.code);
  if (err instanceof Anthropic.AuthenticationError) return new AiError("Anthropic rejected the API key. Check it in Settings.", 401, "bad_key");
  if (err instanceof Anthropic.PermissionDeniedError) return new AiError("This API key isn't allowed to use that model.", 403, "forbidden");
  if (err instanceof Anthropic.NotFoundError) return new AiError("Model not found for this API key. Pick another model in Settings.", 400, "model");
  if (err instanceof Anthropic.RateLimitError) return new AiError("Rate limited by Anthropic. Wait a moment and try again.", 429, "rate_limit");
  if (err instanceof Anthropic.BadRequestError) {
    const msg = err.message.toLowerCase();
    if (msg.includes("credit balance")) return new AiError("Your Anthropic account is out of credits.", 402, "credits");
    return new AiError(`Anthropic refused the request: ${err.message}`, 400, "bad_request");
  }
  if (err instanceof Anthropic.InternalServerError) return new AiError("Anthropic had a server error. Try again.", 502, "upstream");
  if (err instanceof Anthropic.APIConnectionError) return new AiError("Couldn't reach Anthropic. Check your internet connection.", 502, "network");
  if (err instanceof Anthropic.APIError) return new AiError(`Anthropic API error: ${err.message}`, err.status ?? 500, "api");
  return new AiError(err instanceof Error ? err.message : String(err));
}

// ---- requests ----

type Params = Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, "model" | "max_tokens" | "betas"> & {
  max_tokens?: number;
  /** Cap the effort for this call (easy tasks); never raises it above the user's setting. */
  effort?: Effort;
};

const EFFORT_RANK: Record<Effort, number> = { low: 0, medium: 1, high: 2 };

/** The user's effort, lowered to the call's cap when the call asks for less. */
function effortFor(cap?: Effort): Effort {
  const own = getSettings().effort;
  return cap && EFFORT_RANK[cap] < EFFORT_RANK[own] ? cap : own;
}

/** What is answering a call right now: recorded on what it writes. `model` is the one the
 *  provider reported, when there is one. */
export function provenance(model?: string, cap?: Effort): Provenance {
  const s = getSettings();
  return { provider: s.provider, model: model && model !== "unknown" ? model : s.model, effort: effortFor(cap), appVersion: APP_VERSION };
}

function baseParams(model: string, cap?: Effort) {
  const s = getSettings();
  const extra: Partial<Anthropic.Beta.MessageCreateParamsNonStreaming> = {};
  const betas: string[] = [];
  if (FALLBACK_MODELS.test(model)) {
    betas.push("server-side-fallback-2026-07-01");
    extra.fallbacks = "default";
  }
  return { s, extra, betas, effort: EFFORT_MODELS.test(model) ? effortFor(cap) : undefined };
}

function checkStop(msg: Anthropic.Beta.BetaMessage): void {
  if (msg.stop_reason === "refusal") {
    throw new AiError("The model declined to answer this one. Try regenerating or rephrasing.", 422, "refusal");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new AiError("The answer was cut off (too long). Try again with lower effort.", 500, "max_tokens");
  }
}

// ---- other providers ----

const COMPAT_LABEL = (url: string) =>
  /openrouter\.ai/.test(url) ? "OpenRouter" : /localhost:11434|ollama/.test(url) ? "Ollama" : /localhost:1234/.test(url) ? "LM Studio" : /groq\.com/.test(url) ? "Groq" : /deepseek/.test(url) ? "DeepSeek" : "The AI server";

function openAiTarget(s: Settings, cap?: Effort): OpenAiTarget {
  if (s.provider === "openai") {
    if (!s.openaiApiKey) throw new AiError("Add your OpenAI API key in Settings to generate explanations.", 401, "no_key");
    return { baseUrl: OPENAI_BASE, apiKey: s.openaiApiKey, model: s.model, label: "OpenAI", effort: effortFor(cap) };
  }
  if (!s.compatibleBaseUrl) throw new AiError("Set the server address (base URL) in Settings to generate explanations.", 401, "no_key");
  if (!s.model) throw new AiError("Pick a model for your AI server in Settings.", 400, "model");
  return { baseUrl: s.compatibleBaseUrl, apiKey: s.compatibleApiKey, model: s.model, label: COMPAT_LABEL(s.compatibleBaseUrl) };
}

function geminiTarget(s: Settings) {
  if (!s.geminiApiKey) throw new AiError("Add your Gemini API key in Settings to generate explanations.", 401, "no_key");
  return { apiKey: s.geminiApiKey, model: s.model };
}

function validate<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) throw new AiError("The model's answer didn't match the expected format. Try again, or pick a stronger model.", 502, "bad_shape");
  return result.data;
}

/** One structured-output call: returns the validated object and the usage. */
export async function callJson<T extends z.ZodType>(
  schema: T,
  jsonSchema: Record<string, unknown>,
  allParams: Params,
  signal?: AbortSignal,
  onProgress?: (chars: number, kind: "thinking" | "writing") => void,
): Promise<{ data: z.infer<T>; usage: Usage }> {
  const { effort: cap, ...params } = allParams;
  if (MOCK) return { data: schema.parse(await mockJson(jsonSchema, params)), usage: toUsage("mock-model", { input_tokens: 3000, output_tokens: 900 } as never) };
  const prov = getSettings().provider;
  if (prov === "openai" || prov === "compatible" || prov === "gemini") {
    try {
      const s = getSettings();
      const req = toPlain(params);
      const r = prov === "gemini" ? await geminiJson(geminiTarget(s), req, jsonSchema, signal) : await openaiJson(openAiTarget(s, cap), req, jsonSchema, signal);
      return { data: validate(schema, r.data), usage: r.usage };
    } catch (err) {
      throw friendlyError(err);
    }
  }
  if (prov === "claude-code") {
    try {
      const s = getSettings();
      const r = await runClaude({ model: s.model, effort: effortFor(cap), system: params.system, messages: params.messages, jsonSchema, signal, onProgress });
      let parsed = r.structured;
      if (parsed === undefined || parsed === null) {
        try {
          parsed = JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
        } catch {
          throw new AiError("The model returned malformed JSON. Try again.", 502, "bad_json");
        }
      }
      const result = schema.safeParse(parsed);
      if (!result.success) throw new AiError("The model's answer didn't match the expected format. Try again.", 502, "bad_shape");
      return { data: result.data, usage: r.usage };
    } catch (err) {
      throw friendlyError(err);
    }
  }
  const client = getClient();
  const model = getSettings().model;
  const { extra, betas, effort } = baseParams(model, cap);
  try {
    const msg = await client.beta.messages.create(
      {
        ...params,
        model,
        max_tokens: params.max_tokens ?? 16000,
        ...extra,
        ...(betas.length ? { betas } : {}),
        output_config: { ...(effort ? { effort } : {}), format: { type: "json_schema", schema: jsonSchema } },
      },
      { signal },
    );
    checkStop(msg);
    const text = msg.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AiError("The model returned malformed JSON. Try again.", 502, "bad_json");
    }
    const result = schema.safeParse(parsed);
    if (!result.success) throw new AiError("The model's answer didn't match the expected format. Try again.", 502, "bad_shape");
    return { data: result.data, usage: toUsage(msg.model ?? model, msg.usage) };
  } catch (err) {
    throw friendlyError(err);
  }
}

/** Streamed plain-text call (chat). Calls onText for every delta. */
export async function callStream(allParams: Params, onText: (delta: string) => void, signal?: AbortSignal): Promise<{ text: string; usage: Usage }> {
  const { effort: cap, ...params } = allParams;
  if (MOCK) return { text: await mockStream(onText), usage: toUsage("mock-model", { input_tokens: 2000, output_tokens: 300 } as never) };
  const prov = getSettings().provider;
  if (prov === "openai" || prov === "compatible" || prov === "gemini") {
    try {
      const s = getSettings();
      const req = toPlain(params);
      return prov === "gemini" ? await geminiStream(geminiTarget(s), req, onText, signal) : await openaiStream(openAiTarget(s, cap), req, onText, signal);
    } catch (err) {
      throw friendlyError(err);
    }
  }
  if (prov === "claude-code") {
    try {
      const s = getSettings();
      const r = await runClaude({ model: s.model, effort: effortFor(cap), system: params.system, messages: params.messages, onText, signal });
      return { text: r.text, usage: r.usage };
    } catch (err) {
      throw friendlyError(err);
    }
  }
  const client = getClient();
  const model = getSettings().model;
  const { extra, betas, effort } = baseParams(model, cap);
  try {
    const stream = client.beta.messages.stream(
      {
        ...params,
        model,
        max_tokens: params.max_tokens ?? 32000,
        ...extra,
        ...(betas.length ? { betas } : {}),
        ...(effort ? { output_config: { effort } } : {}),
      },
      { signal },
    );
    stream.on("text", (delta) => onText(delta));
    const msg = await stream.finalMessage();
    checkStop(msg);
    const text = msg.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { text, usage: toUsage(msg.model ?? model, msg.usage) };
  } catch (err) {
    throw friendlyError(err);
  }
}

/** Validate a key and list the models it can use. */
/** Check a provider's key (the given one, or the saved one) and list its models. */
export async function listProviderModels(provider: AiProvider, opts: { apiKey?: string; baseUrl?: string } = {}): Promise<{ id: string; name: string }[]> {
  if (MOCK) return listModels();
  const s = getSettings();
  try {
    switch (provider) {
      case "claude-code":
        return SUBSCRIPTION_MODELS;
      case "openai": {
        const apiKey = opts.apiKey || s.openaiApiKey;
        if (!apiKey) throw new AiError("No OpenAI key saved yet.", 401, "no_key");
        const all = await openaiModels({ baseUrl: OPENAI_BASE, apiKey, label: "OpenAI" });
        // Only chat models that can see images.
        return all.filter((m) => /^(gpt-(4o|4\.1|5)|o[134])/.test(m.id) && !/(audio|realtime|transcribe|tts|search|image|codex)/.test(m.id));
      }
      case "gemini": {
        const apiKey = opts.apiKey || s.geminiApiKey;
        if (!apiKey) throw new AiError("No Gemini key saved yet.", 401, "no_key");
        return await geminiModels(apiKey);
      }
      case "compatible": {
        const baseUrl = (opts.baseUrl || s.compatibleBaseUrl).replace(/\/+$/, "");
        if (!baseUrl) throw new AiError("Enter the server address first.", 400, "no_key");
        return await openaiModels({ baseUrl, apiKey: opts.apiKey || s.compatibleApiKey, label: COMPAT_LABEL(baseUrl) });
      }
      default:
        return await listModels(opts.apiKey);
    }
  } catch (err) {
    throw friendlyError(err);
  }
}

export async function listModels(apiKey?: string): Promise<{ id: string; name: string }[]> {
  if (MOCK) return [{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }, { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" }, { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }];
  if (!apiKey && getSettings().provider === "claude-code") return SUBSCRIPTION_MODELS;
  const client = apiKey ? clientForKey(apiKey) : getClient();
  try {
    const out: { id: string; name: string }[] = [];
    for await (const m of client.models.list({ limit: 100 })) out.push({ id: m.id, name: m.display_name });
    return out;
  } catch (err) {
    throw friendlyError(err);
  }
}

/** Models offered when running through a Claude subscription (the CLI has no model listing). */
export const SUBSCRIPTION_MODELS = [
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5 (recommended: stretches your plan's limits)" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5 (best, uses limits fastest)" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5 (fastest)" },
];
