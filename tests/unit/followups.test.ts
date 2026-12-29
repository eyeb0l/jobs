import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, test } from "node:test";
import { isolatedData } from "../fixtures/unit";

const dir = isolatedData("jobs-followups-");
process.env.JOBS_AI_PROVIDER = "mock";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
const { db, get, run } = await import("../../src/lib/db");
const { addNote, applicationDetailsRevision, changeFollowUp, followUpRevision, getApplication, listApplications,
  setStatus, StaleApplicationError, statusRevision, upcomingActions, updateApplicationDetails } = await import("../../src/lib/applications");
const { followUpCalendar, followUps, isFollowUpFilter } = await import("../../src/lib/followups");
const { getJob, insertJob } = await import("../../src/lib/jobs");
const { preparationSources } = await import("../../src/lib/preparation");
const { submissionRecords, submittedDocuments } = await import("../../src/lib/submissions");
const { ukDate } = await import("../../src/lib/text");

after(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

function job(title = "Analyst", company = "Example") {
  return insertJob({ title, company, source: "manual", location: "Lisburn", remote: "unknown",
    url: null, externalId: null, description: "Produce management reports." },
  { locationOk: true, prescore: null, filterReason: null, coverLetterRequested: null });
}

const details = { nextAction: "Call the hiring team", nextActionAt: "2020-01-15", appliedAt: null, method: "Phone" };

function scheduled() {
  const jobId = job();
  setStatus(jobId, "preparing");
  updateApplicationDetails(jobId, details);
  return { jobId, revision: followUpRevision(getApplication(jobId)!) };
}

test("the automatic reminder uses the UK submission day, keeps custom steps and respects manual clearing", () => {
  const jobId = job();
  setStatus(jobId, "applied", { appliedAt: "2025-10-25T23:45:00.000Z" });
  assert.equal(getApplication(jobId)?.nextActionAt, "2025-11-02");
  const cleared = { appliedAt: null, method: null, nextAction: null, nextActionAt: null };
  updateApplicationDetails(jobId, cleared);
  setStatus(jobId, "applied");
  assert.equal(getApplication(jobId)?.nextActionAt, null);
  assert.equal(getApplication(jobId)?.nextAction, null);
  assert.equal(getApplication(jobId)?.appliedAt, null);
  setStatus(jobId, "screening");
  setStatus(jobId, "applied");
  assert.equal(getApplication(jobId)?.appliedAt, null);
  assert.equal(getApplication(jobId)?.nextActionAt, null);

  const other = job();
  setStatus(other, "preparing");
  updateApplicationDetails(other, { ...details, nextActionAt: null });
  setStatus(other, "applied");
  assert.equal(getApplication(other)?.nextAction, details.nextAction);
  assert.equal(getApplication(other)?.nextActionAt, null);
  setStatus(other, "rejected");
  assert.equal(getApplication(other)?.nextAction, null);
  updateApplicationDetails(other, details);
  setStatus(other, "rejected");
  assert.equal(getApplication(other)?.nextActionAt, details.nextActionAt);
});

test("moving a past application back to Applied never recreates a completed reminder", () => {
  const id = job();
  setStatus(id, "applied", { appliedAt: "2024-02-10" });
  const done = changeFollowUp({ jobId: id, kind: "complete", revision: followUpRevision(getApplication(id)!) });
  assert.ok(done.undo);
  setStatus(id, "screening");
  setStatus(id, "applied");
  assert.equal(getApplication(id)?.appliedAt, "2024-02-10");
  assert.equal(getApplication(id)?.nextActionAt, null);
});

function detailRevision(id: string) {
  const { company, source } = getJob(id)!;
  return statusRevision(getApplication(id), { id, company, source, records: submissionRecords(id) });
}

test("status edits reject stale stages and details without clearing new reminders, notes remain independent", () => {
  const { jobId: id } = scheduled();
  const board = statusRevision(getApplication(id));
  const detail = detailRevision(id);
  updateApplicationDetails(id, { ...details, nextActionAt: "2099-02-01" });
  const before = getApplication(id);
  assert.throws(() => setStatus(id, "withdrawn", { revision: board }), StaleApplicationError);
  assert.throws(() => setStatus(id, "applied", { revision: detail, submissions: {} }), StaleApplicationError);
  assert.deepEqual(getApplication(id), before);
  const current = statusRevision(before);
  const previous = detailRevision(id);
  assert.ok(addNote(id, "Contact confirmed"));
  setStatus(id, "applied", { revision: current });
  assert.equal(getApplication(id)?.nextActionAt, "2099-02-01");
  assert.throws(() => setStatus(id, "screening", { revision: previous, submissions: {} }), StaleApplicationError);
  assert.equal(getApplication(id)?.status, "applied");
  assert.ok(getApplication(id)?.events.some(e => e.note === "Contact confirmed"));
  run("DELETE FROM jobs WHERE id = ?", id);
  assert.equal(addNote(id, "Unavailable"), false);
  assert.equal(getApplication(id), null);
});

test("a stale tab cannot replace or remove submitted copies even when status and date are unchanged", () => {
  const id = job();
  setStatus(id, "applied");
  for (const choice of ["paste", "remove", "paste"]) {
    const revision = detailRevision(id);
    const committed = setStatus(id, "applied", { revision, submissions: { cv: { choice, text: "Updated copy" } } });
    assert.equal(committed, detailRevision(id));
    assert.notEqual(committed, revision);
    const records = submissionRecords(id);
    assert.throws(() => setStatus(id, "applied", { revision, submissions: {
      cv: { choice: choice === "paste" ? "remove" : "paste", text: "Obsolete" },
    } }), StaleApplicationError);
    assert.deepEqual(submissionRecords(id), records);
  }
  const revision = detailRevision(id);
  setStatus(id, "applied", { conversation: "agency" });
  assert.throws(() => setStatus(id, "applied", { conversation: "employer", revision, submissions: {} }), StaleApplicationError);
  assert.equal(getApplication(id)?.conversation, "agency");
});

test("a changed advertiser or a newly created application invalidates an untracked job form", () => {
  const id = job();
  const initial = detailRevision(id);
  run("UPDATE jobs SET company = 'VANRATH' WHERE id = ?", id);
  assert.throws(() => setStatus(id, "screening", { revision: initial, submissions: {} }), StaleApplicationError);
  assert.equal(getApplication(id), null);
  const revision = detailRevision(id);
  setStatus(id, "screening", { revision, submissions: {} });
  assert.equal(getApplication(id)?.conversation, "agency");
  assert.equal(getApplication(id)?.appliedAt, null);
  assert.throws(() => setStatus(id, "applied", { revision, submissions: {} }), StaleApplicationError);
  assert.equal(getApplication(id)?.appliedAt, null);
});

test("move, complete and undo only affect the reminder, keep private history and do not change the briefing", () => {
  const jobId = job();
  setStatus(jobId, "applied", { method: "Online", conversation: "agency", note: "Existing correspondence",
    submissions: { cv: { choice: "paste", text: "Submitted CV wording." } } });
  const copies = submittedDocuments(jobId);
  assert.equal(copies.length, 1);
  const before = getApplication(jobId)!;
  const source = () => preparationSources(getJob(jobId)!, getApplication(jobId)!, submittedDocuments(jobId));
  const fingerprint = source().fingerprint;
  const move = { kind: "reschedule" as const, jobId, revision: followUpRevision(before), day: "2099-04-01" };
  const moved = changeFollowUp(move);
  assert.ok(moved.undo);
  assert.equal(getApplication(jobId)?.nextActionAt, move.day);
  assert.equal(changeFollowUp(move).error, true);
  assert.ok(upcomingActions(-1).some(a => a.job_id === jobId && a.next_action_at === move.day));
  const complete = { kind: "complete" as const, jobId, revision: followUpRevision(getApplication(jobId)!) };
  const done = changeFollowUp(complete);
  assert.ok(done.undo);
  assert.ok(!done.undo.includes(before.nextAction!));
  assert.ok(!upcomingActions(-1).some(a => a.job_id === jobId));
  setStatus(jobId, "applied");
  const app = getApplication(jobId)!;
  assert.equal(app.nextAction, null);
  assert.equal(app.nextActionAt, null);
  for (const key of ["status", "appliedAt", "method", "conversation", "submissionDefaultsUsed"] as const) {
    assert.equal(app[key], before[key]);
  }
  assert.deepEqual(submittedDocuments(jobId), copies);
  assert.equal(changeFollowUp({ kind: "undo", token: moved.undo }).error, true);
  assert.equal(changeFollowUp({ kind: "undo", token: "tampered" }).error, true);
  const undo = { kind: "undo" as const, token: done.undo };
  assert.ok(!changeFollowUp(undo).error);
  assert.equal(changeFollowUp(undo).error, true);
  assert.equal(changeFollowUp(complete).error, true);
  const restored = getApplication(jobId)!;
  assert.equal(restored.nextAction, before.nextAction);
  assert.equal(restored.nextActionAt, move.day);
  assert.deepEqual(restored.events.filter(e => e.kind === "followup").map(e => e.note!.split(" ")[0]), ["Restored", "Completed", "Moved"]);
  assert.equal(source().fingerprint, fingerprint);
  assert.deepEqual(source().notes, ["Existing correspondence"]);
  assert.equal(get<{ count: number }>("SELECT COUNT(*) AS count FROM application_events WHERE kind = 'followup' AND note LIKE '%Follow up if no reply%'")!.count, 0);
});

test("a reschedule can be undone and malformed, past or unchanged dates never mutate the application", () => {
  const request = scheduled();
  const jobId = request.jobId;
  const before = getApplication(jobId)!;
  for (const day of ["", "tomorrow", "2099-02-29", "2020-02-02", "2099-01-01T12:00:00Z"]) {
    assert.equal(changeFollowUp({ ...request, kind: "reschedule", day }).error, true);
  }
  assert.deepEqual(getApplication(jobId), before);
  const day = ukDate();
  const moved = changeFollowUp({ ...request, kind: "reschedule", day });
  assert.ok(moved.undo);
  const app = getApplication(jobId)!;
  assert.equal(app.nextActionAt, day);
  assert.equal(changeFollowUp({ jobId, revision: followUpRevision(app), kind: "reschedule", day }).error, true);
  assert.ok(!changeFollowUp({ kind: "undo", token: moved.undo }).error);
  assert.equal(getApplication(jobId)?.nextActionAt, details.nextActionAt);
  assert.equal(getApplication(jobId)?.appliedAt, null);
});

test("board, detail and undo actions cannot overwrite later edits or resurrect a deleted or closed application", () => {
  const original = scheduled();
  const { jobId } = original;
  const editing = applicationDetailsRevision(getApplication(jobId)!);
  const changed = { ...details, nextAction: "Review the offer" };
  assert.ok(updateApplicationDetails(jobId, changed, editing));
  assert.equal(changeFollowUp({ ...original, kind: "complete" }).error, true);
  const prior = getApplication(jobId)!;
  const done = changeFollowUp({ kind: "complete", jobId, revision: followUpRevision(prior) });
  assert.ok(done.undo);
  assert.equal(updateApplicationDetails(jobId, details, applicationDetailsRevision(prior)), false);
  assert.equal(getApplication(jobId)?.nextAction, null);
  updateApplicationDetails(jobId, changed);
  assert.equal(changeFollowUp({ kind: "undo", token: done.undo }).error, true);
  const revision = followUpRevision(getApplication(jobId)!);
  setStatus(jobId, "withdrawn");
  assert.equal(changeFollowUp({ jobId, revision, kind: "reschedule", day: "2099-01-01" }).error, true);
  assert.equal(getApplication(jobId)?.nextAction, null);
  const remove = scheduled();
  run("DELETE FROM jobs WHERE id = ?", remove.jobId);
  assert.equal(changeFollowUp({ ...remove, kind: "complete" }).error, true);
});

test("unrelated notes do not block a pending detail edit or lose the original exact receipt time", () => {
  const jobId = job();
  const appliedAt = "2025-10-25T23:45:00.000Z";
  setStatus(jobId, "applied", { appliedAt });
  const revision = applicationDetailsRevision(getApplication(jobId)!);
  addNote(jobId, "Correspondence");
  const committed = updateApplicationDetails(jobId, { ...details, appliedAt: "2025-10-26T00:00:00.000Z" }, revision);
  assert.equal(committed, applicationDetailsRevision(getApplication(jobId)!));
  assert.equal(getApplication(jobId)?.appliedAt, appliedAt);
  assert.equal(getApplication(jobId)?.nextActionAt, details.nextActionAt);
});

test("reminder and timeline roll back together", () => {
  const request = scheduled();
  const before = getApplication(request.jobId);
  db().exec("CREATE TEMP TRIGGER fail_history BEFORE INSERT ON application_events BEGIN SELECT RAISE(ABORT, 'blocked history'); END");
  try {
    assert.throws(() => changeFollowUp({ ...request, kind: "complete" }), /blocked history/);
    assert.deepEqual(getApplication(request.jobId), before);
  } finally {
    db().exec("DROP TRIGGER fail_history");
  }
});

test("follow-ups use UK calendar days, preserve text filters and split due from strictly overdue", () => {
  const apps = ["2099-01-02", null, "2099-01-01", "2098-12-31", "invalid"].map((nextActionAt, i) => {
    const jobId = job("Role " + i, "Mourne");
    setStatus(jobId, "preparing");
    updateApplicationDetails(jobId, { ...details, nextActionAt });
    return jobId;
  });
  const list = listApplications().filter(a => apps.includes(a.jobId));
  const day = "2099-01-01";
  assert.equal(isFollowUpFilter("toString"), false);
  assert.equal(isFollowUpFilter("due"), true);
  assert.deepEqual(followUps(list, "MOURNE", "followups", day).map(a => a.jobId), [apps[3], apps[2], apps[0]]);
  assert.deepEqual(followUps(list, "lisburn", "due", day).map(a => a.jobId), [apps[3], apps[2]]);
  assert.deepEqual(followUps(list, "", "overdue", day).map(a => a.jobId), [apps[3]]);
  assert.deepEqual(followUps(list, "Role 2", "due", day).map(a => a.jobId), [apps[2]]);
  assert.deepEqual(followUps(list, "Role 2", "overdue", day), []);
});

test("calendar is a minimal private all-day snapshot with stable IDs and safely folded text", () => {
  const title = "Reporting lead " + "🎯".repeat(40) + "\\,;\r\nATTENDEE:someone";
  const jobId = job(title, "Example, plc");
  setStatus(jobId, "preparing", { note: "Private note" });
  updateApplicationDetails(jobId, details);
  const items = listApplications().filter(a => a.jobId === jobId);
  const calendar = () => followUpCalendar(items);
  const file = calendar();
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
  assert.match(file, /DTSTART;VALUE=DATE:20200115\r\n/);
  assert.match(file, /DTSTAMP:\d{8}T\d{6}Z\r\n/);
  assert.match(file, /CLASS:PRIVATE\r\nTRANSP:TRANSPARENT/);
  assert.ok(file.includes("\r\n "));
  assert.ok(file.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  const unfolded = file.replaceAll("\r\n ", "");
  assert.ok(unfolded.includes("🎯".repeat(40)));
  assert.ok(unfolded.includes(String.raw`\\\,\; ATTENDEE:someone · Example\, plc`));
  assert.doesNotMatch(file, /\r\nATTENDEE:|Private note|Call the hiring team|Lisburn|Phone|https?:/);
  assert.ok(!file.includes(items[0].id));
  const uid = (content: string) => content.match(/UID:([^\r]+)/)?.[1];
  assert.ok(uid(file));
  items[0].nextActionAt = "2020-01-22";
  assert.equal(uid(calendar()), uid(file));
  items[0].nextActionAt = "invalid";
  assert.doesNotMatch(calendar(), /BEGIN:VEVENT/);
});
