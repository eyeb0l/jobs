import "server-only";
import { SETUP_PROBLEM, aiAvailable } from "./ai/client";
import { setStatusInTransaction } from "./applications";
import { pastPreparing, readyToSend, type BulkChoice, type BulkItem, type BulkItemStatus, type BulkPack } from "./bulk-pack";
import { checkBulkReview, inspectBulkJob, submissionWarning, writingHold } from "./bulk-review";
import { unresolvedFlags, warningCount, type DocContent } from "./cv/doc-types";
import { toDocx, toPdfs } from "./cv/export";
import { tailorCv } from "./cv/generate";
import { fileBaseName } from "./cv/render";
import { all, get, now, run, tx } from "./db";
import { getDocument } from "./documents";
import { applicationWarning, documentCheck, documentPolicyFor, getJob, hasVacancy } from "./jobs";
import { getCv, getProfile } from "./profile";
import { getConfig } from "./settings";
import { suggestedSelections } from "./submissions";
import { APPLICATION_STATUSES, cvIsEmpty, type ApplicationStatus } from "./types";

/** What has to be set up before any CV can be tailored, with where to fix it. */
export function bulkBlocker(): { message: string; href: string; action: string } | null {
  if (cvIsEmpty(getCv().cv)) return { message: "Tailored CVs are built only from the facts in your profile.", href: "/profile?tab=cv", action: "Add your CV" };
  if (!getProfile().fullName) return { message: "Your profile has no name for the top of your CV.", href: "/profile?tab=details", action: "Add your name" };
  if (!aiAvailable("cv_tailor")) return { message: "The CV-tailoring model has no API key.", href: "/settings?tab=ai", action: "Add a key" };
  // Turning fact-checking off is a choice. A missing key isn't, and would leave a whole pack unchecked.
  if (getConfig().ai.autoVerify && !aiAvailable("verify")) {
    return { message: "The fact-check model has no API key.", href: "/settings?tab=ai", action: "Add a key or turn off fact-checking" };
  }
  return null;
}

function setupProblem(): string | null {
  const blocker = bulkBlocker();
  return blocker && `${blocker.message} ${blocker.action}.`;
}

function requireSetup() {
  const problem = setupProblem();
  if (problem) throw new Error(problem);
}

/** Recheck the reviewed selection and consume its unique batch ID atomically.
 * A repeated confirmation can never queue a second set of paid writes. */
export function createBulkBatch(token: string, choices: BulkChoice[]): string {
  return tx(() => {
    const { id, jobs, retry } = checkBulkReview(token, choices);
    // Reusing an existing CV works offline. Never queue a new write without both prerequisites.
    if (jobs.some(job => !job.documentId)) requireSetup();
    const ts = now();
    if (retry) {
      // Consume the entire review, even if only a subset is retried or the next attempt fails immediately.
      const claimed = run("UPDATE bulk_apply_batches SET stopped = NULL, retry_revision = ? WHERE id = ? AND retry_revision IS ?",
        id, retry.batch, retry.revision);
      if (!claimed.changes) throw new Error("This pack changed or the retry already started. Check the pack again.");
      for (const job of jobs) {
        const updated = run(
          `UPDATE bulk_apply_items SET status = ?, document_id = ?, error = NULL, queued_at = ?, finished_at = ?, review_basis = ?
           WHERE batch_id = ? AND job_id = ? AND document_id IS NULL AND status IN ('failed', 'interrupted', 'ready')`,
          job.documentId ? "ready" : "queued", job.documentId, ts, job.documentId ? ts : null, job.basis, retry.batch, job.id,
        );
        if (!updated.changes) throw new Error("A CV is no longer available to retry. Refresh the pack and review again.");
      }
      return retry.batch;
    }
    if (get("SELECT 1 FROM bulk_apply_batches WHERE id = ?", id)) throw new Error("This pack has already been started. Check Bulk packs.");
    run("INSERT INTO bulk_apply_batches (id, created_at) VALUES (?, ?)", id, ts);
    for (const [position, job] of jobs.entries()) {
      run(
        `INSERT INTO bulk_apply_items (batch_id, job_id, position, status, document_id, queued_at, finished_at, review_basis)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id, job.id, position, job.documentId ? "ready" : "queued", job.documentId, ts, job.documentId ? ts : null, job.basis,
      );
    }
    return id;
  });
}

// Jobs runs in one process, but Next.js can load this module more than once. Every batch shares these workers.
const CONCURRENCY = 3;
const queue = ((globalThis as { __jobsBulkQueue?: { active: number } }).__jobsBulkQueue ??= { active: 0 });

interface Claim { batch_id: string; job_id: string; review_basis: string | null }

/** Take the next queued CV. A job in two packs waits for the first, so it isn't written (and paid for) twice. */
function claim() {
  return get<Claim>(
    `UPDATE bulk_apply_items SET status = 'running' WHERE rowid = (
       SELECT i.rowid FROM bulk_apply_items i WHERE i.status = 'queued'
         AND NOT EXISTS (SELECT 1 FROM bulk_apply_items o WHERE o.job_id = i.job_id AND o.status = 'running')
       ORDER BY i.queued_at, i.position LIMIT 1
     ) RETURNING batch_id, job_id, review_basis`,
  );
}

/** A problem every remaining CV would hit too, so don't pay for more. */
function stopBatch(batchId: string, reason: string) {
  run("UPDATE bulk_apply_batches SET stopped = ? WHERE id = ?", reason, batchId);
  run("UPDATE bulk_apply_items SET status = 'interrupted', error = ?, finished_at = ? WHERE batch_id = ? AND status = 'queued'",
    `Not attempted: ${reason}`, now(), batchId);
}

/** The next CV to write. If a key, CV or name was removed since launch, every waiting pack is stopped instead. */
function next() {
  const problem = setupProblem();
  if (problem) {
    tx(() => {
      for (const { batch_id } of all<{ batch_id: string }>("SELECT DISTINCT batch_id FROM bulk_apply_items WHERE status = 'queued'")) stopBatch(batch_id, problem);
    });
  }
  return claim();
}

class ReviewChanged extends Error {}

async function write(item: Claim) {
  const finish = (status: BulkItemStatus, documentId: string | null, error: string | null) => all<{ batch_id: string }>(
    `UPDATE bulk_apply_items SET status = ?, document_id = ?, error = ?, finished_at = ?
     WHERE job_id = ? AND (batch_id = ? OR (? AND status = 'queued' AND review_basis = ?)) RETURNING batch_id`,
    status, documentId, error, now(), item.job_id, item.batch_id, status === "ready" ? 1 : 0, item.review_basis,
  );
  try {
    if (!hasVacancy(item.job_id)) throw new Error("There’s no advert to tailor this CV to. Add one to the job, then retry.");
    const assertCurrent = () => {
      const current = inspectBulkJob(item.job_id);
      if (current.item.blocked) throw new ReviewChanged(current.item.blocked);
      if (current.basis !== item.review_basis) {
        throw new ReviewChanged("The job, CV, profile or AI settings changed. Check the changes before retrying.");
      }
    };
    assertCurrent();
    const documentId = await tailorCv(item.job_id, { assertCurrent });
    // Share only this fresh write with overlapping packs that reviewed the same inputs.
    // Creation times can tie, or belong to a separate CV written outside the pack.
    const checkError = getDocument(documentId)?.content.verification.aiError;
    tx(() => {
      const packs = finish("ready", documentId, null);
      if (checkError && SETUP_PROBLEM.test(checkError)) {
        for (const pack of packs) stopBatch(pack.batch_id, `The AI fact-check couldn’t run. ${checkError}`);
      }
    });
  } catch (err) {
    if (err instanceof ReviewChanged) {
      finish("interrupted", null, err.message);
      return;
    }
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    tx(() => {
      finish("failed", null, message);
      if (SETUP_PROBLEM.test(message)) stopBatch(item.batch_id, message);
    });
  }
}

async function work() {
  queue.active++;
  try {
    for (let item = next(); item; item = next()) await write(item);
  } finally {
    queue.active--;
  }
}

/** Write every queued CV, a few at a time. One failure never holds up the rest. Resolves when these workers run out of work. */
export async function runBulkQueue() {
  await Promise.all(Array.from({ length: Math.max(0, CONCURRENCY - queue.active) }, work));
}

/** A later draft of a pack's CV takes its place, so the pack always offers the latest version. */
export function followRevision(documentId: string, nextId: string) {
  run("UPDATE bulk_apply_items SET document_id = ? WHERE document_id = ?", nextId, documentId);
}

// Both read `applications a` joined to `jobs j`.
/** As on the dashboard, an applied date shows that a later stage followed an application. */
const APPLIED = "IFNULL(a.status = 'applied' OR (a.status != 'preparing' AND a.applied_at IS NOT NULL), 0)";
/** An application was recorded at some point, or a submitted CV was saved, pasted or deliberately left out. */
const SUBMISSION_RECORDED = `(IFNULL(a.submission_defaults_used, 0)
  OR EXISTS (SELECT 1 FROM submitted_documents s WHERE s.job_id = j.id AND s.kind = 'cv'))`;

interface ItemRow {
  job_id: string;
  status: BulkItemStatus;
  document_id: string | null;
  error: string | null;
  title: string;
  company: string | null;
  location: string | null;
  match_score: number | null;
  estimate: number | null;
  closing_date: string | null;
  description: string;
  description_truncated: number;
  cover_letter_requested: number | null;
  url: string | null;
  link: string | null;
  application_status: ApplicationStatus | null;
  applied: number;
  submission_recorded: number;
}

function toItem(r: ItemRow): BulkItem {
  const policy = documentPolicyFor(r);
  const hold = r.status === "queued" || r.status === "running" ? null : writingHold(policy);
  const doc = !hold && r.status === "ready" && r.document_id ? getDocument(r.document_id) : null;
  const errors = doc ? unresolvedFlags(doc.content) : 0;
  const deleted = r.status === "ready" && !doc;
  return {
    jobId: r.job_id,
    title: r.title,
    company: r.company,
    location: r.location,
    score: r.match_score ?? r.estimate,
    scoreEstimated: r.match_score === null && r.estimate !== null,
    closingDate: r.closing_date,
    coverLetterRequested: policy.requested,
    documentCheck: documentCheck(policy, applicationWarning(policy, r.link)),
    link: r.link,
    applicationStatus: r.application_status,
    applied: !!r.applied,
    submissionRecorded: !!r.submission_recorded,
    autoApply: r.applied ? null : submissionWarning(r.job_id, r.url, r.link),
    status: hold ? "held" : deleted ? "failed" : r.status,
    error: hold ?? (deleted ? "This CV was deleted." : r.error),
    document: doc && {
      id: doc.id,
      version: doc.updatedAt,
      draft: doc.content.kind === "cv" ? doc.content.draft ?? 1 : 1,
      final: doc.status === "final",
      errors,
      warnings: warningCount(doc.content) - errors,
      factCheckFailed: !!doc.content.verification.aiError,
    },
  };
}

export function getBulkPack(id: string): BulkPack | null {
  const batch = get<{ stopped: string | null; created_at: string }>("SELECT stopped, created_at FROM bulk_apply_batches WHERE id = ?", id);
  if (!batch) return null;
  const items = all<ItemRow>(
    `SELECT i.job_id, i.status, i.document_id, i.error, j.title, j.company, j.location, j.match_score,
       COALESCE(j.screen_score, j.prescore) AS estimate, j.closing_date, j.description, j.description_truncated, j.cover_letter_requested,
       j.url, COALESCE(NULLIF(j.apply_url, ''), NULLIF(j.url, '')) AS link, a.status AS application_status,
       ${APPLIED} AS applied, ${SUBMISSION_RECORDED} AS submission_recorded
     FROM bulk_apply_items i JOIN jobs j ON j.id = i.job_id LEFT JOIN applications a ON a.job_id = j.id
     WHERE i.batch_id = ? ORDER BY i.position`, id,
  ).map(toItem);
  return {
    id, createdAt: batch.created_at, at: now(), stopped: batch.stopped, items,
    running: items.some(i => i.status === "queued" || i.status === "running"),
  };
}

export interface BulkPackSummary {
  id: string;
  createdAt: string;
  titles: string[];
  ready: number;
  active: number;
  applied: number;
}

export function recentBulkPacks(limit = 20): BulkPackSummary[] {
  return all<{ id: string; created_at: string; titles: string; ready: number; active: number; applied: number }>(
    `SELECT b.id, b.created_at, json_group_array(j.title ORDER BY i.position) AS titles,
       SUM(i.status = 'ready' AND i.document_id IS NOT NULL) AS ready,
       SUM(i.status IN ('queued', 'running')) AS active,
       SUM(${APPLIED}) AS applied
     FROM bulk_apply_batches b JOIN bulk_apply_items i ON i.batch_id = b.id JOIN jobs j ON j.id = i.job_id
       LEFT JOIN applications a ON a.job_id = j.id
     GROUP BY b.id ORDER BY b.created_at DESC LIMIT ?`, limit,
  ).map(({ created_at, titles, ...counts }) => ({ ...counts, createdAt: created_at, titles: JSON.parse(titles) as string[] }));
}

/** Record an application made with the CV shown in the pack. The exact version is frozen as the submitted copy. */
export function markPackApplied(batchId: string, jobId: string, shown: { id: string; version: string }) {
  tx(() => {
    const row = get<{ document_id: string | null }>(
      "SELECT document_id FROM bulk_apply_items WHERE batch_id = ? AND job_id = ? AND status = 'ready'", batchId, jobId,
    );
    const doc = row?.document_id ? getDocument(row.document_id) : null;
    if (!doc) throw new Error("This CV is no longer in the pack. Reload the page.");
    if (doc.id !== shown.id || doc.updatedAt !== shown.version) throw new Error("This CV has changed. Reload the pack and check it before recording the application.");
    if (unresolvedFlags(doc.content)) throw new Error("Fix the statements to check in this CV first.");
    const hold = writingHold(getJob(jobId)?.documentPolicy);
    if (hold) throw new Error(hold);
    const { status, recorded } = get<{ status: ApplicationStatus | null; recorded: number }>(
      `SELECT a.status, ${SUBMISSION_RECORDED} AS recorded FROM jobs j LEFT JOIN applications a ON a.job_id = j.id WHERE j.id = ?`, jobId,
    )!;
    if (pastPreparing(status)) throw new Error(`Already tracked as ${APPLICATION_STATUSES[status!].toLowerCase()}.`);
    // Choosing this CV explicitly would replace whatever was recorded, so leave that to the application editor.
    if (recorded) throw new Error("An earlier application or submitted CV is already recorded. Update it in the job’s application details.");
    setStatusInTransaction(jobId, "applied", {
      submissions: { ...suggestedSelections(jobId), cv: { choice: `${doc.id}|${shown.version}` } },
    });
  });
}

/** One CV for quick download. Whatever the page showed, the content returned is the content checked. */
export function packCv(batchId: string, documentId: string, version: string | null):
  { content: DocContent; company: string | null; version: string } | { status: 404 | 409; message: string } {
  const row = get<Pick<ItemRow, "company" | "description" | "description_truncated" | "cover_letter_requested">>(
    `SELECT j.company, j.description, j.description_truncated, j.cover_letter_requested
       FROM bulk_apply_items i JOIN jobs j ON j.id = i.job_id
       JOIN documents d ON d.id = i.document_id AND d.job_id = i.job_id AND d.kind = 'cv'
     WHERE i.batch_id = ? AND i.document_id = ? AND i.status = 'ready'`, batchId, documentId,
  );
  const doc = row && getDocument(documentId);
  if (!doc) return { status: 404, message: "This CV isn’t in the pack. Reload the pack for the latest version." };
  if (version !== null && version !== doc.updatedAt) return { status: 409, message: "This CV has changed. Reload the pack, then download it again." };
  if (unresolvedFlags(doc.content)) return { status: 409, message: "Fix or confirm the statements to check in this CV before downloading it from the pack." };
  const hold = writingHold(documentPolicyFor(row));
  if (hold) return { status: 409, message: hold };
  return { content: doc.content, company: row.company, version: doc.updatedAt };
}

/** `_2` can't clash with a real name: fileBaseName never contains an underscore. Case is ignored, as on Windows and macOS. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map(name => {
    const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), n);
    return n === 1 ? name : `${name}_${n}`;
  });
}

/** Files for the pack's ZIP, in pack order. CVs with unresolved errors are left out: the warning wouldn't travel with the file. */
export async function bulkPackFiles(pack: BulkPack, format: "pdf" | "docx"): Promise<{ name: string; data: Buffer }[]> {
  const ready = pack.items.filter(readyToSend).flatMap(item => {
    const { id, version } = item.document!;
    const file = packCv(pack.id, id, version);
    return "content" in file ? [{ id, version, content: file.content }] : [];
  });
  const contents = ready.map(r => r.content);
  const data = format === "pdf" ? await toPdfs(contents) : await Promise.all(contents.map(toDocx));
  // Rendering can take several seconds. Recheck the advert and revision
  // before releasing bytes, keeping each file paired with its original index.
  const files = ready.flatMap(({ id, version }, i) => {
    const cv = packCv(pack.id, id, version);
    return "content" in cv ? [{ name: fileBaseName(cv.content, cv.company), data: data[i]! }] : [];
  });
  return uniqueNames(files.map(f => f.name)).map((name, i) => ({ name: `${name}.${format}`, data: files[i]!.data }));
}
