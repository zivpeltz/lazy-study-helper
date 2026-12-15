// OpenAI's Chat Completions API, which also covers every "OpenAI-compatible" server:
// OpenRouter, Ollama, LM Studio, Groq, DeepSeek, Mistral, Together, vLLM…
import type { Usage } from "../../shared/types.ts";
import { AiError } from "./errors.ts";
import { fetchRetry, httpError, parseJsonLoose, schemaInstruction, type PlainRequest } from "./plain.ts";

export interface OpenAiTarget {
  baseUrl: string; // e.g. https://api.openai.com/v1
  apiKey: string;
  model: string;
  label: string; // for error messages: "OpenAI", "OpenRouter"…
  /** Official OpenAI: send reasoning_effort to reasoning models. */
  effort?: string;
}

export const OPENAI_BASE = "https://api.openai.com/v1";

type Msg = { role: "system" | "user" | "assistant"; content: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] };

function messages(req: PlainRequest, extraSystem = ""): Msg[] {
  const out: Msg[] = [];
  if (req.system || extraSystem) out.push({ role: "system", content: req.system + extraSystem });
  for (const t of req.turns) {
    if (t.role === "assistant") {
      out.push({ role: "assistant", content: t.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n") });
    } else {
      out.push({
        role: "user",
        content: t.parts.map((p) => (p.type === "text" ? { type: "text" as const, text: p.text } : { type: "image_url" as const, image_url: { url: `data:${p.mime};base64,${p.data}` } })),
      });
    }
  }
  return out;
}

function headers(t: OpenAiTarget): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (t.apiKey) h.authorization = `Bearer ${t.apiKey}`;
  // OpenRouter likes to know the app (optional, harmless elsewhere).
  if (t.baseUrl.includes("openrouter.ai")) h["X-Title"] = "Lazy Study Helper";
  return h;
}

function usageOf(model: string, u: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | undefined): Usage {
  const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    model,
    inputTokens: Math.max(0, (u?.prompt_tokens ?? 0) - cached),
    outputTokens: u?.completion_tokens ?? 0,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    costUsd: 0, // prices differ per provider and change often; tokens are shown instead
  };
}

const REASONING = /^(o\d|gpt-5)/;

function common(t: OpenAiTarget): Record<string, unknown> {
  const body: Record<string, unknown> = { model: t.model };
  if (t.effort && REASONING.test(t.model)) body.reasoning_effort = t.effort;
  return body;
}

interface Completion {
  model?: string;
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: Parameters<typeof usageOf>[1];
}

/** Structured output. Tries strict JSON-schema mode, then plain JSON mode, then a prompt-only
 *  request, because OpenAI-compatible servers support different subsets. */
export async function openaiJson(t: OpenAiTarget, req: PlainRequest, schema: Record<string, unknown>, signal?: AbortSignal): Promise<{ data: unknown; usage: Usage }> {
  const attempts: { format?: Record<string, unknown>; extra: string }[] = [
    { format: { type: "json_schema", json_schema: { name: "answer", schema, strict: false } }, extra: "" },
    { format: { type: "json_object" }, extra: schemaInstruction(schema) },
    { extra: schemaInstruction(schema) },
  ];
  let lastErr: AiError | null = null;
  for (const a of attempts) {
    const res = await fetchRetry(
      `${t.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: headers(t),
        body: JSON.stringify({ ...common(t), messages: messages(req, a.extra), ...(a.format ? { response_format: a.format } : {}) }),
      },
      signal,
    );
    if (!res.ok) {
      const err = await httpError(res, t.label);
      // Unsupported response_format: fall through to the next, simpler attempt.
      if (res.status === 400 || res.status === 422) {
        lastErr = err;
        continue;
      }
      throw err;
    }
    const body = (await res.json()) as Completion;
    const choice = body.choices?.[0];
    if (choice?.message?.refusal) throw new AiError("The model declined to answer this one. Try regenerating.", 422, "refusal");
    if (choice?.finish_reason === "length") throw new AiError("The answer was cut off (too long). Try again or pick a model with a larger output limit.", 500, "max_tokens");
    const text = choice?.message?.content ?? "";
    return { data: parseJsonLoose(text), usage: usageOf(body.model ?? t.model, body.usage) };
  }
  throw lastErr ?? new AiError(`${t.label} refused the request.`, 400);
}

/** Streamed chat answer. */
export async function openaiStream(t: OpenAiTarget, req: PlainRequest, onText: (d: string) => void, signal?: AbortSignal): Promise<{ text: string; usage: Usage }> {
  let res = await fetchRetry(
    `${t.baseUrl}/chat/completions`,
    { method: "POST", headers: headers(t), body: JSON.stringify({ ...common(t), messages: messages(req), stream: true, stream_options: { include_usage: true } }) },
    signal,
  );
  // Some compatible servers reject stream_options.
  if (res.status === 400) {
    res = await fetchRetry(`${t.baseUrl}/chat/completions`, { method: "POST", headers: headers(t), body: JSON.stringify({ ...common(t), messages: messages(req), stream: true }) }, signal);
  }
  if (!res.ok || !res.body) throw await httpError(res, t.label);
  let text = "";
  let usage: Usage = usageOf(t.model, undefined);
  for await (const data of sseData(res.body)) {
    if (data === "[DONE]") break;
    let chunk: Completion & { choices?: { delta?: { content?: string } }[] };
    try {
      chunk = JSON.parse(data);
    } catch {
      continue;
    }
    const delta = (chunk.choices?.[0] as { delta?: { content?: string } } | undefined)?.delta?.content;
    if (delta) {
      text += delta;
      onText(delta);
    }
    if (chunk.usage) usage = usageOf(chunk.model ?? t.model, chunk.usage);
  }
  return { text, usage };
}

export async function openaiModels(t: Omit<OpenAiTarget, "model">): Promise<{ id: string; name: string }[]> {
  const res = await fetchRetry(`${t.baseUrl}/models`, { headers: headers({ ...t, model: "" }) }, undefined, 1);
  if (!res.ok) throw await httpError(res, t.label);
  const body = (await res.json()) as { data?: { id: string; name?: string }[]; models?: { name: string }[] };
  const list = body.data?.map((m) => ({ id: m.id, name: m.name ?? m.id })) ?? body.models?.map((m) => ({ id: m.name, name: m.name })) ?? [];
  return list.sort((a, b) => a.id.localeCompare(b.id));
}

/** The `data:` payloads of a server-sent-events stream. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const event = buf.slice(0, i);
      buf = buf.slice(i).replace(/^\r?\n\r?\n/, "");
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) yield data;
    }
  }
  if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trimStart();
}
