import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { Decision, DecisionCreateParams } from "openai/resources/decisions";
import type { z } from "zod";
import { all, get, now, run } from "../db";
import { monthRangeUtc, monthStartUtc } from "../text";
import { isMockAI } from "../env";
import { getConfig, getSecret } from "../settings";
import { DECISIONS_MODEL, ledgerUsd, modelInfo, supportsFastMode, type DecisionTask, type ModelInfo, type Task } from "./models";

export class AIUnavailableError extends Error {}
export class AIBudgetError extends Error {}

/** Problems that would fail every remaining job too, so a batch stops instead of working through them. */
export const SETUP_PROBLEM = /API key|budget|recognise the configured model/i;

export interface StructuredRequest<T> {
  task: Task;
  schema: z.ZodType<T>;
  schemaName: string;
  system: string;
  input: string;
  maxOutputTokens?: number;
  /** Overrides the task's saved fast mode setting. Ignored where the task or model can't use fast mode. */
  fast?: boolean;
  /** Deterministic output used when JOBS_AI_PROVIDER=mock (tests). Never used in production. */
  mock: () => T;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  provider: string;
  /** Whether the provider ran the call in fast mode, whatever was requested. */
  fast: boolean;
}

export function aiStatus(): { openai: boolean; anthropic: boolean; mock: boolean } {
  return { openai: !!getSecret("openai_api_key"), anthropic: !!getSecret("anthropic_api_key"), mock: isMockAI() };
}

/** Whether the model configured for `task` has credentials available. */
export function aiAvailable(task: Task): boolean {
  if (isMockAI()) return true;
  const info = modelInfo(getConfig().ai.routes[task].model);
  return info.provider === "openai" ? !!getSecret("openai_api_key") : !!getSecret("anthropic_api_key");
}

export function monthSpendUsd(date = new Date()): number {
  const spend = get<{ s: number | null }>("SELECT SUM(cost_usd) AS s FROM ai_usage WHERE created_at >= ? AND created_at < ?", ...monthRangeUtc(date));
  return ledgerUsd(spend?.s ?? 0);
}

type UsageTotals = { calls: number; cost: number; failed: number; failedCost: number; unmetered: number };
const usageTotals = `COUNT(*) AS calls, SUM(cost_usd) AS cost, COUNT(*) FILTER (WHERE ok = 0) AS failed,
  SUM(CASE WHEN ok = 0 THEN cost_usd ELSE 0 END) AS failedCost,
  COUNT(*) FILTER (WHERE provider != 'mock' AND input_tokens = 0 AND output_tokens = 0) AS unmetered`;

/** Only completed UTC months with activity. A missing record cannot establish zero spend. */
export function usageHistory(date = new Date()) {
  const start = new Date(Date.UTC(date.getUTCFullYear() - 1, date.getUTCMonth(), 1)).toISOString();
  return all<UsageTotals & { month: string }>(
    `SELECT substr(created_at, 1, 7) AS month, ${usageTotals}
     FROM ai_usage WHERE created_at >= ? AND created_at < ?
     GROUP BY month ORDER BY month DESC`,
    start, monthStartUtc(date),
  );
}

/** Use the budget's UTC month and one snapshot for both the breakdown and totals. Never select raw diagnostics. */
export function monthlyUsage(date = new Date()) {
  const [start, reset] = monthRangeUtc(date);
  const rows = all<UsageTotals & { task: string; model: string; fast: number; inp: number; out: number }>(
    `SELECT task, model, fast, SUM(input_tokens) AS inp, SUM(output_tokens) AS out, ${usageTotals}
     FROM ai_usage WHERE created_at >= ? AND created_at < ?
     GROUP BY task, model, fast ORDER BY cost DESC, task, model, fast`,
    start, reset,
  );
  const totals = { calls: 0, cost: 0, failed: 0, failedCost: 0, unmetered: 0 };
  for (const row of rows) {
    totals.calls += row.calls;
    totals.cost += row.cost;
    totals.failed += row.failed;
    totals.failedCost += row.failedCost;
    totals.unmetered += row.unmetered;
  }
  totals.cost = ledgerUsd(totals.cost);
  totals.failedCost = ledgerUsd(totals.failedCost);
  return { rows, totals, reset };
}

type Usage = { input_tokens: number; output_tokens: number; speed?: string | null };

function record(task: Task | DecisionTask, provider: string, model: string, usage: Usage | null | undefined, fast: boolean, error?: string) {
  // Treat invalid counters as unreported. In particular they cannot refund a previous call.
  const inTok = usage && Number.isSafeInteger(usage.input_tokens) && usage.input_tokens > 0 ? usage.input_tokens : 0;
  const outTok = usage && Number.isSafeInteger(usage.output_tokens) && usage.output_tokens > 0 ? usage.output_tokens : 0;
  const info = modelInfo(model);
  // Fast mode costs twice the standard price on every model we know of, so assume that for one we don't.
  const rates = !fast ? info : info.fastMode ?? { inputPerM: info.inputPerM * 2, outputPerM: info.outputPerM * 2 };
  const cost = (inTok * rates.inputPerM + outTok * rates.outputPerM) / 1_000_000;
  run(
    "INSERT INTO ai_usage (created_at, task, provider, model, input_tokens, output_tokens, cost_usd, ok, error, fast) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    now(),
    task,
    provider,
    model,
    inTok,
    outTok,
    cost,
    error ? 0 : 1,
    error ?? null,
    fast ? 1 : 0,
  );
}

/** One ledger row per logical request, including SDK retries. Read usage before validating the
 * answer, since an unusable answer may still be billed. Neither exception text nor output is safe to store. */
async function paidRequest<R extends { usage?: Usage | null; service_tier?: string | null }, T>(
  task: Task | DecisionTask, info: ModelInfo, requestedFast: boolean,
  send: (key: string) => Promise<R>, read: (reply: R, fast: boolean) => T,
): Promise<T> {
  checkBudget();
  const provider = info.provider === "openai" ? "OpenAI" : "Anthropic";
  const apiKey = getSecret(info.provider === "openai" ? "openai_api_key" : "anthropic_api_key");
  if (!apiKey) throw new AIUnavailableError(`Add an ${provider} API key in Settings to use ${info.label}.`);

  let reply: R | undefined;
  let fast = requestedFast;
  let failure: string | undefined;
  try {
    reply = await send(apiKey);
    const tier = info.provider === "openai" ? reply.service_tier : reply.usage?.speed;
    if (tier) fast = tier === "fast" || tier === "priority";
    return await read(reply, fast);
  } catch (err) {
    failure = reply ? "Unusable response" : "Provider request failed";
    if (reply) throw err;
    // Fast mode has its own rate limit and capacity on Claude, so standard speed may still work.
    if (requestedFast && err instanceof Anthropic.APIError && (err.status === 429 || err.status === 529)) {
      throw new Error("Anthropic’s fast mode limit was reached. Try again shortly, or turn off Fast mode.");
    }
    throw friendlyError(err, provider);
  } finally {
    record(task, info.provider, info.id, reply?.usage, fast, failure);
  }
}

function structuredOutput<T>(schema: z.ZodType<T>, text?: string): T {
  if (!text) throw new Error("The model returned no usable output.");
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Error("The model returned invalid structured output.");
  }
}

function checkBudget() {
  const { monthlyBudgetUsd } = getConfig().ai;
  if (monthlyBudgetUsd > 0 && monthSpendUsd() >= monthlyBudgetUsd) {
    const limit = monthlyBudgetUsd.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 9 });
    throw new AIBudgetError(`Monthly AI budget of $${limit} reached. It resets at the start of next month (UTC).`);
  }
}

// Models that support Anthropic's server-side refusal fallback ("default" routing).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1"]);

/** A caller can check contract details the provider's JSON schema cannot express.
 * Do this inside the metered read, as with Decisions, before recording success. */
export async function generateStructured<T>(req: StructuredRequest<T>, check?: (reply: StructuredResult<T>) => void): Promise<StructuredResult<T>> {
  function checked(reply: StructuredResult<T>) {
    check?.(reply);
    return reply;
  }
  const route = getConfig().ai.routes[req.task];
  const info = modelInfo(route.model);
  const useFast = (req.fast ?? route.fast) && supportsFastMode(info.id, req.task);

  if (isMockAI()) {
    const data = req.schema.parse(req.mock());
    const reply = checked({ data, model: "mock", provider: "mock", fast: useFast });
    record(req.task, "mock", "mock", null, useFast);
    return reply;
  }

  const maxTokens = req.maxOutputTokens ?? 16000;

  if (info.provider === "openai") {
    return paidRequest(req.task, info, useFast, async apiKey => {
      const client = new OpenAI({ apiKey, timeout: 180_000, maxRetries: 1 });
      // Even responses.create() walks the output to construct output_text. Read the
      // envelope first so a missing message cannot hide usage or the served tier.
      const response = await client.responses.create({
        model: info.id,
        store: false,
        instructions: req.system,
        input: req.input,
        reasoning: { effort: route.effort },
        max_output_tokens: maxTokens,
        text: { format: zodTextFormat(req.schema as z.ZodType, req.schemaName) },
        // Without a tier, OpenAI uses the project's default, which can itself be fast. So ask for standard explicitly.
        ...(info.fastMode ? { service_tier: useFast ? ("fast" as const) : ("default" as const) } : {}),
      }).asResponse();
      return response.json() as Promise<OpenAI.Responses.Response>;
    }, (response, fast) => {
      if (response.status !== "completed") throw new Error("The model returned an incomplete response.");
      // Commentary can precede the answer. Only final messages contain structured text.
      if (!Array.isArray(response.output)) throw new Error("The model returned no usable output.");
      const parts = response.output.flatMap(item =>
        item?.type === "message" && (item.phase == null || item.phase === "final_answer") ? item.content : []);
      if (parts.some(part => part?.type === "refusal")) throw new Error("The model declined this request.");
      const data = structuredOutput(req.schema, parts.find(part => part?.type === "output_text")?.text);
      return checked({ data, model: info.id, provider: info.provider, fast });
    });
  }

  const effort = route.effort === "none" ? "low" : route.effort;
  const useFallback = FALLBACK_MODELS.has(info.id);
  const fastBeta = useFast ? info.fastMode?.beta : undefined;
  // Keep the structured-output header normally added by messages.parse().
  const betas = ["structured-outputs-2025-12-15"];
  if (useFallback) betas.push("server-side-fallback-2026-07-01");
  if (fastBeta) betas.push(fastBeta);
  return paidRequest(req.task, info, useFast, apiKey => {
    const client = new Anthropic({ apiKey, timeout: 300_000, maxRetries: 1 });
    return client.beta.messages.create({
      model: info.id,
      max_tokens: maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.input }],
      output_config: { effort, format: betaZodOutputFormat(req.schema as z.ZodType) },
      betas,
      ...(useFallback ? { fallbacks: "default" as const } : {}),
      ...(useFast ? { speed: "fast" as const } : {}),
    });
  }, (response, fast) => {
    if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (response.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens before finishing.");
    if (response.stop_reason !== "end_turn") throw new Error("The model returned an incomplete response.");
    if (!Array.isArray(response.content)) throw new Error("The model returned no usable output.");
    const data = structuredOutput(req.schema, response.content.find(block => block?.type === "text")?.text);
    return checked({ data, model: response.model, provider: info.provider, fast });
  });
}

export type DecisionQuestion = DecisionCreateParams["questions"][number];
export type DecisionAnswer = Decision["answers"][number];

export interface DecisionRequest {
  task: DecisionTask;
  /** Shared evidence for every question. Put stable content first so it can be cached. */
  input: DecisionCreateParams["input"];
  questions: DecisionQuestion[];
  /** Partitions OpenAI's prompt cache. Must not contain personal data. */
  cacheKey?: string;
  /** Deterministic answers used when JOBS_AI_PROVIDER=mock (tests), one per question. Never used in production. */
  mock: () => DecisionAnswer[];
}

/** Whether the Decisions endpoint can be called. It is OpenAI-only, so it needs an OpenAI key. */
export function decisionsAvailable(): boolean {
  return isMockAI() || !!getSecret("openai_api_key");
}

type DecisionResult = { answers: DecisionAnswer[]; model: string };

/**
 * Ask typed questions about some input with OpenAI's Decisions endpoint. Answers are probabilities,
 * choices or scores, never text, so this is for screening and classification, not for anything a
 * person reads or that must cite facts. Answers come back in question order; any one can be a refusal.
 * A caller can validate the answers before the ledger records the request as successful.
 */
export function decide(req: DecisionRequest): Promise<DecisionResult>;
export function decide<T>(req: DecisionRequest, read: (reply: DecisionResult) => T): Promise<T>;
export async function decide<T>(req: DecisionRequest, read?: (reply: DecisionResult) => T) {
  const result = (reply: DecisionResult) => read ? read(reply) : reply;
  if (isMockAI()) {
    const answers = req.mock();
    if (answers.length !== req.questions.length) throw new Error("The mock returned the wrong number of answers.");
    const value = result({ answers, model: "mock" });
    record(req.task, "mock", "mock", null, false);
    return value;
  }
  return paidRequest(req.task, DECISIONS_MODEL, false, apiKey => {
    const client = new OpenAI({ apiKey, timeout: 60_000, maxRetries: 1 });
    return client.decisions.create({
      model: DECISIONS_MODEL.id,
      input: req.input,
      questions: req.questions,
      ...(req.cacheKey ? { prompt_cache_key: req.cacheKey } : {}),
    });
  }, res => {
    if (!Array.isArray(res.answers) || res.answers.length !== req.questions.length) {
      throw new Error("The model returned the wrong number of answers.");
    }
    return result({ answers: res.answers, model: res.model || DECISIONS_MODEL.id });
  });
}

function friendlyError(err: unknown, provider: string): Error {
  if (err instanceof OpenAI.APIError || err instanceof Anthropic.APIError) {
    const status = err.status;
    if (status === 401 || status === 403) return new Error(`${provider} rejected the API key (${status}). Check it in Settings.`);
    if (status === 429) return new Error(`${provider} rate limit or quota reached. Try again shortly.`);
    if (status === 404) return new Error(`${provider} doesn't recognise the configured model. Check Settings → AI models.`);
    if (status) return new Error(`${provider} error ${status}. Check the model settings or try again shortly.`);
  }
  return new Error(`${provider} request failed. Try again shortly.`);
}
