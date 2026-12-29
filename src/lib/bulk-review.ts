import "server-only";
import { monthSpendUsd } from "./ai/client";
import { ledgerUsd, modelInfo } from "./ai/models";
import { jobBlock } from "./ai/prompts";
import { attemptLabel, possibleSubmission } from "./auto-apply/queue";
import { MAX_BULK_JOBS, type BulkChoice, type BulkItem } from "./bulk-pack";
import { newId, openJSON, sealJSON, sha256 } from "./crypto";
import { unresolvedFlags } from "./cv/doc-types";
import { estimateCvUsd, latestClarifications } from "./cv/generate";
import { all, get } from "./db";
import { listDocuments, type DocumentRecord } from "./documents";
import { isMockAI } from "./env";
import { listingSite } from "./job-url";
import { jobsById, type Job } from "./jobs";
import type { AdvertDocuments } from "./matching/documents";
import { getCv, getProfile } from "./profile";
import { getConfig } from "./settings";
import { suggestedDocument } from "./submissions";
import { deadlinePassed } from "./text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "./types";

export function submissionWarning(id: string, url: string | null, applyUrl: string | null): BulkItem["autoApply"] {
  const attempt = possibleSubmission(id, url, applyUrl);
  if (!attempt) return null;
  return {
    site: listingSite(attempt.listing), label: attemptLabel(attempt),
    message: attempt.state === "sending" ? "Jobs is sending an application now. Wait for the result before applying yourself."
      : attempt.reason ?? "Jobs has already sent an application for this vacancy.",
  };
}

// A missing part of the advert can contain the employer's writing rules.
export function writingHold(policy?: AdvertDocuments) {
  if (policy?.packets !== "review") return null;
  if (policy.reason === "incomplete") return "Check and confirm the full advert on the job before drafting or using a CV.";
  if (policy.reason === "authorship") return "Check the employer’s rules on AI or outside help on the job before drafting or using a CV.";
  return null;
}

function blocked(job?: Job) {
  if (!job) return "This job is no longer in your list.";
  if (!job.hasVacancy) return "There’s no advert to tailor a CV to. Add one to the job first.";
  if (job.triage === "dismissed") return "Restore this dismissed job before tailoring a CV.";
  if (deadlinePassed(job.closingDate)) return "The recorded closing date has passed. Check the original advert.";
  return writingHold(job.documentPolicy);
}

function context() {
  const { routes, autoVerify, monthlyBudgetUsd } = getConfig().ai;
  const writer = routes.cv_tailor;
  const checker = autoVerify ? routes.verify : null;
  const model = modelInfo(writer.model);
  const fast = writer.fast && model.fastMode;
  const verify = checker && modelInfo(checker.model);
  const profile = getProfile();
  const { cv } = getCv();
  const mock = isMockAI();
  return {
    basis: sha256(JSON.stringify([profile, cv, writer, checker, monthlyBudgetUsd, mock, fast || model, verify])),
    writer: model.label + (fast ? " (fast)" : ""),
    checker: verify?.label ?? null,
    mock, monthlyBudgetUsd,
    estimate: (job: Job, cvs: DocumentRecord[]) => mock ? 0 :
      estimateCvUsd(job, profile, cv, latestClarifications(job.id, cvs), fast || model, verify),
  };
}

/** Keep the job, all CV revisions (including earlier answers) and writing inputs together.
 * A replacement CV or an edit within the same millisecond still changes the fingerprint. */
export function inspectBulkJob(id: string, shared = context().basis, estimate?: ReturnType<typeof context>["estimate"]) {
  const [job] = jobsById([id]);
  const cvs = listDocuments(id).filter(d => d.kind === "cv");
  const existing = suggestedDocument(cvs);
  const hold = blocked(job);
  const autoApply = job && job.applicationStatus !== "applied" ? submissionWarning(id, job.url, job.applyUrl) : null;
  const basis = sha256(JSON.stringify([shared, id, job && jobBlock(job), job?.description, job?.url, job?.applyUrl,
    job?.triage, job?.closingDate, job?.applicationStatus, job?.documentPolicy, autoApply, cvs]));
  const item = {
    id, title: job?.title ?? "Removed job", company: job?.company, location: job?.location,
    closingDate: job?.closingDate, blocked: hold, autoApply,
    usd: job && !hold && estimate ? estimate(job, cvs) : 0,
    status: job?.applicationStatus ? APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus] : null,
    cv: existing && {
      id: existing.id, final: existing.status === "final", updatedAt: existing.updatedAt,
      errors: unresolvedFlags(existing.content), checkFailed: !!existing.content.verification.aiError,
    },
  };
  return { basis, item };
}

type Retry = { batch: string; revision: string | null };
type Ticket = { id: string; issued: number; jobs: { id: string; basis: string }[]; retry?: Retry };
const purpose = "bulk-apply.review";
const lifetime = 15 * 60_000;

/** No writes or model calls. Only the job and CV labels are needed in the browser. */
export function reviewBulkBatch(ids: string[], batch?: string) {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && id.length > 0 && id.length <= 100)) throw new Error("Invalid selection.");
  if (!ids.length) throw new Error("Select at least one job.");
  if (ids.length > MAX_BULK_JOBS) throw new Error(`Select up to ${MAX_BULK_JOBS} jobs at a time.`);
  const { basis, estimate, monthlyBudgetUsd, ...models } = context();
  const selected = [...new Set(ids)].map(id => inspectBulkJob(id, basis, estimate));
  const remaining = monthlyBudgetUsd > 0 ? Math.max(0, ledgerUsd(monthlyBudgetUsd - monthSpendUsd())) : null;
  const jobs = selected.map(({ item, basis }) => ({ id: item.id, basis }));
  const ticket: Ticket = { id: newId(), issued: Date.now(), jobs };
  if (batch !== undefined) {
    const pack = typeof batch === "string" && get<{ retry_revision: string | null }>("SELECT retry_revision FROM bulk_apply_batches WHERE id = ?", batch);
    const available = pack && all<{ job_id: string }>(
      "SELECT job_id FROM bulk_apply_items WHERE batch_id = ? AND document_id IS NULL AND status IN ('failed', 'interrupted', 'ready')", batch,
    );
    if (!available || jobs.some(job => !available.some(row => row.job_id === job.id))) {
      throw new Error("This pack changed. Refresh it and review the unfinished CVs again.");
    }
    ticket.retry = { batch, revision: pack.retry_revision };
  }
  return { ...models, remaining, items: selected.map(({ item }) => item), token: sealJSON(ticket, purpose) };
}

export type BulkReview = ReturnType<typeof reviewBulkBatch>;

/** Run inside the batch insert transaction. The browser can remove entries and
 * choose a draft, but cannot add, substitute or silently regenerate a CV. */
export function checkBulkReview(token: string, choices: BulkChoice[]) {
  let ticket: Ticket | null;
  try {
    ticket = typeof token === "string" && token.length <= 8192 ? openJSON<Ticket>(token, purpose) : null;
  } catch {
    ticket = null;
  }
  if (!ticket || Date.now() - ticket.issued >= lifetime) throw new Error("This review is invalid or has expired. Review the jobs again.");
  if (!Array.isArray(choices) || choices.length !== ticket.jobs.length) throw new Error("Invalid selection.");
  const shared = context().basis;
  const jobs = ticket.jobs.flatMap(({ id, basis }, i) => {
    const choice = choices[i];
    if (choice === "remove") return [];
    if (choice !== "new" && choice !== "reuse") throw new Error("Invalid CV choice.");
    const current = inspectBulkJob(id, shared);
    if (current.item.blocked) throw new Error(current.item.blocked);
    if (current.basis !== basis || (choice === "reuse" && !current.item.cv)) {
      throw new Error("A job, CV, profile or AI setting changed. Review the jobs again before starting.");
    }
    return [{ id, basis, documentId: choice === "reuse" ? current.item.cv!.id : null }];
  });
  if (!jobs.length) throw new Error("Select at least one job.");
  return { id: ticket.id, jobs, retry: ticket.retry };
}
