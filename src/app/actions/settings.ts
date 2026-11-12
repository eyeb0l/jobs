"use server";

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { revalidatePath } from "next/cache";
import { createApiToken, listApiTokens, revokeApiToken, setTokenAutofill } from "@/lib/api-tokens";
import { requireAuth } from "@/lib/auth";
import { TASKS, modelInfo, type Effort, type Task } from "@/lib/ai/models";
import { getConfig, getSecret, saveConfig, setSecret, type SecretName } from "@/lib/settings";
import { cleanSlug } from "@/lib/sources/ats";
import type { ActionResult } from "@/components/forms";

const r = (ok: boolean, message: string): ActionResult => ({ ok, message, at: Date.now() });
const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
const num = (fd: FormData, k: string, fallback: number) => {
  const n = Number(String(fd.get(k) ?? "").trim());
  return Number.isFinite(n) ? n : fallback;
};

export async function saveKeysAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const names: SecretName[] = ["openai_api_key", "anthropic_api_key", "adzuna_app_key", "reed_api_key"];
  let changed = 0;
  for (const n of names) {
    const v = String(fd.get(n) ?? "").trim();
    if (fd.get(`clear_${n}`) === "on") {
      setSecret(n, null);
      changed++;
    } else if (v) {
      setSecret(n, v);
      changed++;
    }
  }
  revalidatePath("/", "layout");
  return r(true, changed ? "Keys saved (encrypted)." : "Nothing changed.");
}

export async function saveAiAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  try {
    saveConfig((c) => {
      for (const t of Object.keys(TASKS) as Task[]) {
        const model = String(fd.get(`model_${t}`) ?? "").trim() || c.ai.routes[t].model;
        const custom = String(fd.get(`custom_${t}`) ?? "").trim();
        const chosen = model === "__custom" ? custom || c.ai.routes[t].model : model;
        let effort = String(fd.get(`effort_${t}`) ?? c.ai.routes[t].effort) as Effort;
        if (!modelInfo(chosen).efforts.includes(effort)) effort = modelInfo(chosen).efforts.includes("medium") ? "medium" : modelInfo(chosen).efforts[0]!;
        c.ai.routes[t] = { model: chosen, effort };
      }
      c.ai.autoScore = fd.get("autoScore") === "on";
      c.ai.autoVerify = fd.get("autoVerify") === "on";
      c.ai.maxAutoScorePerRun = Math.round(Math.max(0, Math.min(200, num(fd, "maxAutoScorePerRun", c.ai.maxAutoScorePerRun))));
      c.ai.minPrescoreForAI = Math.max(0, Math.min(100, num(fd, "minPrescoreForAI", c.ai.minPrescoreForAI)));
      c.ai.screen.enabled = fd.get("screenEnabled") === "on";
      c.ai.screen.minScore = Math.max(0, Math.min(100, num(fd, "screenMinScore", c.ai.screen.minScore)));
      c.ai.monthlyBudgetUsd = Math.max(0, num(fd, "monthlyBudgetUsd", c.ai.monthlyBudgetUsd));
    });
  } catch {
    return r(false, "Some values weren't valid.");
  }
  revalidatePath("/settings");
  return r(true, "AI settings saved.");
}

export async function testKeysAction(_: ActionResult): Promise<ActionResult> {
  await requireAuth();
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
      results.push(`${m}: ${status === 401 ? "key rejected" : status === 404 ? "model not available to this key" : (err as Error).message}`);
    }
  }
  return r(ok, results.join(" · "));
}

export async function saveSourcesAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  try {
    saveConfig((c) => {
      c.search.keywords = list(fd.get("keywords")).slice(0, 8);
      c.search.location = String(fd.get("location") ?? "").trim() || "Belfast";
      c.search.radiusMiles = Math.round(Math.max(0, Math.min(200, num(fd, "radiusMiles", c.search.radiusMiles))));
      c.search.maxAgeDays = Math.round(Math.max(1, Math.min(90, num(fd, "maxAgeDays", c.search.maxAgeDays))));
      c.search.includeRemote = fd.get("includeRemote") === "on";
      c.search.includeROI = fd.get("includeROI") === "on";
      c.sources.adzuna = { enabled: fd.get("adzuna") === "on", appId: String(fd.get("adzunaAppId") ?? "").trim() };
      c.sources.reed = { enabled: fd.get("reed") === "on" };
      c.sources.remotive = { enabled: fd.get("remotive") === "on" };
      c.sources.himalayas = { enabled: fd.get("himalayas") === "on" };
      for (const k of ["greenhouse", "lever", "ashby"] as const) {
        const boards = list(fd.get(`${k}Boards`)).map((b) => (k === "lever" && /^eu:/i.test(b) ? `eu:${cleanSlug(b.slice(3))}` : cleanSlug(b)));
        c.sources[k] = { enabled: fd.get(k) === "on", boards: [...new Set(boards)].slice(0, 50) };
      }
      c.schedule.enabled = fd.get("scheduleEnabled") === "on";
      c.schedule.intervalHours = Math.round(Math.max(1, Math.min(168, num(fd, "intervalHours", c.schedule.intervalHours))));
    });
  } catch {
    return r(false, "Some values weren't valid.");
  }
  revalidatePath("/settings");
  return r(true, "Sources saved.");
}

export type TokenResult = { ok: boolean; message?: string; token?: string; name?: string; autofill?: boolean; at?: number } | null;

export async function createExtensionTokenAction(_: TokenResult, fd: FormData): Promise<TokenResult> {
  await requireAuth();
  const name = String(fd.get("name") ?? "").trim() || "Chrome";
  if (listApiTokens().length >= 20) return { ok: false, message: "Disconnect a browser you no longer use first.", at: Date.now() };
  const { token } = createApiToken(name, { autofill: fd.get("autofill") === "on" });
  revalidatePath("/settings");
  return { ok: true, token, name, autofill: fd.get("autofill") === "on", at: Date.now() };
}

export async function setExtensionAutofillAction(fd: FormData) {
  await requireAuth();
  setTokenAutofill(String(fd.get("id") ?? ""), fd.get("on") === "1");
  revalidatePath("/settings");
}

export async function revokeExtensionTokenAction(fd: FormData) {
  await requireAuth();
  revokeApiToken(String(fd.get("id") ?? ""));
  revalidatePath("/settings");
}
