"use server";

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { revalidatePath } from "next/cache";
import { createApiToken, listApiTokens, revokeApiToken, setTokenAutofill } from "@/lib/api-tokens";
import { requireAuth } from "@/lib/auth";
import { changeRule, confirmSubmission, retryCheck, stopForBrowser } from "@/lib/auto-apply/queue";
import { TASKS, modelInfo, type Effort, type Task } from "@/lib/ai/models";
import { isMockAI } from "@/lib/env";
import { AutoApplySchema, getConfig, getSecret, saveConfig, SECRET_NAMES, secretStatus, setSecret } from "@/lib/settings";
import { getCv } from "@/lib/profile";
import { approveTransfers, discoveryMatcher, suggestTransfers } from "@/lib/matching/transfer";
import { cvTerms } from "@/lib/sources/cv-terms";
import { cleanSlug } from "@/lib/sources/ats";
import type { ActionResult } from "@/components/forms";

const r = (ok: boolean, message: string): ActionResult => ({ ok, message, at: Date.now() });
const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
// ConfigSchema enforces the same ranges as the inputs. An empty value must
// never become 0, especially when 0 removes the spending limit.
const num = (fd: FormData, k: string) => {
  const raw = String(fd.get(k) ?? "").trim();
  return raw ? Number(raw) : NaN;
};

export async function saveKeysAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  if (SECRET_NAMES.some(n => fd.get(`clear_${n}`) === "on" && String(fd.get(n) ?? "").trim())) {
    return r(false, "Choose either a replacement key or removal for each provider.");
  }
  let saved = false;
  let removed = false;
  let fallback = false;
  for (const n of SECRET_NAMES) {
    const v = String(fd.get(n) ?? "").trim();
    if (fd.get(`clear_${n}`) === "on") {
      const status = secretStatus(n);
      if (!status.saved) continue;
      setSecret(n, null);
      removed = true;
      fallback ||= status.server;
    } else if (v) {
      setSecret(n, v);
      saved = true;
    }
  }
  revalidatePath("/", "layout");
  if (fallback) return r(true, "Keys updated. A server key is now in use in place of a removed key.");
  if (removed) return r(true, "Keys updated. Selected keys removed.");
  return r(true, saved ? "Keys saved (encrypted)." : "Nothing changed.");
}

export async function saveAiAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  if (!Number.isFinite(num(fd, "monthlyBudgetUsd")) || num(fd, "monthlyBudgetUsd") < 0) {
    return r(false, "Enter a monthly budget in USD, or enter 0 for no limit.");
  }
  for (const t of Object.keys(TASKS) as Task[]) {
    if (fd.get(`model_${t}`) !== "__custom") continue;
    const id = String(fd.get(`custom_${t}`) ?? "").trim();
    if (!id || !modelInfo(id).efforts.length) return r(false, `Choose a writing model for “${TASKS[t].label}”.`);
  }
  try {
    saveConfig((c) => {
      for (const t of Object.keys(TASKS) as Task[]) {
        const model = String(fd.get(`model_${t}`) ?? "").trim() || c.ai.routes[t].model;
        const custom = String(fd.get(`custom_${t}`) ?? "").trim();
        const chosen = model === "__custom" ? custom : model;
        const effort = String(fd.get(`effort_${t}`) ?? c.ai.routes[t].effort) as Effort;
        if (!modelInfo(chosen).efforts.includes(effort)) throw new Error("Unsupported reasoning effort");
        // ConfigSchema turns this off unless both the task and the chosen model can use fast mode.
        c.ai.routes[t] = { model: chosen, effort, fast: fd.get(`fast_${t}`) === "on" };
      }
      c.ai.autoScore = fd.get("autoScore") === "on";
      c.ai.autoVerify = fd.get("autoVerify") === "on";
      c.ai.maxAutoScorePerRun = num(fd, "maxAutoScorePerRun");
      c.ai.minPrescoreForAI = num(fd, "minPrescoreForAI");
      c.ai.screen.enabled = fd.get("screenEnabled") === "on";
      c.ai.screen.minScore = num(fd, "screenMinScore");
      c.ai.monthlyBudgetUsd = num(fd, "monthlyBudgetUsd");
    });
  } catch {
    return r(false, "Check your models, reasoning effort, limits and scores.");
  }
  revalidatePath("/settings");
  return r(true, "AI settings saved.");
}

export async function testKeysAction(_: ActionResult): Promise<ActionResult> {
  await requireAuth();
  if (isMockAI()) return r(false, "Key testing is unavailable in test mode.");
  const routes = getConfig().ai.routes;
  const models = [...new Set(Object.values(routes).map((x) => x.model))];
  const results: string[] = [];
  let ok = true;
  for (const m of models) {
    const info = modelInfo(m);
    const key = getSecret(info.provider === "openai" ? "openai_api_key" : "anthropic_api_key");
    if (!key) {
      results.push(`${m}: no ${info.provider === "openai" ? "OpenAI" : "Anthropic"} key`);
      ok = false;
      continue;
    }
    try {
      // Retrieving model metadata is free and confirms both the key and model access.
      if (info.provider === "openai") await new OpenAI({ apiKey: key, timeout: 15_000, maxRetries: 0 }).models.retrieve(m);
      else await new Anthropic({ apiKey: key, timeout: 15_000, maxRetries: 0 }).models.retrieve(m);
      results.push(`${m}: OK`);
    } catch (err) {
      ok = false;
      const status = (err as { status?: number }).status;
      const reason = status === 401 || status === 403 ? "key rejected" : status === 404 ? "model not available to this key"
        : status ? `request failed (HTTP ${status})` : "request failed";
      results.push(`${m}: ${reason}`);
    }
  }
  return r(ok, results.join(" · "));
}

export async function suggestTransfersAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  if (fd.get("confirm") !== "on") return r(false, "Confirm the AI request first.");
  try {
    const count = await suggestTransfers(String(fd.get("quote")));
    revalidatePath("/settings");
    return r(true, count ? "Review the suggestions below. Your saved choices are unchanged." : "No new phrases found.");
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Could not generate suggestions.");
  }
}

export async function approveTransfersAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  try {
    approveTransfers(String(fd.get("revision")), fd.getAll("phrase").map(String));
    revalidatePath("/", "layout");
    return r(true, "Transferable skills saved.");
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Could not save the selected phrases.");
  }
}

export async function saveSourcesAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const keywords = [...new Set(list(fd.get("keywords")))];
  if (keywords.length > 8) return r(false, "Enter up to 8 search keywords. Only the first 6 are used per fetch.");
  const cvDiscovery = fd.get("cvDiscovery") === "on";
  const broadDiscovery = cvDiscovery && fd.get("broadDiscovery") === "on";
  const cvTermIds = [...new Set(fd.getAll("cvTerm").map(String))];
  if (cvDiscovery) {
    const { cv } = getCv();
    if (!discoveryMatcher(cv).ready) return r(false, "Add skills or experience to your CV before using CV discovery.");
    if (cvTermIds.length > 6) return r(false, "Choose up to 6 CV skills for board searches.");
    const available = new Set(cvTerms(cv).map(t => t.id));
    if (cvTermIds.some(id => !available.has(id))) return r(false, "Your CV skills changed. Reload and check your choices.");
  }
  try {
    saveConfig((c) => {
      c.search.cvDiscovery = cvDiscovery;
      c.search.broadDiscovery = broadDiscovery;
      if (cvDiscovery && !broadDiscovery) c.search.cvTermIds = cvTermIds;
      c.search.keywords = keywords;
      c.search.location = String(fd.get("location") ?? "").trim() || "Belfast";
      c.search.radiusMiles = num(fd, "radiusMiles");
      c.search.maxAgeDays = num(fd, "maxAgeDays");
      c.search.includeRemote = fd.get("includeRemote") === "on";
      c.search.includeROI = fd.get("includeROI") === "on";
      c.search.includeRelocationLocations = fd.get("includeRelocationLocations") === "on";
      for (const k of ["jobapplyni", "nics", "hscni"] as const) {
        c.sources[k].enabled = fd.get(k) === "on";
      }
      c.sources.adzuna = { enabled: fd.get("adzuna") === "on", appId: String(fd.get("adzunaAppId") ?? "").trim() };
      c.sources.reed = { enabled: fd.get("reed") === "on" };
      c.sources.remotive = { enabled: fd.get("remotive") === "on" };
      c.sources.himalayas = { enabled: fd.get("himalayas") === "on" };
      for (const k of ["greenhouse", "lever", "ashby"] as const) {
        const boards = list(fd.get(`${k}Boards`)).map((b) => (k === "lever" && /^eu:/i.test(b) ? `eu:${cleanSlug(b.slice(3))}` : cleanSlug(b)));
        c.sources[k] = { enabled: fd.get(k) === "on", boards: [...new Set(boards)].slice(0, 50) };
      }
      c.schedule.enabled = fd.get("scheduleEnabled") === "on";
      c.schedule.intervalHours = num(fd, "intervalHours");
    });
  } catch {
    return r(false, "Check the search radius, age of listings and schedule interval.");
  }
  revalidatePath("/settings");
  revalidatePath("/jobs");
  return r(true, "Sources saved.");
}

export type TokenResult = { ok: boolean; message?: string; id?: string; token?: string; name?: string; autofill?: boolean; at?: number } | null;

export async function createExtensionTokenAction(_: TokenResult, fd: FormData): Promise<TokenResult> {
  await requireAuth();
  const name = String(fd.get("name") ?? "").trim() || "Chrome";
  if (listApiTokens().length >= 20) return { ok: false, message: "Disconnect a browser you no longer use first.", at: Date.now() };
  const { id, token } = createApiToken(name, { autofill: fd.get("autofill") === "on" });
  revalidatePath("/settings");
  return { ok: true, id, token, name, autofill: fd.get("autofill") === "on", at: Date.now() };
}

export async function setExtensionAutofillAction(fd: FormData) {
  await requireAuth();
  if (fd.get("on") !== "1") stopForBrowser(String(fd.get("id") ?? ""));
  setTokenAutofill(String(fd.get("id") ?? ""), fd.get("on") === "1");
  revalidatePath("/settings");
}

export async function revokeExtensionTokenAction(fd: FormData) {
  await requireAuth();
  stopForBrowser(String(fd.get("id") ?? ""));
  revokeApiToken(String(fd.get("id") ?? ""));
  revalidatePath("/settings");
}

export async function saveAutoApplyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const parsed = AutoApplySchema.safeParse({
    mode: fd.get("mode"), above: num(fd, "above"), dailyLimit: num(fd, "dailyLimit"),
    sites: fd.getAll("sites"),
    allowCvDeletion: fd.get("mode") === "send" && fd.getAll("sites").includes("NIJobs") && fd.get("allowCvDeletion") === "on",
    browserId: fd.get("browserId") ?? "", revision: fd.get("revision"),
  });
  if (!parsed.success) return r(false, "Choose at least one site, a mode, a fit score from 0 to 100 and a daily limit from 1 to 20.");
  if (parsed.data.mode === "send" && fd.get("confirm") !== "on") return r(false, "Confirm that Jobs may send applications for you.");
  try {
    changeRule(parsed.data);
  } catch (error) {
    return r(false, error instanceof Error ? error.message : "Couldn’t save auto-apply settings.");
  }
  revalidatePath("/", "layout");
  return r(true, "Auto-apply settings saved.");
}

export async function stopAutoApplyAction() {
  await requireAuth();
  changeRule({ ...getConfig().autoApply, mode: "off" });
  revalidatePath("/", "layout");
}

export async function reviewAutoApplyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const confirmed = fd.get("operation") === "confirm";
  if (!confirmed && fd.get("operation") !== "retry") return r(false, "Unknown auto-apply action.");
  const ok = confirmed ? confirmSubmission(id) : retryCheck(id, String(fd.get("revision")));
  revalidatePath("/", "layout");
  return ok ? r(true, confirmed ? "Recorded as sent." : "Queued for another check.") : r(false, "This attempt changed. Refresh to see its status.");
}
