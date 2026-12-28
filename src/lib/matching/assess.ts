import "server-only";
import { SETUP_PROBLEM, aiAvailable, generateStructured } from "../ai/client";
import { MATCH_SYSTEM, factBase, jobBlock, preferencesBlock } from "../ai/prompts";
import { sha256 } from "../crypto";
import { getJob, saveMatch, saveMatchError, type Job } from "../jobs";
import { getCv, getProfile } from "../profile";
import type { Cv, NormalisedJob, Profile } from "../types";
import { advertDocuments } from "./documents";
import { prescore } from "./heuristic";
import { MatchSchema, type MatchResult } from "./schema";

function verdictFor(score: number): MatchResult["verdict"] {
  return score >= 85 ? "excellent" : score >= 70 ? "strong" : score >= 50 ? "worth_considering" : score >= 30 ? "long_shot" : "poor";
}

/** Bind the assessment to the inputs read before the model call. Editing a link
 * or changing CV facts must not redirect a previous high score to a new job. */
export function matchBasis(job: Job, profile: Profile, cv: Cv) {
  return sha256(JSON.stringify([job.url, job.applyUrl, jobBlock(job), job.description, preferencesBlock(profile), factBase(cv)]));
}

export async function assessJob(jobId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const job = getJob(jobId);
  if (!job) return { ok: false, error: "Job not found" };
  if (!aiAvailable("job_match")) return { ok: false, error: "No API key for the job-matching model. Add one in Settings." };
  const profile = getProfile();
  const { cv } = getCv();

  try {
    const { data, model } = await generateStructured({
      task: "job_match",
      schema: MatchSchema,
      schemaName: "job_fit",
      system: MATCH_SYSTEM,
      input: `<candidate_preferences>\n${preferencesBlock(profile)}\n</candidate_preferences>\n\n<candidate_fact_base>\n${factBase(cv) || "(empty — the candidate has not added a CV yet)"}\n</candidate_fact_base>\n\n${jobBlock(job)}`,
      maxOutputTokens: 6000,
      mock: (): MatchResult => {
        const p = prescore(job, profile, cv);
        const score = Math.max(15, Math.min(95, p.score + 20));
        return {
          score,
          verdict: verdictFor(score),
          headline: `Mock assessment: your CV overlaps with ${p.skillHits.length} skills mentioned in this advert.`,
          strengths: p.skillHits.slice(0, 4).map((s) => ({ point: `Experience with ${s}`, evidence: "Listed in your skills" })),
          gaps: [
            { requirement: "Example requirement from the advert", importance: "desirable", status: "transferable", note: "Mock note — related experience could transfer." },
            { requirement: "Example reporting tool", importance: "desirable", status: "attainable", note: "Mock learning plan — practise building a report from sample data over a weekend." },
          ],
          hardBlockers: [],
          requirementsListed: 8,
          requirementsEvidenced: Math.min(8, p.skillHits.length + 2),
          locationFit: "good",
          locationNote: job.location ?? "Location not stated",
          seniorityFit: "match",
          salaryNote: null,
          coverLetterRequested: advertDocuments(job.description).requested,
          applicationNotes: null,
        };
      },
    });
    if (!saveMatch(job, data, model, matchBasis(job, profile, cv))) {
      return { ok: false, error: "The advert changed during assessment. Reassess the updated advert." };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    saveMatchError(job, msg);
    return { ok: false, error: msg };
  }
}

/** Run assessments with limited concurrency. */
export async function assessMany(ids: string[], concurrency = 3, eligible?: (id: string) => boolean): Promise<{ scored: number; failed: number; errors: string[] }> {
  let scored = 0;
  let failed = 0;
  const errors: string[] = [];
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift()!;
        if (eligible && !eligible(id)) continue;
        const r = await assessJob(id);
        if (r.ok) scored++;
        else {
          failed++;
          if (errors.length < 3 && !errors.includes(r.error)) errors.push(r.error);
          // Stop early on configuration problems rather than burning through the queue.
          if (SETUP_PROBLEM.test(r.error)) queue.length = 0;
        }
      }
    }),
  );
  return { scored, failed, errors };
}
