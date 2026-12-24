import "server-only";
import { SETUP_PROBLEM, aiAvailable } from "./ai/client";
import { setStatusInTransaction } from "./applications";
import { MAX_BULK_JOBS, hasApplied, readyToSend, type BulkItem, type BulkItemStatus, type BulkPack } from "./bulk-pack";
import { newId } from "./crypto";
import { unresolvedFlags, warningCount } from "./cv/doc-types";
import { toDocx, toPdfs } from "./cv/export";
import { tailorCv } from "./cv/generate";
import { fileBaseName } from "./cv/render";
import { all, get, now, run, tx } from "./db";
import { getDocument, listDocuments } from "./documents";
import { getCv, getProfile } from "./profile";
import { suggestedDocument, suggestedSelections } from "./submissions";
import { APPLICATION_STATUSES, cvIsEmpty, type ApplicationStatus } from "./types";

/** What has to be set up before any CV can be tailored, with where to fix it. */
export function bulkBlocker(): { message: string; href: string; action: string } | null {
  if (cvIsEmpty(getCv().cv)) return { message: "Tailored CVs are built only from your own facts.", href: "/profile?tab=cv", action: "Add your CV" };
  if (!getProfile().fullName) return { message: "Your CV needs a name at the top.", href: "/profile?tab=details", action: "Add your name" };
  if (!aiAvailable("cv_tailor")) return { message: "The CV-tailoring model has no API key.", href: "/settings?tab=ai", action: "Add a key" };
  return null;
}

function requireSetup() {
  const blocker = bulkBlocker();
  if (blocker) throw new Error(`${blocker.message} ${blocker.action} first.`);
}

/** Save a batch, ready for `runBulkQueue`. Jobs deleted since they were selected are left out. */
export function createBulkBatch(jobIds: string[], reuseExisting = false): string {
  requireSetup();
  const ids = [...new Set(jobIds)];
  if (!ids.length) throw new Error("Select at least one job.");
  if (ids.length > MAX_BULK_JOBS) throw new Error(`Select up to ${MAX_BULK_JOBS} jobs at a time.`);
  const id = newId();
  tx(() => {
    const jobs = ids.filter(jobId => get("SELECT 1 FROM jobs WHERE id = ?", jobId));
    if (!jobs.length) throw new Error("These jobs are no longer in your list.");
    const ts = now();
    run("INSERT INTO bulk_apply_batches (id, created_at) VALUES (?, ?)", id, ts);
    for (const [position, jobId] of jobs.entries()) {
      const existing = reuseExisting ? suggestedDocument(listDocuments(jobId).filter(d => d.kind === "cv")) : undefined;
      run(
        "INSERT INTO bulk_apply_items (batch_id, job_id, position, status, document_id, queued_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id, jobId, position, existing ? "ready" : "queued", existing?.id ?? null, ts, existing ? ts : null,
      );
    }
  });
  return id;
}

/** Queue a pack's unfinished CVs again, or just one job's. Returns how many were queued. */
export function retryBulkBatch(batchId: string, jobId: string | null = null): number {
  requireSetup();
  return tx(() => {
    const { changes } = run(
      `UPDATE bulk_apply_items SET status = 'queued', error = NULL, queued_at = ?, finished_at = NULL
       WHERE batch_id = ? AND (? IS NULL OR job_id = ?)
         AND (status IN ('failed', 'interrupted') OR (status = 'ready' AND document_id IS NULL))`,
      now(), batchId, jobId, jobId,
    );
    if (changes) run("UPDATE bulk_apply_batches SET stopped = NULL WHERE id = ?", batchId);
    return Number(changes);
  });
}

// Jobs runs in one process, but Next.js can load this module more than once. Every batch shares these workers.
const CONCURRENCY = 3;
const queue = ((globalThis as { __jobsBulkQueue?: { active: number } }).__jobsBulkQueue ??= { active: 0 });

interface Claim { batch_id: string; job_id: string; queued_at: string }

/** Take the next queued CV. A job in two packs waits for the first, so it isn't written (and paid for) twice. */
function claim() {
  return get<Claim>(
    `UPDATE bulk_apply_items SET status = 'running' WHERE rowid = (
       SELECT i.rowid FROM bulk_apply_items i WHERE i.status = 'queued'
         AND NOT EXISTS (SELECT 1 FROM bulk_apply_items o WHERE o.job_id = i.job_id AND o.status = 'running')
       ORDER BY i.queued_at, i.position LIMIT 1
     ) RETURNING batch_id, job_id, queued_at`,
  );
}

async function write(item: Claim) {
  const finish = (status: BulkItemStatus, documentId: string | null, error: string | null) => run(
    "UPDATE bulk_apply_items SET status = ?, document_id = ?, error = ?, finished_at = ? WHERE batch_id = ? AND job_id = ?",
    status, documentId, error, now(), item.batch_id, item.job_id,
  );
  try {
    const sinceQueued = get<{ id: string }>(
      "SELECT id FROM documents WHERE job_id = ? AND kind = 'cv' AND created_at > ? ORDER BY created_at DESC LIMIT 1",
      item.job_id, item.queued_at,
    );
    finish("ready", sinceQueued?.id ?? await tailorCv(item.job_id), null);
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    tx(() => {
      finish("failed", null, message);
      if (!SETUP_PROBLEM.test(message) && !bulkBlocker()) return;
      run("UPDATE bulk_apply_batches SET stopped = ? WHERE id = ?", message, item.batch_id);
      run("UPDATE bulk_apply_items SET status = 'interrupted', error = ?, finished_at = ? WHERE batch_id = ? AND status = 'queued'",
        `Not attempted: ${message}`, now(), item.batch_id);
    });
  }
}

async function work() {
  queue.active++;
  try {
    for (let item = claim(); item; item = claim()) await write(item);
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
  cover_letter_requested: number | null;
  link: string | null;
  application_status: ApplicationStatus | null;
}

function toItem(r: ItemRow): BulkItem {
  const doc = r.status === "ready" && r.document_id ? getDocument(r.document_id) : null;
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
    coverLetterRequested: !!r.cover_letter_requested,
    link: r.link,
    applicationStatus: r.application_status,
    status: deleted ? "failed" : r.status,
    error: deleted ? "This CV was deleted." : r.error,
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
       COALESCE(j.screen_score, j.prescore) AS estimate, j.closing_date, j.cover_letter_requested,
       COALESCE(NULLIF(j.apply_url, ''), NULLIF(j.url, '')) AS link, a.status AS application_status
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
       SUM(COALESCE(a.status, 'preparing') != 'preparing') AS applied
     FROM bulk_apply_batches b JOIN bulk_apply_items i ON i.batch_id = b.id JOIN jobs j ON j.id = i.job_id
       LEFT JOIN applications a ON a.job_id = j.id
     GROUP BY b.id ORDER BY b.created_at DESC LIMIT ?`, limit,
  ).map(({ created_at, titles, ...counts }) => ({ ...counts, createdAt: created_at, titles: JSON.parse(titles) as string[] }));
}

/** Record an application made with the CV shown in the pack. The exact version is frozen as the submitted copy. */
export function markPackApplied(batchId: string, jobId: string, version: string) {
  tx(() => {
    const row = get<{ document_id: string | null }>(
      "SELECT document_id FROM bulk_apply_items WHERE batch_id = ? AND job_id = ? AND status = 'ready'", batchId, jobId,
    );
    const doc = row?.document_id ? getDocument(row.document_id) : null;
    if (!doc) throw new Error("This CV is no longer in the pack. Reload the page.");
    if (unresolvedFlags(doc.content)) throw new Error("Fix the statements to check in this CV first.");
    const status = get<{ status: ApplicationStatus }>("SELECT status FROM applications WHERE job_id = ?", jobId)?.status ?? null;
    if (hasApplied(status)) throw new Error(`Already tracked as ${APPLICATION_STATUSES[status!].toLowerCase()}.`);
    setStatusInTransaction(jobId, "applied", {
      submissions: { ...suggestedSelections(jobId), cv: { choice: `${doc.id}|${version}` } },
    });
  });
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
    const content = getDocument(item.document!.id)?.content;
    return content && !unresolvedFlags(content) ? [{ content, company: item.company }] : [];
  });
  const contents = ready.map(r => r.content);
  const data = format === "pdf" ? await toPdfs(contents) : await Promise.all(contents.map(toDocx));
  return uniqueNames(ready.map(r => fileBaseName(r.content, r.company))).map((name, i) => ({ name: `${name}.${format}`, data: data[i]! }));
}
