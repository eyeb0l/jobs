export type Effort = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelInfo {
  id: string;
  provider: "openai" | "anthropic";
  label: string;
  /** USD per million tokens, used for the local spend ledger. Verify against provider pricing pages. */
  inputPerM: number;
  outputPerM: number;
  efforts: Effort[];
  /** Set only where the provider offers fast mode on the API this app calls. Other models reject the request. */
  fastMode?: FastMode;
}

export interface FastMode {
  inputPerM: number;
  outputPerM: number;
  /** Beta header the model still needs for fast mode. */
  beta?: string;
}

/** Suppress floating-point drift at a budget boundary. Even the cheapest
 * token we price costs 100 times this precision. */
export const ledgerUsd = (amount: number) => Number(amount.toFixed(9));

// Prices checked 2026-11-01: OpenAI model page for gpt-6.1-terra; Anthropic pricing for Claude.
// Fast mode support and prices checked 2026-12-24: OpenAI pricing page; Anthropic fast mode guide.
export const MODELS: ModelInfo[] = [
  {
    id: "gpt-6.1-terra",
    provider: "openai",
    label: "GPT-6.1 Terra",
    inputPerM: 1,
    outputPerM: 5,
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    fastMode: { inputPerM: 2, outputPerM: 10 },
  },
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    label: "Claude Opus 5.5",
    inputPerM: 4,
    outputPerM: 20,
    efforts: ["low", "medium", "high", "xhigh", "max"],
    fastMode: { inputPerM: 8, outputPerM: 40 },
  },
  {
    id: "claude-sonnet-5-5",
    provider: "anthropic",
    label: "Claude Sonnet 5.5",
    inputPerM: 2,
    outputPerM: 10,
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  {
    id: "claude-haiku-5-5",
    provider: "anthropic",
    label: "Claude Haiku 5.5",
    inputPerM: 0.1,
    outputPerM: 0.5,
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  {
    id: "claude-fable-5-1",
    provider: "anthropic",
    label: "Claude Fable 5.1",
    inputPerM: 10,
    outputPerM: 50,
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
];

/**
 * The OpenAI Decisions endpoint (/v1/decisions) supports only this model. It answers typed questions
 * (probabilities, choices, scores) rather than writing text, so it isn't offered as a route in Settings.
 * Output tokens aren't charged. Cached-input pricing is not modelled, so cache hits are over-costed.
 * Price checked 2026-11-12: OpenAI Decisions guide.
 */
export const DECISIONS_MODEL: ModelInfo = {
  id: "gpt-6-luna",
  provider: "openai",
  label: "GPT-6 Luna (Decisions)",
  inputPerM: 0.1,
  outputPerM: 0,
  efforts: [],
};

/**
 * Custom model IDs known to support fast mode, all at twice their standard price. Matched exactly, so
 * fine-tuned models and unknown IDs are never asked to use it.
 * Checked 2026-12-24: OpenAI pricing page; Anthropic fast mode guide. At that date Claude Opus 5.6 had
 * fast mode only on Google Cloud, and the Claude API this app calls rejects it, so it is left out.
 */
const CUSTOM_FAST_MODELS = new Map<string, Pick<FastMode, "beta">>([
  ["gpt-6.3-astra", {}],
  ["gpt-6.2-astra", {}],
  ["gpt-6-astra", {}],
  ["gpt-6.2-sol", {}],
  ["gpt-6.1-sol", {}],
  ["gpt-6-sol", {}],
  ["gpt-5.6-sol", {}],
  ["claude-fable-5-2", {}],
  ["claude-mythos-5-2", {}],
  ["claude-opus-5", { beta: "fast-mode-2026-02-01" }],
]);

export function modelInfo(id: string): ModelInfo {
  const known = [...MODELS, DECISIONS_MODEL].find((m) => m.id === id);
  if (known) return known;
  // Custom model IDs: infer provider from the name and use a conservative price.
  const provider = id.startsWith("claude") ? "anthropic" : "openai";
  const inputPerM = 10;
  const outputPerM = 50;
  const fast = CUSTOM_FAST_MODELS.get(id);
  return {
    id,
    provider,
    label: id,
    inputPerM,
    outputPerM,
    efforts: provider === "openai" ? ["none", "low", "medium", "high", "xhigh", "max"] : ["low", "medium", "high", "xhigh", "max"],
    ...(fast ? { fastMode: { inputPerM: inputPerM * 2, outputPerM: outputPerM * 2, ...fast } } : {}),
  };
}

export const TASKS = {
  cv_parse: { label: "Read CV into structured facts", defaultEffort: "low" },
  job_extract: { label: "Extract job details from pasted text or pages", defaultEffort: "low" },
  cv_transfer: { label: "Suggest transferable skills", defaultEffort: "low" },
  job_match: { label: "Assess job fit", defaultEffort: "low" },
  cv_tailor: { label: "Tailor CV", defaultEffort: "medium" },
  cover_letter: { label: "Write cover letter", defaultEffort: "medium" },
  preparation: { label: "Prepare screening calls and interviews", defaultEffort: "low" },
  verify: { label: "Fact-check generated documents", defaultEffort: "medium" },
  form_answer: { label: "Answer application form questions", defaultEffort: "medium" },
} as const satisfies Record<string, { label: string; defaultEffort: Effort }>;

export type Task = keyof typeof TASKS;

/** The writing tasks someone waits for. Fast mode is only offered, and only ever requested, for these. */
export const DOCUMENT_GENERATION_TASKS: ReadonlySet<Task> = new Set<Task>(["cv_tailor", "cover_letter"]);

/** Whether a model can run in fast mode and, when given, whether the task may use it. */
export function supportsFastMode(modelId: string, task?: Task): boolean {
  return (!task || DOCUMENT_GENERATION_TASKS.has(task)) && !!modelInfo(modelId).fastMode;
}

/** The price of fast mode for labels, e.g. "2× cost ($8/$40 per MTok)". */
export function fastModeCost(modelId: string): string {
  const { inputPerM, fastMode } = modelInfo(modelId);
  if (!fastMode) return "";
  const estimate = MODELS.some((m) => m.id === modelId) ? "" : "estimated ";
  return `${fastMode.inputPerM / inputPerM}× cost (${estimate}$${fastMode.inputPerM}/$${fastMode.outputPerM} per MTok)`;
}

/** Tasks that run on the Decisions endpoint. Their model is fixed (DECISIONS_MODEL). */
export const DECISION_TASKS = {
  job_screen: { label: "Screen new jobs (Decisions)" },
} as const satisfies Record<string, { label: string }>;

export type DecisionTask = keyof typeof DECISION_TASKS;
export const DEFAULT_MODEL = "gpt-6.1-terra";
