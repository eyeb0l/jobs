import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { emptyProfile, type ApplicationStatus } from "../../src/lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-adaptive-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
const { db, run } = await import("../../src/lib/db");
const { setStatus } = await import("../../src/lib/applications");
const { countJobs, insertJob, listJobs } = await import("../../src/lib/jobs");
const { saveProfile } = await import("../../src/lib/profile");
const { adaptiveEvidence, adaptiveShift, MAX_SHIFT } = await import("../../src/lib/matching/adaptive");
after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => run("DELETE FROM jobs"));
let seq = 0;
function add(company: string, status?: ApplicationStatus, fit = 70, locationOk = true) {
  const id = insertJob({ source: "manual", externalId: String(++seq), url: null, title: "Analyst", location: null,
    remote: "unknown", description: "", company }, { prescore: null, locationOk, filterReason: null, coverLetterRequested: null });
  run("UPDATE jobs SET match_score = ? WHERE id = ?", fit, id);
  if (status) setStatus(id, status);
  return id;
}

test("existing stages count once per application, including current-only records and subsequent rejection", () => {
  const interview = add("First", "interviewing");
  setStatus(interview, "rejected");
  setStatus(interview, "rejected", { note: "second note" });
  const legacy = add("Second", "agency_contact");
  run("DELETE FROM application_events WHERE application_id IN (SELECT id FROM applications WHERE job_id = ?)", legacy);
  add("Third", "employer_contact");
  add("Fourth", "screening");
  const offer = add("Fifth", "offer", 85);
  run("UPDATE jobs SET remote = 'remote' WHERE id = ?", offer);
  add("Sixth", "no_response");
  for (const s of ["applied", "withdrawn", "preparing"] as const) add("Waiting", s);
  const e = adaptiveEvidence();
  assert.equal(e.overall.count, 6);
  assert.equal(e.overall.interviews, 2);
  assert.equal(e.pending, 3);
  assert.equal(e.groups.get("workMode:remote")?.weight, 1);
  assert.equal(e.groups.get("fitBand:85–100")?.weight, 1);
  assert.deepEqual(["second", "third", "fourth", "first", "fifth", "sixth"].map((c) => e.groups.get("company:" + c)?.weight), [0.1, 0.25, 0.45, 0.75, 1, 0]);
  assert.ok([...e.groups.values()].every((g) => g.shift === null));
});

test("unsolicited calls do not count as applications, even after an employer introduction", () => {
  const call = add("Recruitment agency");
  run("UPDATE jobs SET source = 'recruiter' WHERE id = ?", call);
  setStatus(call, "screening", { conversation: "agency" });
  const agencyCall = add("Another agency");
  setStatus(agencyCall, "screening", { conversation: "agency" });
  assert.equal(adaptiveEvidence().overall.count, 0);
  setStatus(call, "interviewing", { conversation: "employer" });
  assert.equal(adaptiveEvidence().overall.interviews, 0);
  setStatus(agencyCall, "applied");
  setStatus(agencyCall, "employer_contact");
  const evidence = adaptiveEvidence();
  assert.equal(evidence.overall.count, 1);
  assert.equal(evidence.overall.interviews, 0);
});

test("requires enough comparable outcomes and limits the effect even with extreme, correlated evidence", () => {
  for (let i = 0; i < 7; i++) add("Small", "accepted");
  for (let i = 0; i < 13; i++) add("Large", "rejected");
  assert.ok([...adaptiveEvidence().groups.values()].every((g) => g.shift === null));
  for (let i = 0; i < 33; i++) add("Small", "accepted");
  for (let i = 0; i < 87; i++) add("Large", "rejected");
  run("UPDATE jobs SET title = company, location = company");
  const e = adaptiveEvidence();
  assert.equal(adaptiveShift({ fitBand: null, workMode: null, title: "SMALL", company: " small ", location: "Small" }, e), MAX_SHIFT);
  assert.ok(adaptiveShift({ fitBand: null, workMode: null, title: "Large", company: "Large", location: "Large" }, e) < 0);
  assert.equal(adaptiveShift({ fitBand: null, workMode: null, title: "Unknown", company: null, location: null }, e), 0);
});

test("ranks the full filtered pool before the limit while preserving best fit, raw scores and application history", () => {
  for (let i = 0; i < 10; i++) { add("North", "offer"); add("South", "no_response"); }
  for (let i = 0; i < 205; i++) add("South", undefined, 71);
  const promoted = add("North");
  add("North", undefined, 99, false);
  const tracked = add("North", "applied", 72);
  const e = adaptiveEvidence();
  const filter = { view: "new", limit: 1 } as const;
  assert.equal(listJobs(filter)[0].company, "South");
  const [first] = listJobs(filter, e);
  assert.equal(first.id, promoted);
  assert.equal(first.matchScore, 70);
  assert.ok(first.rankShift! > 0);
  const all = listJobs({ ...filter, limit: 300 }, e);
  assert.deepEqual(listJobs({ ...filter, offset: 200, limit: 25 }, e), all.slice(200, 225));
  assert.equal(listJobs({ ...filter, offset: all.length }, e).length, 0);
  assert.equal(listJobs({ ...filter, minScore: 71 }, e)[0].company, "South");
  assert.equal(listJobs({ ...filter, q: "South" }, e)[0].company, "South");
  assert.deepEqual(listJobs({ ...filter, sort: "recent" }, e), listJobs({ ...filter, sort: "recent" }));
  assert.equal(listJobs({ view: "saved", limit: 100 }, e).find((j) => j.id === tracked)?.rankShift, 0);
});

test("adaptive ranking runs over the whole location filter, page by page", () => {
  saveProfile({ ...emptyProfile(), relocation: "open", relocationLocations: ["Scotland"] });
  for (let i = 0; i < 10; i++) { add("North", "offer"); add("South", "no_response"); }
  const at = (company: string, location: string, fit: number) => {
    const id = add(company, undefined, fit);
    run("UPDATE jobs SET location = ?, remote = 'onsite' WHERE id = ?", location, id);
    return id;
  };
  const weaker = Array.from({ length: 7 }, (_, i) => at("South", "Glasgow", 71 - i / 10));
  const promoted = at("North", "Leith, Edinburgh", 70);
  const home = at("North", "Belfast", 95);
  const filter = { view: "new", location: "relocation", limit: 3 } as const;
  const e = adaptiveEvidence();
  const pages = [0, 3, 6].map((offset) => listJobs({ ...filter, offset }, e).map((j) => j.id));
  assert.deepEqual(pages.map((page) => page.length), [3, 3, 2]);
  assert.deepEqual(pages.flat(), [promoted, ...weaker], "promoted from the last page to the first, with nothing repeated or lost");
  assert.equal(countJobs(filter), 8);
  assert.ok(!listJobs(filter).some((j) => j.id === promoted), "without the evidence it's further down");
  assert.deepEqual(listJobs({ view: "new", location: "local" }, e).map((j) => j.id), [home]);
  saveProfile(emptyProfile());
});
