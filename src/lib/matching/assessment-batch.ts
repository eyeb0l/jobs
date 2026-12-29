import "server-only";
import { aiAvailable, monthSpendUsd } from "../ai/client";
import { modelInfo } from "../ai/models";
import { MATCH_SYSTEM } from "../ai/prompts";
import { newId, openJSON, sealJSON, sha256 } from "../crypto";
import { tx } from "../db";
import { isMockAI } from "../env";
import { JOBS_PER_PAGE } from "../job-search";
import { advertRevision, jobsById, unscoredCandidates, type Job } from "../jobs";
import { getCv, getProfile } from "../profile";
import { getConfig, getMeta, setMeta } from "../settings";
import { fetchRunning } from "../sources";
import { deadlinePassed } from "../text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "../types";
import { ASSESSMENT_OUTPUT_TOKENS, assessmentInput, assessMany } from "./assess";
import { MatchSchema } from "./schema";

const lifetime = 15 * 60_000;
const purpose = "assessment.review";
const usedKey = "assessment_receipts";
const schemaSize = JSON.stringify(MatchSchema.toJSONSchema()).length;
const state = globalThis as typeof globalThis & { __jobsManualAssessment?: boolean };
type Receipt = { id: string; expires: number };
type Review = Receipt & { jobs: { id: string; basis: string }[] };

export function canBatchAssess(job: Job) {
  return job.locationOk && job.hasVacancy && job.triage !== "dismissed" && job.matchScore === null &&
    job.matchError === null && !deadlinePassed(job.closingDate);
}

export function assessmentLimit(maxAutoScorePerRun: number) {
  return Math.min(JOBS_PER_PAGE, Math.max(5, maxAutoScorePerRun));
}

function inputs() {
  const { routes, monthlyBudgetUsd, maxAutoScorePerRun } = getConfig().ai;
  const route = routes.job_match;
  const model = modelInfo(route.model);
  const mock = isMockAI();
  const limit = assessmentLimit(maxAutoScorePerRun);
  const profile = getProfile();
  const { cv } = getCv();
  function inspect(job: Job) {
    const input = assessmentInput(job, profile, cv);
    // Include the complete prompt, output schema, request overhead and a 25% input margin.
    const tokens = Math.ceil(((MATCH_SYSTEM.length + input.length + schemaSize) / 3 + 512) * 1.25);
    const usd = mock ? 0 : (tokens * model.inputPerM + ASSESSMENT_OUTPUT_TOKENS * model.outputPerM) / 1e6;
    const basis = sha256(JSON.stringify([job.id, advertRevision(job), job.triage, job.applicationStatus,
      MATCH_SYSTEM, input, route, monthlyBudgetUsd, limit, mock, usd]));
    return { basis, usd };
  }
  return { inspect, limit, mock, budget: monthlyBudgetUsd, model: model.label };
}

function selection(ids: string[], max: number) {
  if (!Array.isArray(ids) || !ids.length || ids.length > max || new Set(ids).size !== ids.length ||
    ids.some(id => typeof id !== "string" || !id || id.length > 100)) throw new Error("Check the selected vacancies and try again.");
}

/** Review only. The page supplies visible IDs in ranked order, or the user explicitly requests all lists. */
export function reviewAssessments(scope: string[] | "all") {
  const { inspect, limit, model, mock, budget } = inputs();
  if (scope !== "all") selection(scope, JOBS_PER_PAGE);
  const jobs = scope === "all" ? unscoredCandidates(0, limit) : jobsById(scope.slice(0, limit));
  if (!jobs.length || (scope !== "all" && jobs.length !== Math.min(scope.length, limit)) || !jobs.every(canBatchAssess)) {
    throw new Error("The jobs available for assessment changed. Refresh the list and review them again.");
  }
  const reviewed = jobs.map(job => {
    const { id, title, company, location, closingDate } = job;
    const status = job.applicationStatus ? APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus] : null;
    return { id, title, company, location, closingDate, status, ...inspect(job) };
  });
  const receipt: Review = { id: newId(), expires: Date.now() + lifetime, jobs: reviewed.map(({ id, basis }) => ({ id, basis })) };
  return {
    token: sealJSON(receipt, purpose), model, mock, page: scope !== "all", remaining: budget > 0 ? Math.max(0, budget - monthSpendUsd()) : null,
    items: reviewed.map(({ basis, ...item }) => item),
  };
}

export type AssessmentReview = ReturnType<typeof reviewAssessments>;

function claim(token: string, ids: string[]) {
  let review: Review | null = null;
  try {
    if (typeof token === "string" && token.length <= 65_536) review = openJSON<Review>(token, purpose);
  } catch { /* Invalid or altered review. */ }
  if (!review || review.expires <= Date.now()) throw new Error("This review is invalid or expired. Check the jobs again.");
  const { inspect, budget, limit, mock } = inputs();
  selection(ids, limit);
  const selected = new Set(ids);
  const expected = new Map(review.jobs.filter(j => selected.has(j.id)).map(j => [j.id, j.basis]));
  function unchanged(job: Job) {
    return canBatchAssess(job) && inspect(job).basis === expected.get(job.id);
  }
  const jobs = jobsById([...expected.keys()]);
  if (jobs.length !== ids.length || !jobs.every(unchanged)) {
    throw new Error("A vacancy, your CV, preferences or AI settings changed. Review the jobs again.");
  }
  if (!aiAvailable("job_match")) throw new Error("Add an API key for the matching model in Settings first.");
  const cost = jobs.reduce((sum, job) => sum + inspect(job).usd, 0);
  if (!mock && budget > 0 && monthSpendUsd() + cost > budget) throw new Error("The estimate exceeds your remaining budget. Select fewer jobs.");
  // Only keep random receipt IDs until they expire. No searches, prompts or job details in settings.
  const used = (JSON.parse(getMeta(usedKey) ?? "[]") as Receipt[]).filter(r => r.expires > Date.now());
  if (used.some(r => r.id === review.id)) throw new Error("This review has already been confirmed.");
  setMeta(usedKey, JSON.stringify([...used, { id: review.id, expires: review.expires }]));
  return expected;
}

export async function confirmAssessments(token: string, ids: string[], confirmed: boolean) {
  if (confirmed !== true) throw new Error("Confirm the estimated assessment cost before continuing.");
  if (state.__jobsManualAssessment || fetchRunning()) throw new Error("A fetch or assessment batch is running. Wait for it to finish.");
  const expected = tx(() => claim(token, ids));
  state.__jobsManualAssessment = true;
  try {
    // Recheck each job just before dispatch. Never silently substitute a changed advert or a different model.
    const result = await assessMany([...expected.keys()], 1, id => {
      const [job] = jobsById([id]);
      if (!job || !canBatchAssess(job)) return false;
      const { inspect, mock, budget } = inputs();
      const { basis, usd } = inspect(job);
      return basis === expected.get(id) && (mock || !budget || monthSpendUsd() + usd <= budget);
    });
    return { ...result, skipped: expected.size - result.scored - result.failed };
  } finally {
    state.__jobsManualAssessment = false;
  }
}
