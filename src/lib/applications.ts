import "server-only";
import { newId, openJSON, sealJSON, sha256 } from "./crypto";
import { all, get, now, run, tx } from "./db";
import { recordSubmittedDocuments, submissionRecords, suggestedSelections, type SubmissionSelection } from "./submissions";
import { dateInput, formatDate, ukDate, validDateInput } from "./text";
import { APPLICATION_STATUSES, CLOSED_STATUSES, type ApplicationStatus } from "./types";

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
  kind: "status" | "note" | "document" | "created" | "followup";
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

type StatusOptions = {
  note?: string; appliedAt?: string; method?: string; conversation?: Conversation;
  submissions?: SubmissionSelection; revision?: string;
};

export class StaleApplicationError extends Error {}

/** The board can only change the stage. The full editor can also replace pinned copies.
 * An untracked job has no application yet, so bind its initial conversation to the advertiser. */
export function statusRevision(app: Application | null, detail?: {
  id: string; company: string | null; source: string; records: ReturnType<typeof submissionRecords>;
}) {
  return sha256(JSON.stringify([
    app && [applicationDetailsRevision(app), app.conversation, app.submissionDefaultsUsed],
    detail && [detail.id, detail.company, detail.source, detail.records.map(r =>
      [r.kind, r.source, r.source === "none" ? null : r.revision])],
  ]));
}

export function setStatus(jobId: string, status: ApplicationStatus, opts: StatusOptions = {}) {
  return tx(() => setStatusInTransaction(jobId, status, opts));
}

/** Also used to commit a confirmed auto-application and its exact copies atomically. */
export function setStatusInTransaction(jobId: string, status: ApplicationStatus, opts: StatusOptions) {
  if (!Object.hasOwn(APPLICATION_STATUSES, status)) throw new Error("Unknown status");
  const ts = now();
  let row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
  const entering = row?.status !== status;
  const job = get<{ company: string | null; source: string }>("SELECT company, source FROM jobs WHERE id = ?", jobId);
  if (!job) throw new Error("Job not found.");
  const editorRevision = (current?: AppRow) => statusRevision(current ? toApp(current) : null,
    opts.submissions && { id: jobId, ...job, records: submissionRecords(jobId) });
  if (opts.revision !== undefined) {
    if ((!opts.submissions && !row) || editorRevision(row) !== opts.revision) {
      throw new StaleApplicationError("This application changed elsewhere. Copy any edits and reload before saving.");
    }
  }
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
  // Never replace an explicitly cleared or historically unknown date with today's date.
  const inferDate = !row.submission_defaults_used && !row.applied_at && recordsApplication(status, conversation, job.source);
  const appliedAt = opts.appliedAt ?? (inferDate ? ts : null);
  const firstApplication = !row.submission_defaults_used && !!appliedAt;
  const selections = opts.submissions ?? (firstApplication ? suggestedSelections(jobId) : undefined);
  if (selections) recordSubmittedDocuments(jobId, selections, firstApplication);
  if (appliedAt) run("UPDATE applications SET applied_at = ?, submission_defaults_used = 1 WHERE id = ?", appliedAt, row.id);
  if (opts.method) run("UPDATE applications SET method = ? WHERE id = ?", opts.method, row.id);
  if (opts.note?.trim()) addEvent(row.id, "note", null, opts.note.trim());
  // Only a newly recorded submission starts a reminder. Moving back to Applied
  // must not revive a past reminder that has been completed or cleared.
  const day = dateInput(appliedAt);
  if (entering && status === "applied" && day && !row.next_action && !row.next_action_at) {
    run(
      "UPDATE applications SET next_action = ?, next_action_at = ? WHERE id = ?",
      "Follow up if no reply",
      new Date(Date.parse(day) + 7 * 86400_000).toISOString().slice(0, 10),
      row.id,
    );
  }
  if (entering && CLOSED_STATUSES.includes(status)) {
    run("UPDATE applications SET next_action = NULL, next_action_at = NULL WHERE id = ?", row.id);
  }
  run("UPDATE jobs SET triage = 'saved', updated_at = ? WHERE id = ? AND triage = 'new'", ts, jobId);
  // A briefing can take a while. Edits made meanwhile belong to this exact commit,
  // even if another tab changes the application before the response arrives.
  if (opts.revision && opts.submissions) {
    return editorRevision(get<AppRow>("SELECT * FROM applications WHERE id = ?", row.id));
  }
}

export function addNote(jobId: string, note: string) {
  return tx(() => {
    const row = get<{ id: string | null }>(
      "SELECT a.id FROM jobs j LEFT JOIN applications a ON a.job_id = j.id WHERE j.id = ?", jobId,
    );
    if (!row) return false;
    if (!row.id) setStatusInTransaction(jobId, "preparing", { note });
    else {
      addEvent(row.id, "note", null, note.trim());
      run("UPDATE applications SET updated_at = ? WHERE id = ?", now(), row.id);
    }
    return true;
  });
}

/** A new note alone needn't invalidate a pending edit to the application details. */
export function applicationDetailsRevision(a: Application) {
  return sha256(JSON.stringify([a.id, a.status, a.appliedAt, a.method, a.nextAction, a.nextActionAt]));
}

/** Quick actions are single-use, even when Undo has restored the original date. */
export function followUpRevision(a: Application) {
  return sha256(applicationDetailsRevision(a) + a.updatedAt);
}

type Details = Pick<Application, "nextAction" | "nextActionAt" | "appliedAt" | "method">;

export function updateApplicationDetails(jobId: string, d: Details, revision?: string) {
  return tx(() => {
    const row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
    if (!row) return false;
    const app = toApp(row);
    if (revision !== undefined && revision !== applicationDetailsRevision(app)) return false;
    const appliedAt = dateInput(d.appliedAt) === dateInput(row.applied_at) ? row.applied_at : d.appliedAt;
    run(
      "UPDATE applications SET next_action = ?, next_action_at = ?, submission_defaults_used = (submission_defaults_used OR ? IS NOT NULL), applied_at = ?, method = ?, updated_at = ? WHERE job_id = ?",
      d.nextAction, d.nextActionAt, appliedAt, appliedAt, d.method, now(), jobId,
    );
    return applicationDetailsRevision({ ...app, ...d, appliedAt });
  });
}

type Change = { jobId: string; revision: string } & ({ kind: "complete" } | { kind: "reschedule"; day: string });
type Undo = Pick<Application, "jobId" | "nextAction" | "nextActionAt"> & { revision: string };
export type FollowUpResult = { message: string; undo?: string; error?: boolean };

/** Keep reminder history separate from correspondence used to generate interview briefings. */
export function changeFollowUp(change: Change | { kind: "undo"; token: string }): FollowUpResult {
  const stale = { error: true, message: "This follow-up changed elsewhere. Reload to see the latest details." };
  let undo: Undo | null = null;
  if (change.kind === "undo") {
    try { undo = openJSON<Undo>(change.token, "followup:undo"); } catch { return stale; }
    if (!undo) return stale;
  }
  const { jobId, revision } = change.kind === "undo" ? undo! : change;
  return tx(() => {
    const row = get<AppRow>("SELECT * FROM applications WHERE job_id = ?", jobId);
    if (!row) return stale;
    const app = toApp(row);
    if (followUpRevision(app) !== revision) return stale;
    const due = app.nextActionAt;
    let nextAction = app.nextAction;
    let nextActionAt: string | null;
    let message: string;
    let history: string;
    if (undo) {
      nextAction = undo.nextAction;
      nextActionAt = undo.nextActionAt;
      message = "Follow-up restored.";
      history = `Restored “${nextAction || "Follow up"}” for ${formatDate(nextActionAt)}.`;
    } else if (!due) {
      return stale;
    } else if (change.kind === "reschedule") {
      if (!validDateInput(change.day) || change.day < ukDate() || change.day === due) {
        return { error: true, message: "Choose a different date, today or later." };
      }
      nextActionAt = change.day;
      message = `Follow-up moved to ${formatDate(nextActionAt)}.`;
      history = `Moved “${nextAction || "Follow up"}” from ${formatDate(due)} to ${formatDate(nextActionAt)}.`;
    } else {
      nextAction = nextActionAt = null;
      message = "Follow-up completed.";
      history = `Completed “${app.nextAction || "Follow up"}” (due ${formatDate(due)}).`;
    }
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(app.updatedAt) + 1)).toISOString();
    run("UPDATE applications SET next_action = ?, next_action_at = ?, updated_at = ? WHERE id = ?",
      nextAction, nextActionAt, updatedAt, app.id);
    addEvent(app.id, "followup", null, history, updatedAt);
    if (undo) return { message };
    const previous: Undo = { jobId, nextAction: app.nextAction, nextActionAt: due,
      revision: followUpRevision({ ...app, nextAction, nextActionAt, updatedAt }) };
    return { message, undo: sealJSON(previous, "followup:undo") };
  });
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
