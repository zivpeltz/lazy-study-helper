// The app builds requests in Anthropic's message shape (text and image blocks). Other
// providers get them through this neutral form: system text + turns of text/image parts.
import type Anthropic from "@anthropic-ai/sdk";
import { AiError } from "./errors.ts";

export type Part = { type: "text"; text: string } | { type: "image"; mime: string; data: string };
export interface Turn {
  role: "user" | "assistant";
  parts: Part[];
}
export interface PlainRequest {
  system: string;
  turns: Turn[];
  maxTokens?: number;
}

type Params = { system?: unknown; messages: Anthropic.Beta.BetaMessageParam[]; max_tokens?: number };

export function toPlain(params: Params): PlainRequest {
  const system =
    typeof params.system === "string"
      ? params.system
      : Array.isArray(params.system)
        ? params.system.map((b: { text?: string }) => b.text ?? "").join("\n\n")
        : "";
  const turns: Turn[] = params.messages.map((m) => {
    const content = typeof m.content === "string" ? [{ type: "text" as const, text: m.content }] : (m.content ?? []);
    const parts: Part[] = [];
    for (const b of content) {
      if (b.type === "text") parts.push({ type: "text", text: b.text });
      else if (b.type === "image" && b.source.type === "base64") parts.push({ type: "image", mime: b.source.media_type, data: b.source.data });
    }
    return { role: m.role === "assistant" ? "assistant" : "user", parts };
  });
  return { system, turns, maxTokens: params.max_tokens };
}

/** Pull a JSON object out of a model's text answer (code fences, chatter around it). */
export function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AiError("The model returned malformed JSON. Try again, or pick a stronger model.", 502, "bad_json");
  }
}

/** For providers without schema-enforced output: spell the schema out in the prompt. */
export function schemaInstruction(schema: Record<string, unknown>): string {
  return `\n\nAnswer with ONE JSON object only (no prose, no code fences) that matches this JSON Schema:\n${JSON.stringify(schema)}`;
}

/** fetch with retries on rate limits and server errors, and a timeout. */
export async function fetchRetry(url: string, init: RequestInit, signal?: AbortSignal, tries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    const timeout = AbortSignal.timeout(10 * 60_000);
    const res = await fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout }).catch((err: unknown) => {
      if (signal?.aborted) throw new AiError("Cancelled", 499, "aborted");
      throw new AiError(`Couldn't reach the AI provider (${(err as Error).message}). Check the address and your connection.`, 502, "network");
    });
    if ((res.status === 429 || res.status >= 500) && i < tries - 1) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 1500 * 2 ** i;
      await new Promise((r) => setTimeout(r, Math.min(wait, 20_000)));
      continue;
    }
    return res;
  }
}

/** Turn an HTTP error from any provider into a message a student can act on. */
export async function httpError(res: Response, provider: string): Promise<AiError> {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: { message?: string } | string; message?: string };
    detail = typeof body.error === "string" ? body.error : (body.error?.message ?? body.message ?? "");
  } catch {
    detail = await res.text().catch(() => "");
  }
  detail = detail.slice(0, 400);
  const low = detail.toLowerCase();
  if (res.status === 401 || (res.status === 403 && /key|auth|permission/.test(low)))
    return new AiError(`${provider} rejected the API key. Check it in Settings.`, 401, "bad_key");
  if (res.status === 402 || /quota|billing|credit|insufficient/.test(low)) return new AiError(`${provider}: out of credits or quota. ${detail}`, 402, "credits");
  if (res.status === 429) return new AiError(`${provider} is rate limiting requests. Wait a moment and try again.`, 429, "rate_limit");
  if (res.status === 404 || /model.*(not found|does not exist|unknown)/.test(low))
    return new AiError(`${provider} doesn't know this model. Pick another one in Settings. ${detail}`, 400, "model");
  return new AiError(`${provider} error ${res.status}: ${detail || res.statusText}`, res.status >= 400 ? res.status : 502, "api");
}
