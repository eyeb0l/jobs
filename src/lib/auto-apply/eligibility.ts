import "server-only";
import { aiAvailable, monthSpendUsd } from "../ai/client";
import { sha256 } from "../crypto";
import { all, get } from "../db";
import { isMockAI } from "../env";
import { directListing } from "../job-url";
import { findDirectListing, getJob, SCREEN_BLOCKER_CUTOFF } from "../jobs";
import { assessLocation, relocationSupportIn } from "../location";
import { matchBasis } from "../matching/assess";
import { COVER_LETTER_MENTION, prescore } from "../matching/heuristic";
import { getCv, getProfile } from "../profile";
import { getConfig } from "../settings";
import { dateInput, ukDate, validDateInput } from "../text";
import { cvIsEmpty } from "../types";
import { possibleDuplicateId, submissionHistory } from "./duplicates";

export function inputs() {
  const { autoApply: rule, ai, search } = getConfig();
  const { cv } = getCv();
  return { rule, ai, search, cv, profile: getProfile() };
}
type Inputs = ReturnType<typeof inputs>;
type Job = NonNullable<ReturnType<typeof getJob>>;

/** The manual writing hint includes bare mentions. Associate an opt-out with
 * the letter itself, not with unrelated optional requirements in the advert. */
export function advertNeedsLetter({ coverLetterRequested, description }: Pick<Job, "description" | "coverLetterRequested">) {
  if (!coverLetterRequested) return false;
  let mentioned = false;
  for (const match of description.matchAll(new RegExp(COVER_LETTER_MENTION, "gi"))) {
    mentioned = true;
    const before = description.slice(Math.max(0, match.index - 80), match.index).replace(/\s+/g, " ").trimEnd();
    const after = description.slice(match.index + match[0].length, match.index + match[0].length + 60).replace(/\s+/g, " ");
    if (/\b(?:no|optional|no need (?:for|to (?:send|write|attach|include|submit))|(?:do not|don['’]t) (?:need|require|send|attach|include|submit))(?: (?:a|your|any))?$/i.test(before)) continue;
    if (/^[\s:(–—-]*(?:(?:is )?optional|(?:(?:is )?not|isn['’]t) (?:required|needed|necessary|essential|mandatory))\b/i.test(after)) continue;
    return true;
  }
  // A full assessment may identify a request worded differently.
  return !mentioned;
}

export function setupIssue({ rule, ai, cv, profile }: Inputs): string | null {
  if (rule.mode === "off") return "Auto-apply is off.";
  if (!get("SELECT 1 FROM api_tokens WHERE id = ? AND autofill = 1", rule.browserId)) return "Choose a connected browser with form filling on.";
  if (rule.mode === "check") return null;
  if (isMockAI() && process.env.JOBS_AUTO_APPLY_FIXTURE !== "1") return "Simulated AI cannot send applications. Use Check forms only.";
  if (cvIsEmpty(cv) || !profile.fullName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return "Add a CV, name and email to your profile.";
  if (!ai.autoVerify || !aiAvailable("verify") || !aiAvailable("cv_tailor")) return "Set up CV tailoring and turn on AI fact-checking.";
  if (ai.monthlyBudgetUsd && monthSpendUsd() >= ai.monthlyBudgetUsd) return "The monthly AI budget has been reached.";
  return null;
}

function exclusion(job: Job, { profile, cv, search }: Inputs, listing: string) {
  if (job.applyUrl && directListing(job.applyUrl)?.listing !== listing) return "Separate or external application link.";
  if (job.triage !== "saved" || job.applicationStatus || job.source === "recruiter" || job.screenReviewOnly) return "Not an untracked saved vacancy.";
  if (!job.company?.trim() || !job.title.trim() || !job.description.trim() || job.descriptionTruncated) return "Incomplete advert.";
  if (job.closingDate && (!validDateInput(job.closingDate.slice(0, 10)) || dateInput(job.closingDate) < ukDate())) return "Closed or invalid closing date.";
  if (!job.match || job.matchError || !job.matchedAt || job.matchScore === null || !job.matchModel ||
      (job.matchModel === "mock") !== isMockAI() || !(job.match.score >= 0 && job.match.score <= 100) ||
      job.matchScore !== Math.round(job.match.score)) return "Needs a full fit assessment.";
  if (job.match.hardBlockers.length || (job.screenBlocker ?? 0) >= SCREEN_BLOCKER_CUTOFF) return "Possible hard blocker.";
  if (!job.locationOk || job.match.locationFit === "poor" || !assessLocation(job, profile, search).ok || prescore(job, profile, cv).excluded) return "Outside your preferences.";
  if (profile.relocationSupport === "required" && assessLocation(job, profile, search).relocation !== "none" && relocationSupportIn(job.description) === "refused") return "Refuses the relocation help you need.";
  if (matchBasis(job, profile, cv) !== job.matchBasis) return "Reassess against the current advert and profile.";
  if (get("SELECT 1 FROM documents WHERE job_id = ? AND status = 'final'", job.id)) return "You already approved a document for this job.";
  if (findDirectListing(listing, "tracked")) return "Already in Applications.";
  // The saved URL can be edited and reassessed even after a lost receipt.
  if (get(`SELECT 1 FROM auto_apply_attempts WHERE job_id = ? AND listing != ?
    AND state IN ('sending','unknown','sent')`, job.id, listing)) {
    return "Possible duplicate. Review the previous submission for this job before applying manually.";
  }
  return null;
}

export function candidateFor(id: string, context: Inputs, history?: ReturnType<typeof submissionHistory>) {
  const job = getJob(id);
  const target = directListing(job?.url ?? null);
  if (!job || !target) return null;
  const excluded = exclusion(job, context, target.listing);
  const duplicateId = excluded ? null : possibleDuplicateId(job, history);
  const blocked = duplicateId ? "Possible duplicate. Review the earlier vacancy before applying manually." : excluded;
  const reason = blocked ?? (job.matchScore! <= context.rule.above ? `Fit must be above ${context.rule.above}.` : null);
  const basis = sha256(JSON.stringify([job.id, job.updatedAt, job.matchBasis, job.matchedAt, job.matchScore,
    job.coverLetterRequested, context.profile, context.cv]));
  return { ...target, job, basis, blocked, reason, duplicateId };
}

/** The same rules power the settings preview, the queue and the final send check. */
export function* candidates(context: Inputs) {
  const rows = all<{ id: string }>(`SELECT j.id FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
    WHERE j.triage = 'saved' AND a.id IS NULL
      AND (j.url LIKE 'https://%nijobs.com/job/%' OR j.url LIKE 'https://%nijobfinder.co.uk/job/%')
    ORDER BY j.match_score DESC, j.created_at DESC, j.id`);
  const history = submissionHistory();
  for (const row of rows) {
    const c = candidateFor(row.id, context, history);
    if (c) yield c;
  }
}
