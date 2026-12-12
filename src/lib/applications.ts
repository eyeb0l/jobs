import "server-only";
import { newId, openJSON, sealJSON } from "./crypto";
import { all, get, now, run, tx } from "./db";
import { recordSubmittedDocuments, suggestedSelections, type SubmissionSelection } from "./submissions";
import { ukDate } from "./text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "./types";

import { defaultConversation, recordsApplication, type Conversation } from "./application-defaults";

export type { Conversation } from "./application-defaults";

export interface Application {
  conversation: Conversation;
  id: string;
  jobId: string;
  status: ApplicationStatus;
  appliedAt: string | null;
  submissionDefaultsUsed: boolean;
  method: string | null;
  nextAction: string | null;
  nextActionAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppEvent {
  id: string;
  kind: "status" | "note" | "document" | "created";
  status: ApplicationStatus | null;
  note: string | null;
  createdAt: string;
}

interface AppRow {
  conversation: Conversation;
  id: string;
  job_id: string;
  status: ApplicationStatus;
  applied_at: string | null;
  submission_defaults_used: number;
  method: string | null;
  next_action: string | null;
  next_action_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function toApp(r: AppRow): Application {
  return {
    id: r.id,
    jobId: r.job_id,
    conversation: r.conversation,
    status: r.status,
    appliedAt: r.applied_at,
    submissionDefaultsUsed: !!r.submission_defaults_used,
    method: r.method,
    nextAction: r.next_action,
    nextActionAt: r.next_action_at,
    notes: openJSON<string>(r.notes, `app.notes:${r.id}`) ?? "",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getApplication(jobId: string): (Application & { events: AppEvent[] }) | null {
  const row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
  if (!row) return null;
  const events = all<{ id: string; kind: AppEvent["kind"]; status: ApplicationStatus | null; note: string | null; created_at: string }>(
    "SELECT id, kind, status, note, created_at FROM application_events WHERE application_id = ? ORDER BY created_at DESC",
    row.id,
  ).map((e) => ({ id: e.id, kind: e.kind, status: e.status, note: openJSON<string>(e.note, `event:${e.id}`), createdAt: e.created_at }));
  return { ...toApp(row), events };
}

function addEvent(appId: string, kind: AppEvent["kind"], status: ApplicationStatus | null, note: string | null, at = now()) {
  const id = newId();
  run(
    "INSERT INTO application_events (id, application_id, kind, status, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    appId,
    kind,
    status,
    note ? sealJSON(note, `event:${id}`) : null,
    at,
  );
}

type StatusOptions = { note?: string; appliedAt?: string; method?: string; conversation?: Conversation; submissions?: SubmissionSelection };

export function setStatus(jobId: string, status: ApplicationStatus, opts: StatusOptions = {}) {
  tx(() => setStatusInTransaction(jobId, status, opts));
}

/** Also used to commit a confirmed auto-application and its exact copies atomically. */
export function setStatusInTransaction(jobId: string, status: ApplicationStatus, opts: StatusOptions) {
  if (!Object.hasOwn(APPLICATION_STATUSES, status)) throw new Error("Unknown status");
  const ts = now();
  let row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
  const job = get<{ company: string | null; source: string }>("SELECT company, source FROM jobs WHERE id = ?", jobId);
  if (!job) throw new Error("Job not found.");
  const conversation = opts.conversation ?? row?.conversation ?? defaultConversation(job.company);
  if (!row) {
    const id = newId();
    run(
      "INSERT INTO applications (id, job_id, status, conversation, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      jobId,
      status,
      conversation,
      ts,
      ts,
    );
    addEvent(id, "created", status, null);
    row = get<AppRow>("SELECT * FROM applications WHERE id = ?", id)!;
  } else if (row.status !== status) {
    run("UPDATE applications SET status = ?, updated_at = ? WHERE id = ?", status, ts, row.id);
    addEvent(row.id, "status", status, null);
  }
  if (conversation !== row.conversation) run("UPDATE applications SET conversation = ? WHERE id = ?", conversation, row.id);
  const appliedAt = opts.appliedAt ?? (!row.applied_at && recordsApplication(status, conversation, job.source) ? ts : null);
  const firstApplication = !row.submission_defaults_used && !!appliedAt;
  const selections = opts.submissions ?? (firstApplication ? suggestedSelections(jobId) : undefined);
  if (selections) recordSubmittedDocuments(jobId, selections, firstApplication);
  if (appliedAt) run("UPDATE applications SET applied_at = ?, submission_defaults_used = 1 WHERE id = ?", appliedAt, row.id);
  if (opts.method) run("UPDATE applications SET method = ? WHERE id = ?", opts.method, row.id);
  if (opts.note?.trim()) addEvent(row.id, "note", null, opts.note.trim());
  // Default follow-up reminder: a week after applying.
  if (status === "applied" && !row.next_action_at) {
    run(
      "UPDATE applications SET next_action = ?, next_action_at = ? WHERE id = ?",
      "Follow up if no reply",
      new Date(Date.parse(ukDate()) + 7 * 86400_000).toISOString().slice(0, 10),
      row.id,
    );
  }
  if (["accepted", "rejected", "withdrawn", "no_response"].includes(status)) {
    run("UPDATE applications SET next_action = NULL, next_action_at = NULL WHERE id = ?", row.id);
  }
  run("UPDATE jobs SET triage = 'saved', updated_at = ? WHERE id = ? AND triage = 'new'", ts, jobId);
}

export function addNote(jobId: string, note: string) {
  const row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
  if (!row) {
    setStatus(jobId, "preparing", { note });
    return;
  }
  addEvent(row.id, "note", null, note.trim());
  run("UPDATE applications SET updated_at = ? WHERE id = ?", now(), row.id);
}

export function updateApplicationDetails(jobId: string, d: { nextAction: string | null; nextActionAt: string | null; appliedAt: string | null; method: string | null }) {
  run(
    "UPDATE applications SET next_action = ?, next_action_at = ?, submission_defaults_used = (submission_defaults_used OR ? IS NOT NULL), applied_at = ?, method = ?, updated_at = ? WHERE job_id = ?",
    d.nextAction,
    d.nextActionAt,
    d.appliedAt,
    d.appliedAt,
    d.method,
    now(),
    jobId,
  );
}

export function logDocumentEvent(jobId: string, note: string) {
  const row = get<{ id: string }>("SELECT id FROM applications WHERE job_id = ?", jobId);
  if (row) addEvent(row.id, "document", null, note);
}

export interface ApplicationListItem extends Application {
  title: string;
  company: string | null;
  location: string | null;
  matchScore: number | null;
  closingDate: string | null;
}

export function listApplications(): ApplicationListItem[] {
  return all<AppRow & { title: string; company: string | null; location: string | null; match_score: number | null; closing_date: string | null }>(
    `SELECT a.*, j.title, j.company, j.location, j.match_score, j.closing_date
     FROM applications a JOIN jobs j ON j.id = a.job_id ORDER BY a.updated_at DESC`,
  ).map((r) => ({ ...toApp(r), title: r.title, company: r.company, location: r.location, matchScore: r.match_score, closingDate: r.closing_date }));
}

export function recentApplicationCutoff() {
  return new Date(Date.now() - 7 * 86400_000).toISOString();
}

export function applicationStats() {
  const byStatus = Object.fromEntries(
    all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM applications GROUP BY status").map((r) => [r.status, r.n]),
  ) as Partial<Record<ApplicationStatus, number>>;
  const weekAgo = recentApplicationCutoff();
  const appliedThisWeek = get<{ n: number }>("SELECT COUNT(*) AS n FROM applications WHERE applied_at >= ?", weekAgo)?.n ?? 0;
  const totalApplied = get<{ n: number }>("SELECT COUNT(*) AS n FROM applications WHERE applied_at IS NOT NULL")?.n ?? 0;
  return { byStatus, appliedThisWeek, totalApplied };
}

export function upcomingActions(limit = 6) {
  return all<{ job_id: string; title: string; company: string | null; next_action: string | null; next_action_at: string; status: ApplicationStatus; total: number }>(
    `SELECT a.job_id, j.title, j.company, a.next_action, a.next_action_at, a.status, COUNT(*) OVER () AS total
     FROM applications a JOIN jobs j ON j.id = a.job_id
     WHERE a.next_action_at IS NOT NULL ORDER BY a.next_action_at ASC LIMIT ?`,
    limit,
  );
}

export function recentEvents(limit = 8) {
  return all<{ id: string; kind: string; status: ApplicationStatus | null; created_at: string; job_id: string; title: string; company: string | null }>(
    `SELECT e.id, e.kind, e.status, e.created_at, a.job_id, j.title, j.company
     FROM application_events e JOIN applications a ON a.id = e.application_id JOIN jobs j ON j.id = a.job_id
     WHERE e.kind IN ('status', 'created', 'document') ORDER BY e.created_at DESC LIMIT ?`,
    limit,
  );
}
