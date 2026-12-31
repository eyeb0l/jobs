import "server-only";
import { decisionsAvailable, monthSpendUsd } from "../ai/client";
import { DECISIONS_MODEL } from "../ai/models";
import { newId, sha256 } from "../crypto";
import { all, get, now, run, tx } from "../db";
import { isMockAI } from "../env";
import { advertRevision, getJob, hiddenByTitle, NO_PAST_DEADLINE, NOT_HIDDEN, type Job } from "../jobs";
import { getCv, getProfile } from "../profile";
import { getConfig } from "../settings";
import { fetchRunning } from "../sources";
import { deadlinePassed, ukDayStart } from "../text";
import { SCREEN_QUESTIONS, screenInput, screenMany } from "./screen";

export const MAX_BACKLOG_BATCH = 25;
const QUOTE_TTL_MS = 15 * 60_000;

export interface BacklogOptions {
  limit: number;
  q: string;
  includeClosed: boolean;
}

export interface BacklogBatch {
  id: string;
  job_ids: string;
  fingerprint: string;
  keyword_threshold: number;
  estimated_tokens: number;
  estimated_usd: number;
  status: "quoted" | "running" | "done" | "interrupted";
  created_at: string;
  finished_at: string | null;
  summary: string | null;
}

/** No historical gate configuration was stored: use known scores below today's gate as a proxy. */
export function skippedJobs(options: BacklogOptions): Job[] {
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_BACKLOG_BATCH) {
    throw new Error(`Choose between 1 and ${MAX_BACKLOG_BATCH} jobs.`);
  }
  const ids = all<{ id: string }>(
    `SELECT j.id FROM jobs j WHERE j.source != 'manual' AND j.location_ok = 1 AND j.triage = 'new'
      AND j.match_score IS NULL AND j.matched_at IS NULL AND j.match_error IS NULL
      AND j.screen_score IS NULL AND j.screened_at IS NULL
      AND j.prescore IS NOT NULL AND j.prescore < ?
      AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id)
      AND (? = 1 OR ${NO_PAST_DEADLINE}) AND ${NOT_HIDDEN}
      AND (j.title LIKE ? ESCAPE '!' OR j.company LIKE ? ESCAPE '!' OR j.location LIKE ? ESCAPE '!')
      ORDER BY j.created_at DESC, j.id LIMIT ?`,
    getConfig().ai.minPrescoreForAI,
    options.includeClosed ? 1 : 0, ukDayStart(), hiddenByTitle(),
    ...Array<string>(3).fill(`%${options.q.trim().slice(0, 200).replace(/[!%_]/g, "!$&")}%`),
    options.limit,
  );
  return ids.map(({ id }) => getJob(id)!);
}

function requestSnapshot(jobs: Job[]) {
  const profile = getProfile();
  const { cv } = getCv();
  const requests = jobs.map((job) => ({ input: screenInput(profile, cv, job), questions: SCREEN_QUESTIONS }));
  const fingerprint = sha256(JSON.stringify({
    requests,
    // A job can pass its advertised deadline while the estimate is open.
    ids: jobs.map((j) => [j.id, j.prescore, advertRevision(j), deadlinePassed(j.closingDate)]),
    threshold: getConfig().ai.minPrescoreForAI,
    excludeTitles: profile.excludeTitles,
    model: DECISIONS_MODEL,
    mock: isMockAI(),
  }));
  // Include the questions and per-request overhead; use 3 chars/token and a 25% margin.
  // This is an uncached estimate, never a guaranteed price or token cap.
  const tokens = requests.reduce((sum, request) => sum + Math.ceil((JSON.stringify(request).length / 3 + 512) * 1.25), 0);
  return { fingerprint, tokens, usd: isMockAI() ? 0 : tokens * DECISIONS_MODEL.inputPerM / 1e6, profile, cv };
}

/** Local-only estimate: no model call, even if credentials are missing. */
export function quoteBacklog(options: BacklogOptions): BacklogBatch {
  const jobs = skippedJobs(options);
  if (!jobs.length) throw new Error("No unscreened vacancies match these filters.");
  const estimate = requestSnapshot(jobs);
  const id = newId();
  run(
    `INSERT INTO skipped_screen_batches
      (id, job_ids, fingerprint, keyword_threshold, estimated_tokens, estimated_usd, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, JSON.stringify(jobs.map((j) => j.id)), estimate.fingerprint,
    getConfig().ai.minPrescoreForAI, estimate.tokens, estimate.usd, now(),
  );
  return getBacklogBatch(id)!;
}

export function getBacklogBatch(id: string): BacklogBatch | null {
  return get<BacklogBatch>("SELECT * FROM skipped_screen_batches WHERE id = ?", id) ?? null;
}

export function recentBacklogBatches(): BacklogBatch[] {
  return all<BacklogBatch>("SELECT * FROM skipped_screen_batches WHERE status != 'quoted' ORDER BY created_at DESC LIMIT 20");
}

export function backlogBatchJobs(batch: BacklogBatch): Job[] {
  return (JSON.parse(batch.job_ids) as string[]).flatMap((id) => {
    const job = getJob(id);
    return job ? [job] : [];
  });
}

/** Atomically consume a single-use quote before any paid work. No implicit retries or assessments. */
export async function confirmBacklog(id: string, confirmed: boolean) {
  if (!confirmed) throw new Error("Confirm the estimated screening cost before continuing.");
  if (fetchRunning()) throw new Error("A fetch is running. Wait for it to finish before screening this batch.");
  const snapshot = tx(() => {
    const batch = getBacklogBatch(id);
    if (!batch || batch.status !== "quoted") throw new Error("This estimate has already been used or no longer exists. Request a new estimate.");
    if (Date.now() - Date.parse(batch.created_at) > QUOTE_TTL_MS) throw new Error("This estimate has expired. Request a new estimate.");
    if (get("SELECT 1 FROM skipped_screen_batches WHERE status = 'running'")) throw new Error("A backlog batch is already running. Wait for it to finish.");
    const jobs = backlogBatchJobs(batch);
    const eligible = jobs.length === (JSON.parse(batch.job_ids) as string[]).length && jobs.every((j) =>
      j.source !== "manual" && j.locationOk && j.triage === "new" && !j.applicationStatus &&
      j.matchScore === null && !j.matchedAt && !j.matchError && j.screenScore === null && !j.screenedAt &&
      j.prescore !== null && j.prescore < getConfig().ai.minPrescoreForAI,
    );
    const inputs = requestSnapshot(jobs);
    if (!eligible || inputs.fingerprint !== batch.fingerprint) {
      throw new Error("The jobs, profile, CV or screening settings changed. Request a new estimate.");
    }
    if (!decisionsAvailable()) throw new Error("Add an OpenAI API key in Settings before screening.");
    const budget = getConfig().ai.monthlyBudgetUsd;
    if (!isMockAI() && budget > 0 && monthSpendUsd() + batch.estimated_usd > budget) {
      throw new Error("This estimate exceeds the remaining monthly AI budget. Check Settings before continuing.");
    }
    run("UPDATE skipped_screen_batches SET status = 'running' WHERE id = ?", id);
    // Keep this opt-in workflow out of later automatic screens and full assessments.
    for (const job of jobs) run("UPDATE jobs SET screen_review_only = 1 WHERE id = ?", job.id);
    return { jobs: new Map(jobs.map((job) => [job.id, job])), profile: inputs.profile, cv: inputs.cv };
  });
  try {
    // Serial calls keep budget checks meaningful and limit provider load.
    const result = await screenMany([...snapshot.jobs.keys()], 1, snapshot);
    const summary = { ...result, unattempted: snapshot.jobs.size - result.screened - result.failed };
    run("UPDATE skipped_screen_batches SET status = 'done', finished_at = ?, summary = ? WHERE id = ?", now(), JSON.stringify(summary), id);
    return summary;
  } catch (err) {
    run("UPDATE skipped_screen_batches SET status = 'interrupted', finished_at = ? WHERE id = ?", now(), id);
    throw err;
  }
}
