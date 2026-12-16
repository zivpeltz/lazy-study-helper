// A second AI provider: runs the locally installed Claude Code CLI (`claude -p`) so that
// requests count against the user's Claude subscription instead of API credits.
// Built-in tools, MCP servers and user settings are all switched off: the CLI is used
// as a plain "send these messages, get an answer" pipe.
import { spawn, execFile, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { Usage } from "../../shared/types.ts";
import { DATA_DIR } from "../config.ts";

type Block = Anthropic.Beta.BetaContentBlockParam;
type Msg = Anthropic.Beta.BetaMessageParam;

export class CliError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code = "claude_code",
  ) {
    super(message);
  }
}

// ---- finding the binary ----

let found: string | null | undefined;
const WIN = process.platform === "win32";

/** Where the `claude` command lives, or null. On Windows this may be an npm `claude.cmd` shim. */
export function findClaude(): string | null {
  if (found !== undefined) return found;
  const home = os.homedir();
  const pathDirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const names = WIN ? ["claude.exe", "claude.cmd"] : ["claude"];
  const candidates = [
    process.env.LSH_CLAUDE,
    ...names.flatMap((n) => pathDirs.map((d) => path.join(d, n))),
    // The native installer and older local installs; apps started from the Dock or Start
    // menu often don't have these folders on PATH.
    path.join(home, ".local", "bin", WIN ? "claude.exe" : "claude"),
    path.join(home, ".claude", "local", WIN ? "claude.exe" : "claude"),
    ...(WIN
      ? [process.env.APPDATA && path.join(process.env.APPDATA, "npm", "claude.cmd")]
      : ["/usr/local/bin/claude", "/opt/homebrew/bin/claude", path.join(home, ".npm-global", "bin", "claude")]),
  ].filter((p): p is string => Boolean(p));
  found =
    candidates.find((p) => {
      try {
        if (!WIN) fs.accessSync(p, fs.constants.X_OK);
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    }) ?? null;
  return found;
}

/** The program and leading arguments that run `claude`.
 *  Node can't start a `.cmd` file without a shell (and a shell would mangle our JSON
 *  arguments), so for the npm shim we run the package's own entry point instead. */
function claudeCommand(bin: string): { cmd: string; pre: string[]; env: NodeJS.ProcessEnv } {
  if (!WIN || !bin.toLowerCase().endsWith(".cmd")) return { cmd: bin, pre: [], env: {} };
  const pkgDir = path.join(path.dirname(bin), "node_modules", "@anthropic-ai", "claude-code");
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
    const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.claude;
    if (rel) {
      const entry = path.join(pkgDir, rel);
      if (/\.(c|m)?js$/i.test(entry)) {
        // Inside the desktop app process.execPath is Electron; this makes it act as plain Node.
        return { cmd: process.execPath, pre: [entry], env: { ELECTRON_RUN_AS_NODE: "1" } };
      }
      return { cmd: entry, pre: [], env: {} };
    }
  } catch {
    /* fall through */
  }
  throw new CliError("Found claude.cmd but not the Claude Code package behind it. Install Claude Code with its native installer, or set LSH_CLAUDE to claude.exe.", 500);
}

/** Environment for the child: no API key (that would bill the API instead of the
 *  subscription) and none of the variables of a Claude Code session we may run inside. */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === "ANTHROPIC_API_KEY" || k === "ANTHROPIC_AUTH_TOKEN" || k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_")) continue;
    env[k] = v;
  }
  return env;
}

export interface CliStatus {
  available: boolean;
  loggedIn: boolean;
  plan: string | null;
  version: string | null;
  error?: string;
}

export function cliStatus(): Promise<CliStatus> {
  const bin = findClaude();
  if (!bin) return Promise.resolve({ available: false, loggedIn: false, plan: null, version: null, error: "The `claude` command wasn't found. Install Claude Code first." });
  const run = (args: string[]) =>
    new Promise<string>((resolve, reject) =>
      {
        const c = claudeCommand(bin);
        execFile(c.cmd, [...c.pre, ...args], { env: { ...childEnv(), ...c.env }, timeout: 20_000, windowsHide: true }, (err, stdout) =>
          err && !stdout ? reject(err) : resolve(stdout),
        );
      },
    );
  return Promise.all([run(["--version"]).catch(() => ""), run(["auth", "status"]).catch(() => "")]).then(([v, s]) => {
    let auth: { loggedIn?: boolean; subscriptionType?: string; authMethod?: string } = {};
    try {
      auth = JSON.parse(s);
    } catch {
      /* older CLI: unknown */
    }
    return {
      available: true,
      loggedIn: Boolean(auth.loggedIn),
      plan: auth.subscriptionType ?? auth.authMethod ?? null,
      version: v.trim().split(" ")[0] || null,
      ...(auth.loggedIn ? {} : { error: "Claude Code isn't signed in. Run `claude` in a terminal and log in with your Claude account." }),
    };
  });
}

// ---- turning API-style params into one CLI message ----

function clean(b: Block): Block | null {
  if (b.type === "text") return { type: "text", text: b.text };
  if (b.type === "image") return { type: "image", source: b.source } as Block;
  if (b.type === "document") return { type: "document", source: b.source } as Block;
  return null;
}

function blocks(content: Msg["content"]): Block[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!content) return [];
  return content.map((b) => clean(b as Block)).filter((b): b is Block => b !== null);
}

/** The CLI takes one user turn per request, so earlier turns are folded into it. */
function toSingleMessage(messages: Msg[]): Block[] {
  if (messages.length === 1) return blocks(messages[0].content);
  const out: Block[] = [];
  const transcript: string[] = [];
  messages.slice(0, -1).forEach((m) => {
    for (const b of blocks(m.content)) {
      if (b.type === "text") transcript.push(`${m.role === "user" ? "Student" : "You (tutor)"}: ${b.text}`);
      else out.push(b);
    }
  });
  out.push({ type: "text", text: `<conversation_so_far>\n${transcript.join("\n\n")}\n</conversation_so_far>` });
  const last = blocks(messages[messages.length - 1].content);
  out.push({ type: "text", text: "The student's new message (answer this one):" }, ...last);
  return out;
}

function systemText(system: unknown): string {
  if (!system) return "";
  if (typeof system === "string") return system;
  if (Array.isArray(system)) return system.map((b: { text?: string }) => b.text ?? "").join("\n\n");
  return "";
}

// ---- plan usage ----
// Every CLI run reports how much of the subscription's usage windows is used up
// (a `rate_limit_event`). We keep the latest one so the UI can show a meter.

export interface PlanWindow {
  utilization: number; // 0..1
  resetsAt: number | null; // unix seconds
  status: string;
}
export interface PlanUsage {
  updatedAt: string;
  status: string;
  windows: Record<string, PlanWindow>;
}

const usageFile = () => path.join(DATA_DIR, "plan-usage.json");

export function getPlanUsage(): PlanUsage | null {
  try {
    return JSON.parse(fs.readFileSync(usageFile(), "utf8")) as PlanUsage;
  } catch {
    return null;
  }
}

function recordPlanUsage(info: Record<string, unknown> | undefined): void {
  if (!info) return;
  const windows: Record<string, PlanWindow> = {};
  const uw = (info.unifiedWindows ?? {}) as Record<string, { utilization?: number; resetsAt?: number; status?: string }>;
  for (const [k, w] of Object.entries(uw)) {
    if (typeof w?.utilization !== "number") continue;
    windows[k] = { utilization: w.utilization, resetsAt: w.resetsAt ?? null, status: w.status ?? "allowed" };
  }
  // Older CLIs report only the window that's binding.
  if (!Object.keys(windows).length && typeof info.rateLimitType === "string") {
    const u = typeof info.utilization === "number" ? info.utilization : info.status === "allowed" ? 0 : 1;
    windows[info.rateLimitType] = { utilization: u, resetsAt: (info.resetsAt as number) ?? null, status: String(info.status ?? "allowed") };
  }
  if (!Object.keys(windows).length) return;
  const prev = getPlanUsage();
  const next: PlanUsage = { updatedAt: new Date().toISOString(), status: String(info.status ?? "allowed"), windows: { ...(prev?.windows ?? {}), ...windows } };
  try {
    fs.writeFileSync(usageFile(), JSON.stringify(next, null, 2));
  } catch {
    /* not important */
  }
}

// ---- running ----

// Subscription limits are per account: keep only a couple of requests in flight.
const MAX_PARALLEL = 2;
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

interface ResultEvent {
  type: "result";
  subtype?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  api_error_status?: number | null;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
  modelUsage?: Record<string, unknown>;
}

function classify(text: string, status?: number | null): CliError {
  const t = text.toLowerCase();
  if (/usage limit|rate limit|limit reached|too many requests|resets? at/.test(t) || status === 429)
    return new CliError(`Your Claude subscription's usage limit was reached. ${text.trim()}`.trim(), 429, "usage_limit");
  if (/log ?in|not logged|authenticat|oauth|invalid api key|unauthori/.test(t) || status === 401)
    return new CliError("Claude Code isn't signed in. Run `claude` in a terminal and log in with your Claude account.", 401, "no_key");
  if (/model/.test(t) && /not (found|available|supported)|invalid|access/.test(t))
    return new CliError(`Your Claude plan can't use this model. Pick another model in Settings. (${text.trim()})`, 400, "model");
  return new CliError(`Claude Code failed: ${text.trim() || "unknown error"}`, status && status >= 400 ? status : 502);
}

export interface CliRequest {
  model: string;
  effort?: string;
  system?: unknown;
  messages: Msg[];
  jsonSchema?: Record<string, unknown>;
  onText?: (delta: string) => void;
  /** Structured calls: called with the number of new characters of the JSON answer. */
  onProgress?: (chars: number, kind: "thinking" | "writing") => void;
  signal?: AbortSignal;
}

export interface CliResult {
  text: string;
  structured: unknown;
  usage: Usage;
}

export function runClaude(req: CliRequest): Promise<CliResult> {
  return slot(() => runOnce(req));
}

function runOnce(req: CliRequest): Promise<CliResult> {
  const bin = findClaude();
  if (!bin) return Promise.reject(new CliError("The `claude` command wasn't found. Install Claude Code, or switch to an API key in Settings.", 401, "no_key"));
  if (req.signal?.aborted) return Promise.reject(new CliError("Cancelled", 499, "aborted"));

  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--model", req.model,
  ];
  const sys = systemText(req.system);
  // Long prompts go through a file: a single command-line argument is capped at ~128 KB.
  const work = fs.mkdtempSync(path.join(fs.existsSync(DATA_DIR) ? DATA_DIR : os.tmpdir(), ".cc-"));
  const sysFile = path.join(work, "system.txt");
  fs.writeFileSync(sysFile, sys || "You are a helpful tutor.");
  args.push("--system-prompt-file", sysFile);
  if (req.effort) args.push("--effort", req.effort);
  if (req.jsonSchema) args.push("--json-schema", JSON.stringify(req.jsonSchema));
  if (req.onText || req.onProgress) args.push("--include-partial-messages");

  const input = JSON.stringify({ type: "user", message: { role: "user", content: toSingleMessage(req.messages) } }) + "\n";

  return new Promise<CliResult>((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      const c = claudeCommand(bin);
      child = spawn(c.cmd, [...c.pre, ...args], { cwd: work, env: { ...childEnv(), ...c.env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      fs.rm(work, { recursive: true, force: true }, () => {});
      reject(e);
      return;
    }
    let buf = "";
    let stderr = "";
    let result: ResultEvent | null = null;
    let streamed = "";
    let settled = false;

    const finish = (err: Error | null, value?: CliResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", onAbort);
      // The folder is removed on "close", not here: on Windows a killed child that's still
      // exiting keeps its working folder locked, and the removal would fail.
      if (err) reject(err);
      else resolve(value!);
    };
    const onAbort = () => {
      child.kill("SIGTERM");
      finish(new CliError("Cancelled", 499, "aborted"));
    };
    req.signal?.addEventListener("abort", onAbort);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(new CliError("Claude Code took too long to answer (10 min). Try again.", 504, "timeout"));
    }, 10 * 60_000);

    const handle = (line: string) => {
      if (!line.trim()) return;
      let ev: { type?: string; rate_limit_info?: Record<string, unknown>; event?: { type?: string; delta?: { type?: string; text?: string; partial_json?: string } } };
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      if (ev.type === "rate_limit_event") {
        recordPlanUsage(ev.rate_limit_info);
      } else if (ev.type === "stream_event") {
        const e = ev.event;
        if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
          streamed += e.delta.text;
          req.onText?.(e.delta.text);
        } else if (e?.type === "content_block_delta" && e.delta?.type === "input_json_delta" && e.delta.partial_json) {
          req.onProgress?.(e.delta.partial_json.length, "writing");
        } else if (e?.type === "content_block_delta" && e.delta?.type === "thinking_delta") {
          req.onProgress?.(0, "thinking");
        }
      } else if (ev.type === "result") {
        result = ev as ResultEvent;
      }
    };

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        handle(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d: string) => {
      if (stderr.length < 8000) stderr += d;
    });
    const removeWork = () => fs.rm(work, { recursive: true, force: true }, () => {});
    child.on("error", (err) => {
      removeWork(); // a child that never started emits no "close"
      finish(new CliError(`Couldn't start Claude Code: ${err.message}`, 500));
    });
    child.on("close", (code) => {
      removeWork();
      handle(buf);
      const r = result as ResultEvent | null;
      if (!r) return finish(classify(stderr || `claude exited with code ${code}`));
      if (r.is_error || (r.subtype && r.subtype !== "success")) return finish(classify(r.result || stderr || r.subtype || "", r.api_error_status));
      const model = Object.keys(r.modelUsage ?? {})[0] ?? req.model;
      const u = r.usage ?? {};
      finish(null, {
        text: r.result ?? streamed,
        structured: r.structured_output,
        usage: {
          model: `${model} · subscription`,
          inputTokens: u.input_tokens ?? 0,
          outputTokens: u.output_tokens ?? 0,
          cacheReadTokens: u.cache_read_input_tokens ?? 0,
          cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
          costUsd: 0,
        },
      });
    });

    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
