import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { get, now, run } from "../db";
import { isMockAI } from "../env";
import { getConfig, getSecret } from "../settings";
import { modelInfo, type Effort, type Task } from "./models";

export class AIUnavailableError extends Error {}
export class AIBudgetError extends Error {}

export interface StructuredRequest<T> {
  task: Task;
  schema: z.ZodType<T>;
  schemaName: string;
  system: string;
  input: string;
  maxOutputTokens?: number;
  /** Deterministic output used when JOBS_AI_PROVIDER=mock (tests). Never used in production. */
  mock: () => T;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  provider: string;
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

function record(task: Task, provider: string, model: string, inTok: number, outTok: number, ok: boolean, error?: string) {
  const info = modelInfo(model);
  const cost = (inTok * info.inputPerM + outTok * info.outputPerM) / 1_000_000;
  run(
    "INSERT INTO ai_usage (created_at, task, provider, model, input_tokens, output_tokens, cost_usd, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    now(),
    task,
    provider,
    model,
    inTok,
    outTok,
    cost,
    ok ? 1 : 0,
    error?.slice(0, 500) ?? null,
  );
}

// Models that support Anthropic's server-side refusal fallback ("default" routing).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1"]);

export async function generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
  if (isMockAI()) {
    const data = req.schema.parse(req.mock());
    record(req.task, "mock", "mock", 0, 0, true);
    return { data, model: "mock", provider: "mock" };
  }

  const config = getConfig();
  const route = config.ai.routes[req.task];
  const info = modelInfo(route.model);
  if (config.ai.monthlyBudgetUsd > 0 && monthSpendUsd() >= config.ai.monthlyBudgetUsd) {
    throw new AIBudgetError(
      `Monthly AI budget of $${config.ai.monthlyBudgetUsd.toFixed(2)} reached. Raise it in Settings to continue.`,
    );
  }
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
      });
      record(req.task, "openai", info.id, response.usage?.input_tokens ?? 0, response.usage?.output_tokens ?? 0, !!response.output_parsed);
      if (!response.output_parsed) throw new Error(`The model returned no usable output (status: ${response.status}).`);
      return { data: req.schema.parse(response.output_parsed), model: info.id, provider: "openai" };
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith("The model returned"))) {
        record(req.task, "openai", info.id, 0, 0, false, String(err));
      }
      throw friendlyError(err, "OpenAI");
    }
  }

  const apiKey = getSecret("anthropic_api_key");
  if (!apiKey) throw new AIUnavailableError("Add an Anthropic API key in Settings to use " + info.label + ".");
  const client = new Anthropic({ apiKey, timeout: 300_000, maxRetries: 1 });
  const effort = route.effort === "none" ? "low" : route.effort;
  const useFallback = FALLBACK_MODELS.has(info.id);
  try {
    const response = await client.beta.messages.parse({
      model: info.id,
      max_tokens: maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.input }],
      output_config: { effort, format: betaZodOutputFormat(req.schema as z.ZodType) },
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    record(req.task, "anthropic", info.id, response.usage.input_tokens, response.usage.output_tokens, response.stop_reason !== "refusal");
    if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (response.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens before finishing.");
    if (!response.parsed_output) throw new Error("The model returned no usable output.");
    return { data: req.schema.parse(response.parsed_output), model: response.model, provider: "anthropic" };
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith("The model"))) {
      record(req.task, "anthropic", info.id, 0, 0, false, String(err));
    }
    throw friendlyError(err, "Anthropic");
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
