// Google Gemini (Generative Language API), with a key from Google AI Studio.
import type { Usage } from "../../shared/types.ts";
import { AiError } from "./errors.ts";
import { fetchRetry, httpError, parseJsonLoose, schemaInstruction, type PlainRequest } from "./plain.ts";
import { sseData } from "./openai.ts";

// LSH_GEMINI_BASE_URL is only for tests against a stand-in server.
const BASE = process.env.LSH_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";

interface Target {
  apiKey: string;
  model: string;
}

type GPart = { text: string } | { inlineData: { mimeType: string; data: string } };

function body(req: PlainRequest, extraSystem = ""): Record<string, unknown> {
  const contents = req.turns.map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: t.parts.map((p): GPart => (p.type === "text" ? { text: p.text } : { inlineData: { mimeType: p.mime, data: p.data } })),
  }));
  const system = req.system + extraSystem;
  return { contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) };
}

const headers = (t: Target) => ({ "content-type": "application/json", "x-goog-api-key": t.apiKey });
const model = (m: string) => m.replace(/^models\//, "");

interface GResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
}

function usageOf(m: string, u: GResponse["usageMetadata"]): Usage {
  const cached = u?.cachedContentTokenCount ?? 0;
  return {
    model: m,
    inputTokens: Math.max(0, (u?.promptTokenCount ?? 0) - cached),
    outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    costUsd: 0,
  };
}

function textOf(r: GResponse): string {
  return (r.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

function check(r: GResponse): void {
  if (r.promptFeedback?.blockReason) throw new AiError(`Gemini blocked this request (${r.promptFeedback.blockReason}).`, 422, "refusal");
  const reason = r.candidates?.[0]?.finishReason;
  if (reason === "SAFETY" || reason === "PROHIBITED_CONTENT" || reason === "BLOCKLIST") throw new AiError("Gemini declined to answer this one. Try regenerating.", 422, "refusal");
  if (reason === "MAX_TOKENS") throw new AiError("The answer was cut off (too long). Try again.", 500, "max_tokens");
}

export async function geminiJson(t: Target, req: PlainRequest, schema: Record<string, unknown>, signal?: AbortSignal): Promise<{ data: unknown; usage: Usage }> {
  const url = `${BASE}/models/${model(t.model)}:generateContent`;
  // Schema-enforced JSON first; older models/endpoints reject responseJsonSchema, so fall back to plain JSON mode.
  const attempts = [
    { generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema }, extra: "" },
    { generationConfig: { responseMimeType: "application/json" }, extra: schemaInstruction(schema) },
  ];
  let lastErr: AiError | null = null;
  for (const a of attempts) {
    const res = await fetchRetry(url, { method: "POST", headers: headers(t), body: JSON.stringify({ ...body(req, a.extra), generationConfig: a.generationConfig }) }, signal);
    if (!res.ok) {
      const err = await httpError(res, "Gemini");
      if (res.status === 400) {
        lastErr = err;
        continue;
      }
      throw err;
    }
    const r = (await res.json()) as GResponse;
    check(r);
    return { data: parseJsonLoose(textOf(r)), usage: usageOf(r.modelVersion ?? t.model, r.usageMetadata) };
  }
  throw lastErr ?? new AiError("Gemini refused the request.", 400);
}

export async function geminiStream(t: Target, req: PlainRequest, onText: (d: string) => void, signal?: AbortSignal): Promise<{ text: string; usage: Usage }> {
  const res = await fetchRetry(`${BASE}/models/${model(t.model)}:streamGenerateContent?alt=sse`, { method: "POST", headers: headers(t), body: JSON.stringify(body(req)) }, signal);
  if (!res.ok || !res.body) throw await httpError(res, "Gemini");
  let text = "";
  let usage = usageOf(t.model, undefined);
  for await (const data of sseData(res.body)) {
    let r: GResponse;
    try {
      r = JSON.parse(data);
    } catch {
      continue;
    }
    check(r);
    const d = textOf(r);
    if (d) {
      text += d;
      onText(d);
    }
    if (r.usageMetadata) usage = usageOf(r.modelVersion ?? t.model, r.usageMetadata);
  }
  return { text, usage };
}

export async function geminiModels(apiKey: string): Promise<{ id: string; name: string }[]> {
  const res = await fetchRetry(`${BASE}/models?pageSize=1000`, { headers: headers({ apiKey, model: "" }) }, undefined, 1);
  if (!res.ok) throw await httpError(res, "Gemini");
  const body = (await res.json()) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
  return (body.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /gemini|gemma/.test(m.name))
    .map((m) => ({ id: model(m.name), name: m.displayName ?? model(m.name) }))
    .sort((a, b) => b.id.localeCompare(a.id));
}
