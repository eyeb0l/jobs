export type Provider = "openai" | "anthropic" | "mock";
export type Effort = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelInfo {
  id: string;
  provider: Exclude<Provider, "mock">;
  label: string;
  /** USD per million tokens, used for the local spend ledger. Verify against provider pricing pages. */
  inputPerM: number;
  outputPerM: number;
  efforts: Effort[];
}

// Prices checked 2026-11-01: OpenAI model page for gpt-6.1-terra; Anthropic pricing for Claude.
export const MODELS: ModelInfo[] = [
  {
    id: "gpt-6.1-terra",
    provider: "openai",
    label: "GPT-6.1 Terra",
    inputPerM: 1,
    outputPerM: 5,
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
  },
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    label: "Claude Opus 5.5",
    inputPerM: 4,
    outputPerM: 20,
    efforts: ["low", "medium", "high", "xhigh", "max"],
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

export function modelInfo(id: string): ModelInfo {
  const known = [...MODELS, DECISIONS_MODEL].find((m) => m.id === id);
  if (known) return known;
  // Custom model IDs: infer provider from the name and use a conservative price.
  const provider = id.startsWith("claude") ? "anthropic" : "openai";
  return {
    id,
    provider,
    label: id,
    inputPerM: 10,
    outputPerM: 50,
    efforts: provider === "openai" ? ["none", "low", "medium", "high", "xhigh", "max"] : ["low", "medium", "high", "xhigh", "max"],
  };
}

export const TASKS = {
  cv_parse: { label: "Read CV into structured facts", defaultEffort: "low" },
  job_extract: { label: "Extract job details from pasted text or pages", defaultEffort: "low" },
  job_match: { label: "Assess job fit", defaultEffort: "low" },
  cv_tailor: { label: "Tailor CV", defaultEffort: "medium" },
  cover_letter: { label: "Write cover letter", defaultEffort: "medium" },
  preparation: { label: "Prepare screening calls and interviews", defaultEffort: "low" },
  verify: { label: "Fact-check generated documents", defaultEffort: "medium" },
  form_answer: { label: "Answer application form questions", defaultEffort: "medium" },
} as const satisfies Record<string, { label: string; defaultEffort: Effort }>;

export type Task = keyof typeof TASKS;

/** Tasks that run on the Decisions endpoint. Their model is fixed (DECISIONS_MODEL). */
export const DECISION_TASKS = {
  job_screen: { label: "Screen new jobs (Decisions)" },
} as const satisfies Record<string, { label: string }>;

export type DecisionTask = keyof typeof DECISION_TASKS;
export const DEFAULT_MODEL = "gpt-6.1-terra";
