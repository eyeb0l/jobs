import "server-only";
import { z } from "zod";
import { open, seal } from "./crypto";
import { get, now, run } from "./db";
import { DEFAULT_MODEL, TASKS, supportsFastMode, type Task } from "./ai/models";
import { APPLY_SITES } from "./job-url";

const effort = z.enum(["none", "low", "medium", "high", "xhigh", "max"]);
const route = z.object({ model: z.string().min(1), effort, fast: z.boolean().default(false) });
type Routes = Record<Task, z.infer<typeof route>>;

const routeDefaults = Object.fromEntries(
  (Object.keys(TASKS) as Task[]).map((t) => [t, { model: DEFAULT_MODEL, effort: TASKS[t].defaultEffort, fast: false }]),
) as Routes;

export const AutoApplySchema = z.object({
  mode: z.enum(["off", "check", "send"]).default("off"),
  // Existing authorisations only cover NIJobs.
  sites: z.array(z.enum(APPLY_SITES)).min(1).max(2).default(["NIJobs"]),
  above: z.number().int().min(0).max(100).default(80),
  dailyLimit: z.number().int().min(1).max(20).default(3),
  allowCvDeletion: z.boolean().default(false),
  browserId: z.string().default(""),
  revision: z.string().default(""),
});
export type AutoApplyRule = z.infer<typeof AutoApplySchema>;

export const ConfigSchema = z.object({
  autoApply: AutoApplySchema.prefault({}),
  ai: z
    .object({
      routes: z
        .record(z.string(), route)
        .default(routeDefaults)
        // Fast mode is dropped wherever the task or model can't use it, whatever was submitted or saved.
        .transform((r) => Object.fromEntries(
          Object.entries({ ...routeDefaults, ...r }).map(([t, v]) => [t, { ...v, fast: v.fast && supportsFastMode(v.model, t as Task) }]),
        ) as Routes),
      autoScore: z.boolean().default(true),
      maxAutoScorePerRun: z.number().int().min(0).max(200).default(25),
      minPrescoreForAI: z.number().min(0).max(100).default(20),
      /** Quick screen of every new job with the Decisions endpoint, used instead of the keyword score to pick what to assess. */
      screen: z
        .object({
          enabled: z.boolean().default(false),
          minScore: z.number().min(0).max(100).default(50),
          maxPerRun: z.number().int().min(0).max(500).default(200),
        })
        .prefault({}),
      autoVerify: z.boolean().default(true),
      monthlyBudgetUsd: z.number().min(0).default(20),
    })
    .prefault({}),
  search: z
    .object({
      keywords: z.array(z.string()).default([]),
      cvDiscovery: z.boolean().default(false),
      broadDiscovery: z.boolean().default(false),
      cvTermIds: z.array(z.string()).max(6).default([]),
      location: z.string().default("Belfast"),
      /** Adzuna and Reed also search the UK relocation places in the profile. Does nothing until there are some. */
      includeRelocationLocations: z.boolean().default(true),
      radiusMiles: z.number().int().min(0).max(200).default(30),
      includeRemote: z.boolean().default(true),
      includeROI: z.boolean().default(false),
      maxAgeDays: z.number().int().min(1).max(90).default(21),
    })
    .prefault({}),
  sources: z
    .object({
      jobapplyni: z.object({ enabled: z.boolean().default(false) }).prefault({}),
      nics: z.object({ enabled: z.boolean().default(false) }).prefault({}),
      hscni: z.object({ enabled: z.boolean().default(false) }).prefault({}),
      adzuna: z.object({ enabled: z.boolean().default(false), appId: z.string().default("") }).prefault({}),
      reed: z.object({ enabled: z.boolean().default(false) }).prefault({}),
      greenhouse: z.object({ enabled: z.boolean().default(false), boards: z.array(z.string()).default([]) }).prefault({}),
      lever: z.object({ enabled: z.boolean().default(false), boards: z.array(z.string()).default([]) }).prefault({}),
      ashby: z.object({ enabled: z.boolean().default(false), boards: z.array(z.string()).default([]) }).prefault({}),
      remotive: z.object({ enabled: z.boolean().default(true) }).prefault({}),
      himalayas: z.object({ enabled: z.boolean().default(true) }).prefault({}),
    })
    .prefault({}),
  schedule: z
    .object({
      enabled: z.boolean().default(true),
      intervalHours: z.number().int().min(1).max(168).default(6),
    })
    .prefault({}),
});

export type Config = z.infer<typeof ConfigSchema>;

export function getConfig(): Config {
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = 'config'");
  const raw = row ? JSON.parse(row.value) : {};
  const parsed = ConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : ConfigSchema.parse({});
}

export function saveConfig(update: (c: Config) => Config | void) {
  const current = getConfig();
  const next = update(current) ?? current;
  const valid = ConfigSchema.parse(next);
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES ('config', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    JSON.stringify(valid),
    now(),
  );
}

export const SECRET_NAMES = ["openai_api_key", "anthropic_api_key", "adzuna_app_key", "reed_api_key"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

function savedSecret(name: SecretName): string | null {
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", `secret:${name}`);
  return row ? open(row.value, `secret:${name}`) : null;
}

export function getSecret(name: SecretName): string | null {
  // Allow environment variables as a fallback (e.g. OPENAI_API_KEY) — handy for ops.
  return savedSecret(name) ?? (process.env[name.toUpperCase()] || null);
}

export function setSecret(name: SecretName, value: string | null) {
  if (!value) {
    run("DELETE FROM settings WHERE key = ?", `secret:${name}`);
    return;
  }
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    `secret:${name}`,
    seal(value, `secret:${name}`),
    now(),
  );
}

/** Only the saved override can be removed in Settings. Never send a server key to the browser. */
export function secretStatus(name: SecretName) {
  const value = savedSecret(name);
  return { saved: value ? (value.length > 8 ? `…${value.slice(-4)}` : "set") : null, server: !!process.env[name.toUpperCase()] };
}

export function getMeta(key: string): string | null {
  return get<{ value: string }>("SELECT value FROM settings WHERE key = ?", `meta:${key}`)?.value ?? null;
}
export function setMeta(key: string, value: string) {
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    `meta:${key}`,
    value,
    now(),
  );
}
