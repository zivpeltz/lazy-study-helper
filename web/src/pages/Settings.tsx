import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, CheckCircle2, AlertCircle, Cpu, Gauge, Image as ImageIcon, Languages, FolderOpen, CloudDownload, ExternalLink, Zap, FileCog, Sparkles, Terminal, RefreshCw, Server, ArrowUpCircle, MousePointer2 } from "lucide-react";
import { api, can } from "../lib/api";
import { keys, usePointerTips, useSettings } from "../lib/hooks";
import { LANGUAGES, cx } from "../lib/util";
import { Badge, Button, Field, Input, Segmented, Select, Spinner } from "../components/ui";
import { UpdatePanel } from "../components/UpdateCard";
import type { AiProvider, Effort, ImageDetail } from "../../../shared/types";

type ModelOption = { id: string; name: string; note: string };

const CLAUDE_API: ModelOption[] = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "Best explanations · recommended" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "Very good · about half the price" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", note: "Fast and very cheap · simpler explanations" },
];

const SUBSCRIPTION: ModelOption[] = [
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "Recommended · great explanations, stretches your plan's limits" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "Best explanations · uses your limits fastest" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", note: "Fastest · simpler explanations" },
];

interface ProviderInfo {
  id: AiProvider;
  name: string;
  blurb: string;
  keyField?: "anthropicApiKey" | "openaiApiKey" | "geminiApiKey" | "compatibleApiKey";
  keyLabel?: string;
  keyPlaceholder?: string;
  keyUrl?: string;
  keyUrlLabel?: string;
  curated?: ModelOption[];
}

const PROVIDERS: ProviderInfo[] = [
  { id: "claude-code", name: "Claude subscription", blurb: "Your Claude Pro/Max plan, through Claude Code on this computer. No API credits." },
  {
    id: "api",
    name: "Anthropic API",
    blurb: "Claude with a pay-per-use API key. Best pointers on slides.",
    keyField: "anthropicApiKey",
    keyLabel: "Anthropic API key",
    keyPlaceholder: "sk-ant-…",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyUrlLabel: "Get a key in the Anthropic Console",
    curated: CLAUDE_API,
  },
  {
    id: "openai",
    name: "OpenAI",
    blurb: "GPT models with an OpenAI API key.",
    keyField: "openaiApiKey",
    keyLabel: "OpenAI API key",
    keyPlaceholder: "sk-…",
    keyUrl: "https://platform.openai.com/api-keys",
    keyUrlLabel: "Get a key on the OpenAI platform",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    blurb: "Gemini models with a Google AI Studio key (has a free tier).",
    keyField: "geminiApiKey",
    keyLabel: "Gemini API key",
    keyPlaceholder: "AIza…",
    keyUrl: "https://aistudio.google.com/apikey",
    keyUrlLabel: "Get a key in Google AI Studio",
  },
  {
    id: "compatible",
    name: "Other / local",
    blurb: "Any OpenAI-compatible server: OpenRouter, Ollama, LM Studio, Groq, DeepSeek, Mistral…",
    keyField: "compatibleApiKey",
    keyLabel: "API key (leave empty for local servers)",
    keyPlaceholder: "optional",
  },
];

const PRESETS = [
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "Ollama (local)", url: "http://localhost:11434/v1" },
  { label: "LM Studio (local)", url: "http://localhost:1234/v1" },
  { label: "Groq", url: "https://api.groq.com/openai/v1" },
  { label: "DeepSeek", url: "https://api.deepseek.com/v1" },
  { label: "Mistral", url: "https://api.mistral.ai/v1" },
];

export function Settings() {
  return can.aiSettings ? <AllSettings /> : <ReadingSettings />;
}

/** The settings of a version without an AI: how the reader behaves. */
function ReadingSettings() {
  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-4xl font-semibold tracking-tight mb-8">Settings</h1>
      <ReadingCard />
      {can.appUpdate && <UpdatesCard />}
    </div>
  );
}

function AllSettings() {
  const { data: s, isLoading } = useSettings();
  const qc = useQueryClient();
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [gkey, setGkey] = useState("");
  const [models, setModels] = useState<{ provider: AiProvider; list: { id: string; name: string }[] } | null>(null);
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);
  const [customModel, setCustomModel] = useState("");

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.saveSettings(patch),
    onSuccess: (data) => qc.setQueryData(keys.settings, data),
  });

  const provider = s?.provider ?? "api";
  const info = PROVIDERS.find((p) => p.id === provider)!;
  const url = baseUrl ?? s?.compatibleBaseUrl ?? "";

  const saveKey = useMutation({
    mutationFn: async () => {
      const k = key.trim();
      const r = await api.testKey(k || undefined, provider, provider === "compatible" ? url : undefined);
      const patch: Record<string, unknown> = {};
      if (k && info.keyField) patch[info.keyField] = k;
      if (provider === "compatible") patch.compatibleBaseUrl = url;
      if (Object.keys(patch).length) await save.mutateAsync(patch);
      return r;
    },
    onSuccess: (r) => {
      setModels({ provider, list: r.models });
      setTest({ ok: true, msg: `Connected · ${r.models.length} models available` });
      setKey("");
    },
    onError: (e) => setTest({ ok: false, msg: (e as Error).message }),
  });

  const sub = provider === "claude-code";
  const cc = useQuery({ queryKey: ["claude-code-status"], queryFn: api.claudeCode, enabled: sub, staleTime: 60_000 });

  const savedKey = info.keyField ? s?.keys[provider as "api" | "openai" | "gemini" | "compatible"] : null;
  const canList = provider === "compatible" ? Boolean(s?.compatibleBaseUrl) : Boolean(savedKey);
  useEffect(() => {
    if (sub || !canList || models?.provider === provider) return;
    api
      .testKey(undefined, provider)
      .then((r) => setModels({ provider, list: r.models }))
      .catch(() => setModels({ provider, list: [] }));
  }, [sub, canList, provider, models?.provider]);

  if (isLoading || !s) return <div className="grid place-items-center py-24"><Spinner /></div>;

  const fetched = models?.provider === provider ? models.list : null;
  let modelOptions: ModelOption[];
  if (sub) modelOptions = [...SUBSCRIPTION];
  else if (provider === "api")
    modelOptions = [
      ...CLAUDE_API.filter((m) => !fetched?.length || fetched.some((x) => x.id === m.id)),
      ...(fetched ?? []).filter((m) => !CLAUDE_API.some((c) => c.id === m.id) && /^claude-(opus|sonnet|haiku|fable)/.test(m.id)).map((m) => ({ id: m.id, name: m.name, note: "" })),
    ];
  else modelOptions = (fetched ?? []).slice(0, 60).map((m) => ({ id: m.id, name: m.name, note: "" }));
  if (s.model && !modelOptions.some((m) => m.id === s.model)) modelOptions.unshift({ id: s.model, name: s.model, note: "Current" });

  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-4xl font-semibold tracking-tight">Settings</h1>
      <p className="text-muted mt-2 mb-8">Everything stays on this computer. Slides are only sent to the AI provider you pick, to be explained.</p>

      <Card icon={<Sparkles className="size-5" />} title="AI provider" desc="Which AI explains your slides. Keys are saved only on this computer.">
        <div className="grid sm:grid-cols-2 gap-2">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setTest(null);
                setKey("");
                save.mutate({ provider: p.id });
              }}
              className={cx(
                "flex items-start gap-3 rounded-2xl border px-4 py-3 text-left transition",
                provider === p.id ? "border-accent bg-accent-soft/50" : "border-line-2 hover:border-accent/50",
              )}
            >
              <span className={cx("mt-0.5 size-4 rounded-full border-2 grid place-items-center shrink-0", provider === p.id ? "border-accent" : "border-line-2")}>
                {provider === p.id && <span className="size-2 rounded-full bg-accent" />}
              </span>
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {p.id === "claude-code" ? <Terminal className="size-3.5" /> : p.id === "compatible" ? <Server className="size-3.5" /> : <KeyRound className="size-3.5" />}
                  {p.name}
                </span>
                <span className="block text-xs text-muted mt-0.5">{p.blurb}</span>
              </span>
            </button>
          ))}
        </div>

        {sub ? (
          <div className="mt-5 text-sm">
            {cc.isLoading ? (
              <span className="inline-flex items-center gap-2 text-muted"><Spinner /> Checking Claude Code…</span>
            ) : cc.data?.available && cc.data.loggedIn ? (
              <Badge tone="good">
                <CheckCircle2 className="size-3" /> Claude Code {cc.data.version ?? ""} · signed in{cc.data.plan ? ` · ${cc.data.plan[0].toUpperCase()}${cc.data.plan.slice(1)} plan` : ""}
              </Badge>
            ) : (
              <div className="flex items-start gap-2 text-bad">
                <AlertCircle className="size-4 mt-0.5 shrink-0" />
                <span>{cc.data?.error ?? (cc.error as Error | null)?.message ?? "Claude Code isn't ready."}</span>
              </div>
            )}
            <p className="text-[13px] text-muted mt-3 leading-relaxed">
              Explanations run through the <code className="text-[12px] bg-bg-2 px-1.5 py-0.5 rounded-md">claude</code> command on this computer and count
              toward your plan's usage limits, like chatting with Claude. No credits needed. If you hit the limit, wait for it to reset.
              Explaining a whole deck at once uses a lot, so explain slides as you read.
            </p>
            <button className="mt-2 inline-flex items-center gap-1 text-[13px] text-accent-ink hover:underline" onClick={() => cc.refetch()}>
              <RefreshCw className="size-3.5" /> Check again
            </button>
          </div>
        ) : (
          <div className="mt-5 border-t border-line pt-5">
            {provider === "compatible" && (
              <Field label="Server address (base URL)" hint="The address that ends in /v1. Pick one below or paste your own.">
                <Input value={url} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://openrouter.ai/api/v1" />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p.url}
                      type="button"
                      onClick={() => setBaseUrl(p.url)}
                      className={cx("h-7 px-2.5 rounded-lg text-[12px] border transition", url === p.url ? "border-accent bg-accent-soft text-accent-ink" : "border-line hover:border-accent/50")}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <div className="flex items-center gap-2 mb-2 mt-3">
              <span className="text-[13px] font-medium">{info.keyLabel}</span>
              {savedKey ? (
                <Badge tone="good"><CheckCircle2 className="size-3" /> Saved · {savedKey}</Badge>
              ) : provider !== "compatible" ? (
                <Badge tone="warn">No key yet</Badge>
              ) : null}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                saveKey.mutate();
              }}
            >
              <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={savedKey ? "Paste a new key to replace it" : info.keyPlaceholder} />
              <Button variant="primary" type="submit" disabled={provider === "compatible" ? !url.trim() : !key.trim() && !savedKey} loading={saveKey.isPending}>
                {key.trim() || (provider === "compatible" && url !== s.compatibleBaseUrl) ? "Save & test" : "Test"}
              </Button>
            </form>
            {test && (
              <div className={cx("mt-3 text-sm flex items-center gap-1.5", test.ok ? "text-good" : "text-bad")}>
                {test.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <AlertCircle className="size-4 shrink-0" />} {test.msg}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
              {info.keyUrl && (
                <a className="inline-flex items-center gap-1 text-accent-ink hover:underline" href={info.keyUrl} target="_blank" rel="noreferrer">
                  {info.keyUrlLabel} <ExternalLink className="size-3.5" />
                </a>
              )}
              {savedKey && info.keyField && (
                <button className="hover:text-bad" onClick={() => confirm("Remove the saved key?") && save.mutate({ [info.keyField!]: "" })}>
                  Remove key
                </button>
              )}
            </div>
            {provider !== "api" && (
              <p className="text-[12.5px] text-muted mt-3 leading-relaxed">
                Pick a model that can read images (vision). Slide pointers are most precise with Claude; other models may place them less exactly.
              </p>
            )}
          </div>
        )}
      </Card>

      <Card icon={<Cpu className="size-5" />} title="Model" desc="Smarter models explain better and cost more (or use more of your plan). You can switch any time; existing explanations are kept.">
        {modelOptions.length > 0 ? (
          <div className="grid gap-2 max-h-[420px] overflow-y-auto pr-1">
            {modelOptions.map((m) => (
              <button
                key={m.id}
                onClick={() => save.mutate({ model: m.id })}
                className={cx(
                  "flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition",
                  s.model === m.id ? "border-accent bg-accent-soft/50" : "border-line-2 hover:border-accent/50",
                )}
              >
                <span className={cx("size-4 rounded-full border-2 grid place-items-center shrink-0", s.model === m.id ? "border-accent" : "border-line-2")}>
                  {s.model === m.id && <span className="size-2 rounded-full bg-accent" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{m.name}</span>
                  {m.note && <span className="block text-xs text-muted mt-0.5">{m.note}</span>}
                </span>
                <code className="text-[11px] text-muted truncate max-w-56">{m.id}</code>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">{canList ? "Loading models…" : "Connect the provider above to see its models."}</p>
        )}
        {!sub && (
          <form
            className="flex gap-2 mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (customModel.trim()) save.mutate({ model: customModel.trim() });
              setCustomModel("");
            }}
          >
            <Input value={customModel} onChange={(e) => setCustomModel(e.target.value)} placeholder="Or type a model id, e.g. gpt-5-mini, gemini-2.5-pro, llama3.2-vision" />
            <Button type="submit" disabled={!customModel.trim()}>Use</Button>
          </form>
        )}
      </Card>

      <Card icon={<Gauge className="size-5" />} title="Quality & cost">
        <div className="grid sm:grid-cols-2 gap-5">
          <Field label="Thinking effort" hint="Higher thinks longer before explaining: better on hard math, slower and pricier.">
            <Segmented<Effort>
              value={s.effort}
              onChange={(v) => save.mutate({ effort: v })}
              options={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
              ]}
            />
          </Field>
          <Field label="Slide image detail" hint="High reads tiny text and dense diagrams better; uses ~3x the image tokens.">
            <Segmented<ImageDetail>
              value={s.imageDetail}
              onChange={(v) => save.mutate({ imageDetail: v })}
              options={[
                { value: "standard", label: <span className="inline-flex items-center gap-1.5"><ImageIcon className="size-3.5" /> Standard</span> },
                { value: "high", label: "High" },
              ]}
            />
          </Field>
          <Field label="Explain ahead" hint="With Auto on, also explain this many upcoming slides so they're ready when you get there.">
            <Segmented<string>
              value={String(s.prefetchAhead)}
              onChange={(v) => save.mutate({ prefetchAhead: Number(v) })}
              options={["0", "1", "2", "3", "5"].map((v) => ({ value: v, label: v === "0" ? <span className="inline-flex items-center gap-1"><Zap className="size-3.5" />Off</span> : v }))}
            />
          </Field>
          <Field label="Default explanation language" hint="Courses can override this.">
            <Select value={s.defaultLanguage} onChange={(v) => save.mutate({ defaultLanguage: v })} options={LANGUAGES.map((l) => ({ value: l, label: l === "auto" ? "Same as slides" : l }))} />
          </Field>
        </div>
      </Card>

      <ReadingCard />

      {can.driveImport && <Card icon={<CloudDownload className="size-5" />} title="Google Drive (optional)" desc="Public folders import without this. A Google API key with the Drive API enabled helps with very large folders.">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ googleApiKey: gkey.trim() });
            setGkey("");
          }}
        >
          <Input type="password" value={gkey} onChange={(e) => setGkey(e.target.value)} placeholder={s.hasGoogleApiKey ? "Saved · paste to replace" : "AIza…"} />
          <Button type="submit" disabled={!gkey.trim()}>Save</Button>
          {s.hasGoogleApiKey && <Button variant="ghost" type="button" onClick={() => save.mutate({ googleApiKey: "" })}>Remove</Button>}
        </form>
      </Card>}

      {can.appUpdate && <UpdatesCard />}

      <Card icon={<FolderOpen className="size-5" />} title="On this computer">
        <dl className="grid gap-3 text-sm">
          <div className="flex items-center gap-3">
            <dt className="w-40 text-muted">Library folder</dt>
            <dd className="min-w-0"><code className="text-[12.5px] bg-bg-2 px-2 py-1 rounded-lg break-all">{s.dataDir}</code></dd>
          </div>
          <div className="flex items-center gap-3">
            <dt className="w-40 text-muted flex items-center gap-1.5"><FileCog className="size-4" /> PowerPoint / Word</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {s.powerPointAvailable && <Badge tone="good"><CheckCircle2 className="size-3" /> PowerPoint found</Badge>}
              {s.sofficeAvailable ? (
                <Badge tone="good"><CheckCircle2 className="size-3" /> LibreOffice found</Badge>
              ) : s.powerPointAvailable ? (
                <span className="text-[13px] text-muted">Install LibreOffice to open Word files with their layout.</span>
              ) : (
                <span className="text-[13px]"><Badge tone="warn">LibreOffice not found</Badge> <span className="text-muted ml-1">Install it to open .pptx/.docx, or upload PDFs.</span></span>
              )}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}

function UpdatesCard() {
  return (
    <Card id="updates" icon={<ArrowUpCircle className="size-5" />} title="Updates" desc="New versions come from the app's GitHub releases.">
      <UpdatePanel />
    </Card>
  );
}

/** Preferences for the slide reader, kept on this computer. */
function ReadingCard() {
  const [tips, setTips] = usePointerTips();
  return (
    <Card icon={<MousePointer2 className="size-5" />} title="Reading">
      <Field label="Pointer popups" hint="Hovering a numbered pointer on a slide shows what it is next to the mouse.">
        <Segmented<string>
          value={tips ? "on" : "off"}
          onChange={(v) => setTips(v === "on")}
          options={[
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
        />
      </Field>
    </Card>
  );
}

function Card({ id, icon, title, desc, children }: { id?: string; icon: React.ReactNode; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-3xl bg-surface border border-line shadow-card p-6 mb-5">
      <div className="flex items-start gap-3 mb-4">
        <div className="size-10 rounded-xl grid place-items-center bg-accent-soft text-accent-ink shrink-0">{icon}</div>
        <div>
          <h2 className="font-semibold text-[16px]">{title}</h2>
          {desc && <p className="text-[13px] text-muted mt-0.5">{desc}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
