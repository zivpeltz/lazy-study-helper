import { Router } from "express";
import { h } from "./util.ts";
import { publicSettings, saveSettings, PROVIDERS, type Settings } from "../store/settings.ts";
import { listProviderModels, SUBSCRIPTION_MODELS } from "../ai/client.ts";
import type { AiProvider } from "../../shared/types.ts";
import { cliStatus, getPlanUsage } from "../ai/claudeCode.ts";
import { getSettings } from "../store/settings.ts";

export const settingsRouter = Router();

settingsRouter.get("/", h((_req, res) => res.json(publicSettings())));

settingsRouter.put(
  "/",
  h((req, res) => {
    const b = req.body as Partial<Settings>;
    const patch: Partial<Settings> = {};
    if (b.provider && PROVIDERS.includes(b.provider)) patch.provider = b.provider;
    for (const k of ["anthropicApiKey", "openaiApiKey", "geminiApiKey", "compatibleApiKey", "compatibleBaseUrl"] as const) {
      if (typeof b[k] === "string") patch[k] = b[k];
    }
    if (typeof b.googleApiKey === "string") patch.googleApiKey = b.googleApiKey;
    if (typeof b.model === "string" && b.model.trim()) patch.model = b.model;
    if (b.effort && ["low", "medium", "high"].includes(b.effort)) patch.effort = b.effort;
    if (b.imageDetail && ["standard", "high"].includes(b.imageDetail)) patch.imageDetail = b.imageDetail;
    if (b.prefetchAhead !== undefined) patch.prefetchAhead = Number(b.prefetchAhead);
    if (typeof b.defaultLanguage === "string") patch.defaultLanguage = b.defaultLanguage || "auto";
    saveSettings(patch);
    res.json(publicSettings());
  }),
);

/** Check a provider's key (the given one, or the saved one) and list the models it can use. */
settingsRouter.post(
  "/test",
  h(async (req, res) => {
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const provider: AiProvider = PROVIDERS.includes(req.body?.provider) ? req.body.provider : "api";
    const models = await listProviderModels(provider, { apiKey: str(req.body?.apiKey), baseUrl: str(req.body?.baseUrl) });
    res.json({ ok: true, models });
  }),
);

/** Is Claude Code installed and signed in? (Costs nothing: no model call.) */
settingsRouter.get(
  "/claude-code",
  h(async (_req, res) => {
    res.json({ ...(await cliStatus()), models: SUBSCRIPTION_MODELS });
  }),
);

/** Subscription usage as last reported by Claude Code (updated after every request). */
settingsRouter.get(
  "/usage",
  h((_req, res) => {
    res.json({ provider: getSettings().provider, plan: getPlanUsage() });
  }),
);
