import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { Decision, DecisionCreateParams } from "openai/resources/decisions";
import type { z } from "zod";
import { get, now, run } from "../db";
import { isMockAI } from "../env";
import { getConfig, getSecret } from "../settings";
import { DECISIONS_MODEL, modelInfo, supportsFastMode, type DecisionTask, type Effort, type Task } from "./models";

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

export function monthSpendUsd(): number {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  return get<{ s: number | null }>("SELECT SUM(cost_usd) AS s FROM ai_usage WHERE created_at >= ?", start.toISOString())?.s ?? 0;
}

function record(task: Task | DecisionTask, provider: string, model: string, inTok: number, outTok: number, ok: boolean, { fast = false, error }: { fast?: boolean; error?: string } = {}) {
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
    ok ? 1 : 0,
    error?.slice(0, 500) ?? null,
    fast ? 1 : 0,
  );
}

function checkBudget() {
  const { monthlyBudgetUsd } = getConfig().ai;
  if (monthlyBudgetUsd > 0 && monthSpendUsd() >= monthlyBudgetUsd) {
    throw new AIBudgetError(`Monthly AI budget of $${monthlyBudgetUsd.toFixed(2)} reached. Raise it in Settings to continue.`);
  }
}

// Models that support Anthropic's server-side refusal fallback ("default" routing).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1"]);

export async function generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
  const route = getConfig().ai.routes[req.task];
  const info = modelInfo(route.model);
  const useFast = (req.fast ?? route.fast) && supportsFastMode(info.id, req.task);

  if (isMockAI()) {
    const data = req.schema.parse(req.mock());
    record(req.task, "mock", "mock", 0, 0, true, { fast: useFast });
    return { data, model: "mock", provider: "mock", fast: useFast };
  }

  checkBudget();
  const maxTokens = req.maxOutputTokens ?? 16000;

  if (info.provider === "openai") {
    const apiKey = getSecret("openai_api_key");
    if (!apiKey) throw new AIUnavailableError("Add an OpenAI API key in Settings to use " + info.label + ".");
    const client = new OpenAI({ apiKey, timeout: 180_000, maxRetries: 1 });
    try {
      const response = await client.responses.parse({
        model: info.id,
        store: false,
        instructions: req.system,
        input: req.input,
        reasoning: { effort: route.effort as Effort },
        max_output_tokens: maxTokens,
        text: { format: zodTextFormat(req.schema as z.ZodType, req.schemaName) },
        // Without a tier, OpenAI uses the project's default, which can itself be fast. So ask for standard explicitly.
        ...(info.fastMode ? { service_tier: useFast ? ("fast" as const) : ("default" as const) } : {}),
      });
      // Charges follow the tier that served the call, which can differ from the one requested.
      const tier = response.service_tier;
      const fast = tier ? tier === "fast" || tier === "priority" : useFast;
      record(req.task, "openai", info.id, response.usage?.input_tokens ?? 0, response.usage?.output_tokens ?? 0, !!response.output_parsed, { fast });
      if (!response.output_parsed) throw new Error(`The model returned no usable output (status: ${response.status}).`);
      return { data: req.schema.parse(response.output_parsed), model: info.id, provider: "openai", fast };
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith("The model returned"))) {
        record(req.task, "openai", info.id, 0, 0, false, { fast: useFast, error: String(err) });
      }
      throw friendlyError(err, "OpenAI");
    }
  }

  const apiKey = getSecret("anthropic_api_key");
  if (!apiKey) throw new AIUnavailableError("Add an Anthropic API key in Settings to use " + info.label + ".");
  const client = new Anthropic({ apiKey, timeout: 300_000, maxRetries: 1 });
  const effort = route.effort === "none" ? "low" : route.effort;
  const useFallback = FALLBACK_MODELS.has(info.id);
  const fastBeta = useFast ? info.fastMode?.beta : undefined;
  const betas = [...(useFallback ? ["server-side-fallback-2026-07-01"] : []), ...(fastBeta ? [fastBeta] : [])];
  try {
    const response = await client.beta.messages.parse({
      model: info.id,
      max_tokens: maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.input }],
      output_config: { effort, format: betaZodOutputFormat(req.schema as z.ZodType) },
      ...(betas.length ? { betas } : {}),
      ...(useFallback ? { fallbacks: "default" as const } : {}),
      ...(useFast ? { speed: "fast" as const } : {}),
    });
    // Charges follow the speed that served the call. A server-side fallback can run at standard speed.
    const { speed } = response.usage;
    const fast = speed ? speed === "fast" : useFast;
    record(req.task, "anthropic", info.id, response.usage.input_tokens, response.usage.output_tokens, response.stop_reason !== "refusal", { fast });
    if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (response.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens before finishing.");
    if (!response.parsed_output) throw new Error("The model returned no usable output.");
    return { data: req.schema.parse(response.parsed_output), model: response.model, provider: "anthropic", fast };
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith("The model"))) {
      record(req.task, "anthropic", info.id, 0, 0, false, { fast: useFast, error: String(err) });
    }
    // Fast mode has its own rate limit and capacity on Claude, so standard speed may still work.
    if (useFast && err instanceof Anthropic.APIError && (err.status === 429 || err.status === 529)) {
      throw new Error("Anthropic’s fast mode limit was reached. Try again shortly, or turn off Fast mode.");
    }
    throw friendlyError(err, "Anthropic");
  }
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

/**
 * Ask typed questions about some input with OpenAI's Decisions endpoint. Answers are probabilities,
 * choices or scores, never text, so this is for screening and classification, not for anything a
 * person reads or that must cite facts. Answers come back in question order; any one can be a refusal.
 */
export async function decide(req: DecisionRequest): Promise<{ answers: DecisionAnswer[]; model: string }> {
  if (isMockAI()) {
    const answers = req.mock();
    if (answers.length !== req.questions.length) throw new Error("The mock returned the wrong number of answers.");
    record(req.task, "mock", "mock", 0, 0, true);
    return { answers, model: "mock" };
  }
  const apiKey = getSecret("openai_api_key");
  if (!apiKey) throw new AIUnavailableError(`Add an OpenAI API key in Settings to use ${DECISIONS_MODEL.label}.`);
  checkBudget();
  const client = new OpenAI({ apiKey, timeout: 60_000, maxRetries: 1 });
  try {
    const res = await client.decisions.create({
      model: DECISIONS_MODEL.id,
      input: req.input,
      questions: req.questions,
      ...(req.cacheKey ? { prompt_cache_key: req.cacheKey } : {}),
    });
    const model = res.model || DECISIONS_MODEL.id;
    const ok = res.answers.length === req.questions.length;
    record(req.task, "openai", model, res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0, ok);
    if (!ok) throw new Error(`The model returned ${res.answers.length} answers for ${req.questions.length} questions.`);
    return { answers: res.answers, model };
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith("The model returned"))) {
      record(req.task, "openai", DECISIONS_MODEL.id, 0, 0, false, { error: String(err) });
    }
    throw friendlyError(err, "OpenAI");
  }
}

function friendlyError(err: unknown, provider: string): Error {
  if (err instanceof OpenAI.APIError || err instanceof Anthropic.APIError) {
    const status = err.status;
    if (status === 401 || status === 403) return new Error(`${provider} rejected the API key (${status}). Check it in Settings.`);
    if (status === 429) return new Error(`${provider} rate limit or quota reached. Try again shortly.`);
    if (status === 404) return new Error(`${provider} doesn't recognise the configured model. Check Settings → AI models.`);
    return new Error(`${provider} error ${status ?? ""}: ${err.message}`.trim());
  }
  return err instanceof Error ? err : new Error(String(err));
}
