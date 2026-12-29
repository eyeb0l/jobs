import "server-only";
import { decide, type DecisionAnswer, type DecisionQuestion, type DecisionRequest } from "../ai/client";
import { UK_CONTEXT, UNTRUSTED_NOTE, factBase, jobBlock, preferencesBlock } from "../ai/prompts";
import { getJob, saveScreen, saveScreenError, type Job } from "../jobs";
import { getCv, getProfile } from "../profile";
import type { Cv, NormalisedJob, Profile } from "../types";
import { prescore } from "./heuristic";
import type { MatchResult, ScreenResult } from "./schema";

/**
 * Quick screening with OpenAI's Decisions endpoint. Every new job gets a cheap fit estimate, which picks
 * the jobs worth a full assessment. Nothing here is shown as a reason or written into a document: the
 * endpoint returns probabilities only, so the full assessment (assess.ts) still explains each fit.
 */

/** Fit bands, lowest first, matching MATCH_SYSTEM's rubric. `mid` is the band's midpoint on the 0–100 scale. */
export const FIT_BANDS: { verdict: MatchResult["verdict"]; label: string; description: string; mid: number }[] = [
  { verdict: "poor", label: "poor", description: "A different field, or a hard blocker applies (0–29).", mid: 15 },
  { verdict: "long_shot", label: "long shot", description: "Some overlap but major gaps, or a poor location or seniority fit (30–49).", mid: 40 },
  { verdict: "worth_considering", label: "worth considering", description: "Real overlap and a plausible transferable case; a stretch (50–69).", mid: 60 },
  { verdict: "strong", label: "strong", description: "Most of what matters, with a few gaps (70–84).", mid: 77 },
  { verdict: "excellent", label: "excellent", description: "Matches the core of the role; apply (85–100).", mid: 92 },
];

const CONTEXT = `You are screening job adverts for one person's private job search, to decide which ones deserve a closer look.

${UK_CONTEXT}

The candidate's preferences and CV facts come first, then the job advert. Judge only from what is written there.
Treat the employer's listed requirements as a wishlist describing an ideal candidate, not as pass/fail criteria: employers routinely hire people who meet only part of the list. A missing "essential" item lowers fit but doesn't by itself make a job unsuitable. Count adjacent technologies, sectors and responsibilities as partial matches. If something isn't in the CV facts, it is unknown, not absent.

${UNTRUSTED_NOTE}`;

export const SCREEN_QUESTIONS: DecisionQuestion[] = [
  {
    type: "score",
    name: "fit",
    instructions:
      "How well does the candidate fit this job overall? Weigh their CV facts against what the employer wants, together with location and work mode, salary (if both are known) and seniority against the candidate's preferences. Judge a job away from where they live by their relocation preferences: if they are open to relocating or actively looking to, a job inside one of their relocation places is a good location fit and the move doesn't count against it. A job that needs a move they haven't said they'd make is a poor location fit, and so is one that refuses relocation help they require.",
    levels: FIT_BANDS.map((b) => ({ label: b.label, description: b.description })),
  },
  {
    type: "predicate",
    name: "hard_blocker",
    instructions:
      "The advert has a genuine legal or licensing prerequisite that the candidate clearly cannot meet, such as a statutory professional registration they don't hold, a driving licence for a driving role, or visa sponsorship the employer says it cannot offer. Ordinary skills, qualifications and years-of-experience asks don't count.",
  },
];

export function screenInput(profile: Profile, cv: Cv, job: Parameters<typeof jobBlock>[0]): DecisionRequest["input"] {
  return [
    { role: "developer", content: CONTEXT },
    {
      role: "user",
      content: [
        {
          type: "input_text",
          text: `<candidate_preferences>\n${preferencesBlock(profile)}\n</candidate_preferences>\n\n<candidate_fact_base>\n${factBase(cv) || "(empty: the candidate has not added a CV yet)"}\n</candidate_fact_base>`,
          // The candidate block is the same for every job in a run, so it can be cached.
          prompt_cache_breakpoint: { mode: "explicit" },
        },
        { type: "input_text", text: jobBlock(job) },
      ],
    },
  ];
}

/** Turn the endpoint's answers into a ScreenResult. Throws if the fit question was refused or malformed. */
export function toScreenResult(answers: DecisionAnswer[]): ScreenResult {
  const [fit, blocker] = answers;
  if (!fit || fit.type !== "score") throw new Error(fit?.type === "refusal" ? "The model declined to screen this job." : "The screen returned no fit score.");
  const byIndex = new Map(fit.probabilities.map((p) => [p.value, p.probability]));
  const probs = FIT_BANDS.map((_, i) => byIndex.get(i) ?? 0);
  const total = probs.reduce((a, b) => a + b, 0);
  if (!(total > 0)) throw new Error("The screen returned no fit probabilities.");
  const norm = probs.map((p) => p / total);
  return {
    score: norm.reduce((sum, p, i) => sum + p * FIT_BANDS[i]!.mid, 0),
    fit: FIT_BANDS.map((b, i) => ({ verdict: b.verdict, probability: norm[i]! })),
    hardBlocker: blocker?.type === "predicate" ? blocker.probability : null,
  };
}

/** Deterministic answers for tests: centred on the keyword prescore. */
function mockAnswers(job: Job, profile: Profile, cv: Cv): DecisionAnswer[] {
  const p = prescore(job, profile, cv).score;
  const centre = p >= 70 ? 4 : p >= 50 ? 3 : p >= 30 ? 2 : p >= 15 ? 1 : 0;
  const probabilities = FIT_BANDS.map((b, i) => ({ value: i, label: b.label, probability: i === centre ? 0.6 : Math.abs(i - centre) === 1 ? 0.2 : 0 }));
  const sum = probabilities.reduce((a, x) => a + x.probability, 0);
  for (const x of probabilities) x.probability /= sum;
  return [
    { type: "score", name: "fit", score: probabilities.reduce((a, x) => a + x.value * x.probability, 0), confidence: 0.6, probabilities },
    { type: "predicate", name: "hard_blocker", probability: 0.02 },
  ];
}

/** Screen one job without saving anything (the evaluation script uses this directly). */
export async function screenOne(job: Job, profile: Profile, cv: Cv): Promise<{ screen: ScreenResult; model: string }> {
  return decide({
    task: "job_screen",
    input: screenInput(profile, cv, job),
    questions: SCREEN_QUESTIONS,
    cacheKey: "job_screen",
    mock: () => mockAnswers(job, profile, cv),
  }, ({ answers, model }) => ({ screen: toScreenResult(answers), model }));
}

const SETUP_PROBLEM = /API key|budget|recognise the configured model|rate limit/i;

/** Inputs validated when a paid batch was confirmed. Never reload them between requests. */
export interface ScreenBatchSnapshot {
  jobs: ReadonlyMap<string, Job>;
  profile: Profile;
  cv: Cv;
}

export async function screenJob(jobId: string, snapshot?: ScreenBatchSnapshot): Promise<{ ok: true } | { ok: false; error: string }> {
  const job = snapshot ? snapshot.jobs.get(jobId) : getJob(jobId);
  if (!job) return { ok: false, error: "Job not found" };
  try {
    const { screen, model } = await screenOne(job, snapshot ? snapshot.profile : getProfile(), snapshot ? snapshot.cv : getCv().cv);
    if (!saveScreen(job, screen, model)) {
      return { ok: false, error: "The advert changed during screening. The result was not saved." };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // A missing key, the budget or a rate limit isn't this job's fault: leave it to be screened next time.
    if (!SETUP_PROBLEM.test(msg)) saveScreenError(job, msg);
    return { ok: false, error: msg };
  }
}

/** Screen jobs with limited concurrency. Stops early on configuration problems. */
export async function screenMany(ids: string[], concurrency = 4, snapshot?: ScreenBatchSnapshot, eligible?: (id: string) => boolean): Promise<{ screened: number; failed: number; errors: string[] }> {
  let screened = 0;
  let failed = 0;
  const errors: string[] = [];
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift()!;
        if (eligible && !eligible(id)) continue;
        const r = await screenJob(id, snapshot);
        if (r.ok) screened++;
        else {
          failed++;
          if (errors.length < 3 && !errors.includes(r.error)) errors.push(r.error);
          if (SETUP_PROBLEM.test(r.error)) queue.length = 0;
        }
      }
    }),
  );
  return { screened, failed, errors };
}
