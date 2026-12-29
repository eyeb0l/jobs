import "server-only";
import { aiAvailable } from "../ai/client";
import { setStatusInTransaction } from "../applications";
import { newId, openJSON, sealJSON, sha256 } from "../crypto";
import { eligibilityAnswers } from "../autofill";
import { getProfile } from "../profile";
import { all, get, now, run, tx } from "../db";
import { getDocument, type DocumentRecord } from "../documents";
import { directListing, listingSite, type ApplySite } from "../job-url";
import { AutoApplySchema, getConfig, saveConfig, type AutoApplyRule } from "../settings";
import { storeSubmission, submittedCopy, type SubmittedDocument } from "../submissions";
import { advertWords, ukDayStart } from "../text";
import { chooseDocuments, type LetterField } from "../matching/documents";
import { candidateFor, candidates, inputs, setupIssue } from "./eligibility";

export const states = {
  checking: "Checking form", checked: "Direct form found", deferred: "Form not opened", writing: "Writing documents", ready: "Documents ready",
  editing: "Checking attachments", staging: "Attaching files", sending: "Awaiting confirmation", unknown: "Check submission", sent: "Applied", review: "Needs review",
  archived: "Requeued",
};
type State = keyof typeof states;

export interface Attempt {
  id: string;
  job_id: string | null;
  listing: string;
  browser_id: string;
  rule: string;
  basis: string;
  state: State;
  reason: string | null;
  letter: number;
  cv_id: string | null;
  letter_id: string | null;
  documents_hash: string | null;
  pending: string | null;
  writing_at: string | null;
  sending_at: string | null;
  updated_at: string;
}

const beforeSend = "('checking','writing','ready','editing','staging')";
const uncertain = (listing: string) => listingSite(listing) === "NIJobFinder"
  ? "NIJobFinder may have received this application. Check your confirmation email before taking any action. Jobs won’t retry."
  : "NIJobs may have received this application. Check My Applications before taking any action. Jobs won’t retry.";
const changed = "The job, profile or auto-apply settings changed. Check the details before trying again.";
const timeouts: Partial<Record<State, number>> = { checking: 5, editing: 5, staging: 5, writing: 45, ready: 45 };

export function changeRule(update: AutoApplyRule) {
  tx(() => {
    const rule = AutoApplySchema.parse(update);
    if (rule.mode !== "off") {
      if (rule.revision !== getConfig().autoApply.revision) throw new Error("Auto-apply changed in another tab. Refresh before saving.");
      const issue = setupIssue({ ...inputs(), rule });
      if (issue) throw new Error(issue);
    }
    saveConfig(c => { c.autoApply = { ...rule, revision: newId() }; });
    run(`UPDATE auto_apply_attempts SET state = 'review', reason = ?, updated_at = ? WHERE state IN ${beforeSend}`, changed, now());
  });
}

export function stopForBrowser(browserId: string) {
  const rule = getConfig().autoApply;
  if (rule.browserId === browserId) changeRule({ ...rule, mode: "off", browserId: "" });
}

export function usedToday() {
  const start = ukDayStart();
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM auto_apply_attempts WHERE writing_at >= ? OR sending_at >= ?", start, start)!.n;
}

/** Show interruptions even if Chrome has stopped polling. Never assume a lost
 * submit acknowledgement means failure. Reads do not mutate the database. */
function withExpiry<T extends Pick<Attempt, "state" | "updated_at" | "listing" | "reason">>(a: T): T {
  const minutes = (Date.now() - Date.parse(a.updated_at)) / 60_000;
  if ((a.state === "sending" && minutes >= 2) || (a.state === "unknown" && !a.reason)) {
    return { ...a, state: "unknown", reason: uncertain(a.listing) };
  }
  const timeout = timeouts[a.state];
  if (timeout && minutes >= timeout) return { ...a, state: "review", reason: "Interrupted before submission. Check the listing and try again." };
  return a;
}

export function expireAttempts() {
  const active = all<Pick<Attempt, "state" | "id" | "updated_at" | "reason" | "listing">>(
    `SELECT id, state, updated_at, reason, listing FROM auto_apply_attempts WHERE state IN ${beforeSend} OR state = 'sending'`);
  for (const a of active) {
    const expired = withExpiry(a);
    if (expired !== a) run("UPDATE auto_apply_attempts SET state = ?, reason = ? WHERE id = ? AND state = ? AND updated_at = ?",
      expired.state, expired.reason, a.id, a.state, a.updated_at);
  }
}

export function currentAttempt(listing: string) {
  const latest = get<Attempt>(`SELECT * FROM auto_apply_attempts WHERE listing = ? AND state != 'archived'
    ORDER BY (state NOT IN ('checked','deferred')) DESC, updated_at DESC, rowid DESC LIMIT 1`, listing);
  return latest && withExpiry(latest);
}

export function attemptLabel({ state, listing }: Pick<Attempt, "state" | "listing">) {
  return state === "unknown" ? "Check " + listingSite(listing) : states[state];
}

/** Receipts survive a deleted job. A reimport may list the same board vacancy
 * as either its advert or its application link. Prioritise unresolved sends. */
export function possibleSubmission(jobId: string, url: string | null, applyUrl: string | null) {
  const attempt = get<Attempt>(`SELECT * FROM auto_apply_attempts WHERE (job_id = ? OR listing IN (?, ?)) AND state IN ('sending','unknown','sent')
    ORDER BY state = 'sent', updated_at DESC, rowid DESC LIMIT 1`,
    jobId, directListing(url)?.listing ?? null, applyUrl === url ? null : directListing(applyUrl)?.listing ?? null);
  return attempt && withExpiry(attempt);
}

export function recentAttempts() {
  return all<Pick<Attempt, "id" | "job_id" | "listing" | "state" | "letter" | "reason" | "updated_at"> & { title: string; company: string | null }>(
    `SELECT a.id, a.job_id, a.listing, a.state, a.letter, a.reason, a.updated_at, j.title, j.company
    FROM auto_apply_attempts a JOIN jobs j ON j.id = a.job_id WHERE a.state != 'archived'
    ORDER BY (a.state IN ('unknown','sending')) DESC, a.updated_at DESC, a.rowid DESC LIMIT 30`).map(withExpiry);
}

export function retryCheck(id: string, revision: string) {
  return tx(() => {
    const rule = getConfig().autoApply;
    if (rule.revision !== revision || rule.mode === "off") return false;
    expireAttempts();
    const a = get<{ listing: string }>("SELECT listing FROM auto_apply_attempts WHERE id = ?", id);
    if (!a || !rule.sites.includes(listingSite(a.listing))) return false;
    return run("UPDATE auto_apply_attempts SET state = 'archived' WHERE id = ? AND state = 'review'", id).changes === 1;
  });
}

export function forReview(id: string, reason: string) {
  run(`UPDATE auto_apply_attempts SET state = 'review', reason = ?, updated_at = ? WHERE id = ? AND state IN ${beforeSend}`, reason, now(), id);
}

// Check-only attempts keep the vacancy basis, so a dry run can skip a checked
// listing. A live draft must also match the packet agreed at form inspection.
const preparedBasis = (basis: string, letter: boolean) => sha256(JSON.stringify([basis, letter]));

/** Revalidate after each asynchronous operation and immediately before sharing
 * documents or granting the single submit click. Caller holds BEGIN IMMEDIATE. */
export function activeAttempt(browser: string, id: string, expected: State) {
  const a = get<Attempt>("SELECT * FROM auto_apply_attempts WHERE id = ? AND browser_id = ? AND state = ?", id, browser, expected);
  if (!a?.job_id) return null;
  if (withExpiry(a) !== a) {
    expireAttempts();
    return null;
  }
  const context = inputs();
  const { rule } = context;
  const c = candidateFor(a.job_id, context);
  const issue = setupIssue(context);
  if (a.rule !== rule.revision || browser !== rule.browserId || !c || !rule.sites.includes(c.site) ||
      c.listing !== a.listing || c.reason || issue) {
    forReview(id, issue ?? c?.reason ?? changed);
    return null;
  }
  const basis = expected === "checking" ? c.basis : preparedBasis(c.basis, !!a.letter);
  if (basis !== a.basis) {
    forReview(id, changed);
    return null;
  }
  return { a, candidate: c, rule };
}

function task(a: Pick<Attempt, "id" | "state" | "letter">, c: NonNullable<ReturnType<typeof candidateFor>>, rule: AutoApplyRule) {
  return { id: a.id, ready: a.state === "ready", mode: rule.mode, site: c.site, listing: c.listing, url: c.url,
    letterRequested: !!a.letter,
    title: c.job.title, company: c.job.company, descriptionHash: sha256(advertWords(c.job.description)) };
}

/** A successful dry check is not an application. Live mode will always inspect
 * again, while dry mode can skip an unchanged listing. Count each listing once. */
export function* queuePreview(context: ReturnType<typeof inputs>) {
  const seen = new Set<string>();
  for (const c of candidates(context)) {
    const previous = currentAttempt(c.listing);
    const canSend = !c.blocked && !seen.has(c.listing) && (!previous || previous.state === "checked" || previous.state === "deferred");
    if (canSend) seen.add(c.listing);
    const waiting = canSend && context.rule.sites.includes(c.site) && !c.reason && (context.rule.mode === "send" || previous?.basis !== c.basis);
    yield { ...c, previous, canSend, waiting };
  }
}

/** Only one application may be in flight. A worker restart can collect a finished
 * draft but cannot reclaim a form already being filled or submitted. */
export function nextTask(browser: string, sites?: ApplySite[], requestedSite?: ApplySite) {
  return tx(() => {
    expireAttempts();
    const context = inputs();
    const { rule } = context;
    if (rule.browserId !== browser || rule.mode === "off") return null;
    const issue = setupIssue(context);
    if (issue) return { message: issue };
    // A legacy worker can only claim NIJobs. It cannot tell us whether
    // another site lost permission. Starting one site is also only a filter.
    const active: ApplySite[] = sites ?? ["NIJobs"];
    const requested = (site: ApplySite) => active.includes(site) && (!requestedSite || requestedSite === site);
    const busy = get<Attempt>(`SELECT * FROM auto_apply_attempts WHERE state IN ${beforeSend} OR state = 'sending' LIMIT 1`);
    if (busy) {
      const inProgress = { message: "An application is in progress." };
      if (busy.state !== "ready") return inProgress;
      const valid = activeAttempt(browser, busy.id, "ready");
      if (!valid) return inProgress;
      const site = valid.candidate.site;
      if (requested(site)) return { task: task(busy, valid.candidate, rule) };
      if (!sites || sites.includes(site)) return inProgress;
      forReview(busy.id, "This browser no longer has access to " + site + ". Restore access before retrying.");
    }
    if (rule.mode === "send" && usedToday() >= rule.dailyLimit) return { message: "Daily limit reached." };
    for (const c of queuePreview(context)) {
      if (!c.waiting || !requested(c.site)) continue;
      if (c.previous) run("UPDATE auto_apply_attempts SET state = 'archived' WHERE listing = ? AND state IN ('checked','deferred')", c.listing);
      const id = newId();
      const ts = now();
      const letter = c.documents.packets === "both" ? 1 : 0;
      run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, letter, started_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'checking', ?, ?, ?)`, id, c.job.id, c.listing, browser, rule.revision, c.basis, letter, ts, ts);
      return { task: task({ id, state: "checking", letter }, c, rule) };
    }
    return { message: "No eligible saved jobs waiting." };
  });
}

/** Opening the signed-in form can save an incomplete application on NIJobs.
 * Check mode must stay on the advert. A later send always starts a new check. */
export function continueApplication(browser: string, id: string, ready: boolean) {
  return tx(() => {
    const valid = activeAttempt(browser, id, ready ? "ready" : "checking");
    if (!valid || valid.candidate.site !== "NIJobs") return { allowed: false };
    if (valid.rule.mode === "check" && !ready) {
      run("UPDATE auto_apply_attempts SET state = 'deferred', reason = ?, updated_at = ? WHERE id = ?",
        "NIJobs may save a draft when this form opens, so only automatic mode can check the form.", now(), id);
      return { allowed: false, deferred: true };
    }
    if (ready && !documentsFor(valid.a)) {
      forReview(id, "The prepared documents changed.");
      return { allowed: false };
    }
    return { allowed: valid.rule.mode === "send", allowCvDeletion: valid.rule.allowCvDeletion };
  });
}

/** Only send the requested boolean choices to the authorised browser. The
 * wording, existing answers and private address of the page stay in Chrome. */
export function applicationAnswers(browser: string, id: string, ready: boolean, keys: (keyof ReturnType<typeof eligibilityAnswers>)[]) {
  return tx(() => {
    const valid = activeAttempt(browser, id, ready ? "ready" : "checking");
    if (valid?.rule.mode !== "send" || valid.candidate.site !== "NIJobs" || !keys.length || keys.length > 2 || new Set(keys).size !== keys.length) return null;
    const values = eligibilityAnswers(getProfile());
    // "Will need visa sponsorship" answers a sponsorship question, but
    // doesn't establish that the applicant is currently ineligible to work.
    if (keys.includes("ukWork") && values.sponsorship) return null;
    if (keys.some(k => typeof values[k] !== "boolean")) return null;
    return Object.fromEntries(keys.map(k => [k, values[k]]));
  });
}

export function formChecked(browser: string, id: string, field: LetterField, replaceCv = false) {
  return tx(() => {
    const valid = activeAttempt(browser, id, "checking");
    if (!valid) return null;
    const { rule } = valid;
    if (valid.candidate.site === "NIJobFinder" && (field !== "required" || replaceCv)) {
      forReview(id, "NIJobFinder needs a guest form with an empty CV upload and a required cover message.");
      return "review";
    }
    const packet = chooseDocuments(valid.candidate.documents, field);
    if (packet === "review") {
      forReview(id, "The form and the advert disagree about the cover letter.");
      return "review";
    }
    const letter = packet === "both";
    const writing = rule.mode === "send";
    if (writing && valid.candidate.site === "NIJobFinder" && !/\S\s+\S/.test(getProfile().fullName)) {
      forReview(id, "NIJobFinder requires both a first and last name. Check your profile before trying again.");
      return "review";
    }
    if (writing && letter && !aiAvailable("cover_letter")) {
      forReview(id, "Set up the cover-letter model in Settings.");
      return "review";
    }
    const state = writing ? "writing" : "checked";
    const reason = !writing && replaceCv ? "A CV is preselected. Automatic mode will need to replace it on this form." : null;
    run("UPDATE auto_apply_attempts SET state = ?, letter = ?, basis = ?, reason = ?, writing_at = ?, updated_at = ? WHERE id = ?",
      state, letter ? 1 : 0, writing ? preparedBasis(valid.candidate.basis, letter) : valid.candidate.basis,
      reason, writing ? now() : null, now(), id);
    return state;
  });
}

export function documentsFor(a: Attempt) {
  if (!a.letter && a.letter_id) return null;
  const cv = a.cv_id && getDocument(a.cv_id);
  const letter = a.letter_id && getDocument(a.letter_id);
  if (!cv || cv.jobId !== a.job_id || cv.kind !== "cv" || (a.letter && (!letter || letter.jobId !== a.job_id || letter.kind !== "cover_letter"))) return null;
  const docs = letter ? [cv, letter] : [cv];
  return documentHash(docs) === a.documents_hash ? docs : null;
}
export const documentHash = (docs: DocumentRecord[]) => sha256(JSON.stringify(docs));

/** Allow one worker to edit the application only after the drafts have passed
 * verification. Removing a default attachment can reveal the upload control. */
export function beginEditing(browser: string, id: string, field: LetterField) {
  return tx(() => {
    const valid = activeAttempt(browser, id, "ready");
    if (!valid || valid.rule.mode !== "send") return null;
    if (chooseDocuments(valid.candidate.documents, field) !== (valid.a.letter ? "both" : "cv") ||
        (valid.candidate.site === "NIJobFinder" && field !== "required")) {
      forReview(id, "The cover letter requirements changed after the documents were prepared.");
      return null;
    }
    const cv = documentsFor(valid.a)?.[0];
    if (!cv) {
      forReview(id, "The prepared documents changed.");
      return null;
    }
    const { name, email, phone } = cv.content.header;
    run("UPDATE auto_apply_attempts SET state = 'editing', updated_at = ? WHERE id = ?", now(), id);
    return { name, email, phone };
  });
}

/** Check Stop and edits after waiting for a menu or an asynchronous upload. */
export function canAttach(browser: string, id: string, step: "replace" | "letter" | "stage" | "delete") {
  return tx(() => {
    const current = activeAttempt(browser, id, step === "replace" ? "editing" : "staging");
    return !!current && current.candidate.site === "NIJobs" && current.rule.mode === "send" && (step !== "letter" || !!current.a.letter) &&
      (step !== "delete" || current.rule.allowCvDeletion) && !!documentsFor(current.a);
  });
}

/** After this transaction, even a lost response is an uncertain submission.
 * Freeze the copies now: the editor can save or delete a draft during the click. */
export function grantSubmit(browser: string, id: string) {
  return tx(() => {
    const valid = activeAttempt(browser, id, "staging");
    if (!valid || valid.rule.mode !== "send") return false;
    const docs = documentsFor(valid.a);
    const startedToday = valid.a.writing_at && valid.a.writing_at >= ukDayStart();
    if (!docs || usedToday() + (startedToday ? 0 : 1) > valid.rule.dailyLimit) {
      forReview(id, "The documents changed or the daily limit was reached.");
      return false;
    }
    run("UPDATE auto_apply_attempts SET state = 'sending', pending = ?, updated_at = ?, sending_at = ? WHERE id = ?",
      sealJSON(docs.map(submittedCopy), `auto-apply:${id}`), now(), now(), id);
    return true;
  });
}

/** Record a positive receipt, never infer one from handing out files or a click. */
export function confirmSubmission(id: string, browser?: string) {
  return tx(() => {
    expireAttempts();
    const a = get<Attempt>("SELECT * FROM auto_apply_attempts WHERE id = ?", id);
    if (!a || (browser !== undefined && a.browser_id !== browser)) return false;
    if (a.state === "sent") return true;
    if (!a.job_id || !a.pending || !a.sending_at || (a.state !== "unknown" && !(browser && a.state === "sending"))) return false;
    const docs = openJSON<SubmittedDocument[]>(a.pending, `auto-apply:${id}`)!;
    const existing = get("SELECT 1 FROM applications WHERE job_id = ?", a.job_id);
    if (!existing) {
      setStatusInTransaction(a.job_id, "applied", { method: listingSite(a.listing) + " auto-apply", appliedAt: a.sending_at, submissions: {} });
      for (const copy of docs) storeSubmission(a.job_id, copy);
      if (!a.letter) storeSubmission(a.job_id, { kind: "cover_letter", source: "none" });
    }
    run("UPDATE auto_apply_attempts SET state = 'sent', pending = NULL, reason = ?, updated_at = ? WHERE id = ?",
      existing ? "Submission confirmed. Your separate tracker edits were kept. Check the submitted copies." : null, now(), id);
    return true;
  });
}

export const stopReasons = {
  external: "The application goes outside NIJobs.",
  mismatch: "The advert or application does not match the saved vacancy.",
  closed: "The vacancy is closed or NIJobs says you have already applied.",
  login: "Sign in to NIJobs in this browser and complete any site checks.",
  resume: "NIJobs offers to continue an application, but Jobs couldn’t verify the button. Review it on NIJobs.",
  form: "No supported direct application form was found.",
  open: "Apply may immediately send the saved CV. Jobs couldn’t find a separate form or a verified upload control.",
  destination: "The form has no clear, single NIJobs submission step.",
  saved: "Couldn’t safely replace the preselected attachment on this application. Check the CV and letter on NIJobs.",
  advert: "Couldn’t match the full visible advert to the saved text. Check the original before applying.",
  question: "The form has extra questions, choices or declarations for you.",
  answers: "Check the Yes/No answers on NIJobs and your profile. Jobs couldn’t verify a match.",
  deletion: "Replacing the attached CV requires Delete on NIJobs. Allow replacement in Auto-apply settings or finish it yourself.",
  replacement: "The attached CV may have been removed. Check the file and draft on NIJobs before retrying.",
  size: "NIJobs requires files between 8 KB and 6 MB. Check the generated documents.",
  contact: "Check the contact details in your profile and NIJobs account.",
  attachment: "The file or cover letter could not be attached and verified.",
  interrupted: "The browser stopped before submission. Check the job before trying again.",
};

const finderReasons: Partial<typeof stopReasons> = {
  external: "The application goes outside NIJobFinder.",
  closed: "The vacancy is closed or NIJobFinder says you have already applied.",
  login: "Complete any site checks yourself. Jobs supports the NIJobFinder guest form only.",
  destination: "The form has no single Send application button for this NIJobFinder listing.",
  saved: "The NIJobFinder form already contains an attachment, a message or a selected preference.",
  size: "NIJobFinder accepts CVs up to 1 MB.",
  contact: "Check your first name, last name and email against the NIJobFinder form.",
};

export function stopAttempt(browser: string, id: string, reason: keyof typeof stopReasons) {
  return tx(() => {
    const a = get<Attempt>("SELECT * FROM auto_apply_attempts WHERE id = ? AND browser_id = ?", id, browser);
    if (!a) return false;
    if (a.state === "sending") {
      run("UPDATE auto_apply_attempts SET state = 'unknown', reason = ?, updated_at = ? WHERE id = ?", uncertain(a.listing), now(), id);
    } else {
      const specific = listingSite(a.listing) === "NIJobFinder" ? finderReasons[reason] : null;
      forReview(id, specific ?? stopReasons[reason]);
    }
    return true;
  });
}
