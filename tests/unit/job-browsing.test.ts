import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { jobBackLink, jobHref, jobSearch, jobsHref, withJobList } from "../../src/lib/job-search";
import { dateInput, parseSalary, relativeDays, ukDayStart, validDateInput } from "../../src/lib/text";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-browsing-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
const { db, run } = await import("../../src/lib/db");
const { setStatus, upcomingActions } = await import("../../src/lib/applications");
const { changeTriage, countJobs, findByUrl, findDuplicate, getJob, insertJob, jobCounts, listJobs, updateJobDetails } = await import("../../src/lib/jobs");

after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => run("DELETE FROM jobs"));
const vacancy = { source: "manual", externalId: null, url: null, title: "Analyst", company: "Example", location: "Belfast", remote: "hybrid", description: "" } as const;
const meta = { prescore: 75, locationOk: true, filterReason: null, coverLetterRequested: null };

test("job filters and return links preserve literal special characters and stay on known lists", () => {
  const search = jobSearch({ view: "saved", q: "  C++ & C# ", source: "manual", location: "relocation", min: "70", sort: "recent", page: "3" });
  assert.equal(search.location, "relocation");
  assert.equal(jobSearch({ location: "elsewhere" }).location, undefined);
  const from = jobsHref(search);
  assert.deepEqual(jobSearch(Object.fromEntries(new URL(from, "https://jobs.test").searchParams)), search);
  const detail = new URL(jobHref("id", from), "https://jobs.test");
  assert.deepEqual(jobBackLink(detail.searchParams.get("from")!), { label: "Jobs", href: from });
  for (const input of ["//somewhere.test", "https://jobs.test/jobs", "/jobs/../settings", ["/applications"]]) {
    assert.equal(jobBackLink(input).href, "/jobs");
  }
  assert.equal(jobHref("id", "/jobs"), "/jobs/id");
  assert.equal(jobBackLink("/applications?q=finance").label, "Applications");
  assert.equal(jobBackLink("/jobs/skipped").label, "Skipped vacancies");
  assert.equal(jobSearch({ page: "Infinity" }).page, 1);
  assert.equal(withJobList("/jobs/new?method=paste", from), `/jobs/new?method=paste&from=${encodeURIComponent(from)}`);
  assert.equal(withJobList("/documents/id", "//other.example"), "/documents/id");
  assert.equal(jobBackLink("/jobs?q=x\r\nLocation: https://other.example").href, "/jobs");
  assert.equal(jobBackLink("/jobs/skipped?batch=1").label, "Skipped vacancies");
  assert.deepEqual(jobBackLink("/jobs/bulk"), { href: "/jobs/bulk", label: "Bulk apply packs" });
  assert.deepEqual(jobBackLink("/jobs/bulk/a_B-9"), { href: "/jobs/bulk/a_B-9", label: "Bulk apply pack" });
  assert.equal(withJobList("/documents/id", "/jobs/bulk/a_B-9"), "/documents/id?from=%2Fjobs%2Fbulk%2Fa_B-9");
  for (const input of ["/jobs/bulk/", "/jobs/bulk/../../settings", "/jobs/bulk/a/b", "/jobs/bulk/a?x=1", "/jobs/bulky"]) assert.equal(jobBackLink(input).href, "/jobs");
  assert.equal(jobsHref(jobSearch({ q: ["one", "two"], page: "-3", min: "101", sort: "bogus", view: "other" })), "/jobs");
});

test("the count and result set share filters, including escaped LIKE characters, location and application state", () => {
  const id = insertJob({ ...vacancy, title: "100%_! Analyst" }, meta);
  insertJob({ ...vacancy, title: "10000x! Analyst" }, meta);
  insertJob({ ...vacancy, title: "100%_! Analyst" }, { ...meta, locationOk: false });
  const f = { q: "%_!", view: "new", source: "manual", minScore: 75 } as const;
  assert.equal(countJobs(f), 1);
  assert.deepEqual(listJobs(f).map(j => j.id), [id]);
  assert.equal(countJobs({ ...f, minScore: 76 }), 0);
  assert.equal(countJobs({ ...f, source: "reed" }), 0);
  setStatus(id, "preparing");
  assert.equal(countJobs(f), 0);
  assert.equal(countJobs({ ...f, view: "saved" }), 1);
  assert.equal(jobCounts().all, 2);
});

test("stale triage actions and undo cannot overwrite a later change", () => {
  const id = insertJob(vacancy, meta);
  const initial = getJob(id)!;
  const saved = changeTriage(id, "new", "saved", initial.updatedAt)!;
  assert.ok(saved);
  assert.equal(changeTriage(id, "new", "dismissed", initial.updatedAt), undefined);
  run("UPDATE jobs SET updated_at = '2030-01-01T12:00:00Z' WHERE id = ?", id);
  assert.equal(changeTriage(id, "saved", "new", saved.updated_at), undefined);
  assert.equal(getJob(id)?.triage, "saved");
});

test("editing an advert updates duplicate detection while preserving a separate application link", () => {
  const old = "https://jobs.example/advert/1";
  const url = "https://jobs.example/advert/2";
  const applyUrl = "https://jobs.example/apply/1";
  const description = "Our studio needs somebody to plan page layouts, prepare print files and discuss changes with clients before each deadline.";
  const id = insertJob({ ...vacancy, url: old, applyUrl, description }, meta);
  updateJobDetails(id, { title: "Designer", company: "Studio", url });
  assert.equal(getJob(id)?.applyUrl, applyUrl);
  assert.equal(findByUrl(old), null);
  assert.equal(findByUrl(url)?.id, id);
  assert.equal(findDuplicate({ ...vacancy, description }), null);
  assert.equal(findDuplicate({ ...vacancy, description, title: "Designer", company: "Studio" }), id);
  const linked = insertJob({ ...vacancy, url: old, applyUrl: old }, meta);
  updateJobDetails(linked, { url: null });
  assert.equal(getJob(linked)?.applyUrl, null);
});

test("the overview count covers the whole agenda even when only the first six are shown", () => {
  for (let n = 0; n < 9; n++) setStatus(insertJob(vacancy, meta), "applied");
  const upcoming = upcomingActions();
  assert.equal(upcoming.length, 6);
  assert.equal(upcoming[0].total, 9);
});

test("expired adverts stay in search but do not displace current recommendations", () => {
  const from = ukDayStart(new Date("2026-07-01T12:00:00Z"));
  assert.equal(from, "2026-06-30T23:00:00.000Z");
  assert.equal(ukDayStart(new Date("2026-03-29T13:00:00Z")), "2026-03-29T00:00:00.000Z");
  assert.equal(ukDayStart(new Date("2026-10-25T13:00:00Z")), "2026-10-24T23:00:00.000Z");
  insertJob({ ...vacancy, closingDate: "2026-06-30T22:59:59Z" }, { ...meta, prescore: 99 });
  const current = insertJob({ ...vacancy, closingDate: from }, meta);
  const unknown = insertJob(vacancy, meta);
  assert.equal(jobCounts().new, 3);
  assert.equal(countJobs({ view: "new" }), 3);
  assert.deepEqual(new Set(listJobs({ view: "new", closingFrom: from, limit: 2 }).map(j => j.id)), new Set([current, unknown]));
});

test("UK dates and relative labels follow calendar days across both clock changes", () => {
  assert.equal(dateInput("2026-06-30T23:30:00Z"), "2026-07-01");
  assert.equal(relativeDays("2026-03-29T00:01:00Z", new Date("2026-03-29T23:02:00Z")), "yesterday");
  assert.equal(relativeDays("2026-10-24T23:05:00Z", new Date("2026-10-25T23:55:00Z")), "today");
  assert.equal(validDateInput("2026-02-29"), false);
  assert.equal(validDateInput("2028-02-29"), true);
  assert.equal(validDateInput("bad date"), false);
});

test("annual salary accepts decimal thousands, distinguishes a blank from an invalid amount", () => {
  assert.equal(parseSalary("£35,000"), 35000);
  assert.equal(parseSalary("35.5k"), 35500);
  assert.equal(parseSalary(" £ 35.25 K "), 35250);
  assert.equal(parseSalary("0"), 0);
  assert.equal(parseSalary(" "), null);
  for (const input of ["about 35", "35,5", "-10", "35-40k", "£", "Infinity"]) assert.ok(Number.isNaN(parseSalary(input)));
});
