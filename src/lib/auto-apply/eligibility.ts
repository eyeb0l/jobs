import "server-only";
import { ADVERT_CHECKS } from "../../../extension/advert.js";
import { aiAvailable, monthSpendUsd } from "../ai/client";
import { sha256 } from "../crypto";
import { all, get } from "../db";
import { isMockAI } from "../env";
import { directListing } from "../job-url";
import { findTrackedListing, getJob, SCREEN_BLOCKER_CUTOFF } from "../jobs";
import { assessLocation, relocationSupportIn } from "../location";
import { clauses } from "../matching/advert-layout";
import { visaNotice } from "../matching/advert-processing";
import { matchBasis } from "../matching/assess";
import { prescore, titleExcluded } from "../matching/heuristic";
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

// This can only stop an application. Keep it separate from visaNotice's
// whole-clause test, which may clear a document warning. A refusal can
// still conflict with the profile when a board merges it with other facts.
function sponsorshipConflict(s: string) {
  if (!s.includes("sponsor") && !s.includes("visa")) return false;
  if (visaNotice(s) === "refused") return true;
  const text = s.replace(/\b(?:(?:uk|work|worker|skilled worker) )?visa sponsorship\b/g, "sponsorship");
  if (/\b(?:we|(?:the|this|our) (?:company|employer|organisation)) (?:are |is |will be )?(?:DONOT|won't|will not|unable to|not (?:able|licen[cs]ed|in a position) to) (?:sponsor (?:work |skilled worker )?(?:visas?|applicants?|candidates?|this (?:role|post|position))|(?:provide|offer) sponsorship)\b/.test(text)) return true;
  if (/\b(?:this|the) (?:role|position|job|post|vacancy) (?:is not|isn't|will not be) (?:eligible|suitable|available) for sponsorship\b/.test(text)) return true;
  if (/\b(?:no sponsorship(?: available)?|sponsorship (?:is not|isn't|will not be) (?:available|offered|provided))(?: for this (?:role|job|post|position))?$/.test(text)) return true;
  return /\b(?:you|applicants|candidates) (?:must|need to|will need to) (?:be (?:eligible|able|entitled) to|have (?:the )?right to) work in the uk without (?:requiring |needing )?sponsorship\b/.test(text);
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
  // The employer's sponsorship policy is independent of the files to
  // upload. Only the profile can say that the applicant needs sponsorship.
  if (profile.rightToWork === "sponsorship" && clauses(job.description).some(p => sponsorshipConflict(p.sentence))) {
    return "Check visa sponsorship. The advert may rule it out.";
  }
  const place = assessLocation(job, profile, search);
  if (!job.locationOk || job.match.locationFit === "poor" || !place.ok ||
      titleExcluded(job.title, profile) || prescore(job, profile, cv).excluded) return "Outside your preferences.";
  if (profile.relocationSupport === "required" && place.relocation !== "none" && relocationSupportIn(job.description) === "refused") return "Refuses the relocation help you need.";
  if (matchBasis(job, profile, cv) !== job.matchBasis) return "Reassess against the current advert and profile.";
  if (get("SELECT 1 FROM documents WHERE job_id = ? AND status = 'final'", job.id)) return "You already approved a document for this job.";
  if (findTrackedListing(listing)) return "Already in Applications.";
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
  const documents = job.documentPolicy;
  const blocked = duplicateId ? "Possible duplicate. Review the earlier vacancy before applying manually." :
    excluded ?? job.documentWarning;
  const reason = blocked ?? (job.matchScore! <= context.rule.above ? `Fit must be above ${context.rule.above}.` : null);
  const basis = sha256(JSON.stringify([ADVERT_CHECKS, job.id, job.updatedAt, job.matchBasis, job.matchedAt, job.matchScore,
    job.coverLetterRequested, documents.packets, context.profile, context.cv]));
  return { ...target, job, documents, basis, blocked, reason, duplicateId };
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
