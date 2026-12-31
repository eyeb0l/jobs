import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { jobBackLink, jobHref, jobSearch, jobsHref, searchFilter, withJobList } from "../../src/lib/job-search";
import { dateInput, parseSalary, relativeDays, ukDayStart, validDateInput } from "../../src/lib/text";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-browsing-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
const { db, run } = await import("../../src/lib/db");
const { setStatus, upcomingActions } = await import("../../src/lib/applications");
const { changeTriage, countJobs, findByUrl, findDuplicate, getJob, insertJob, jobCounts, listJobs, updateJobDetails } = await import("../../src/lib/jobs");

after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  run("DELETE FROM jobs");
  run("DELETE FROM settings WHERE key = 'meta:saved_searches'");
});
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
  assert.deepEqual(new Set(listJobs({ view: "new", closing: "current", asOf: new Date(from), limit: 2 }).map(j => j.id)), new Set([current, unknown]));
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

test("deadline and date-added windows use whole UK days, with both clock changes and undated jobs", () => {
  for (const [now, start, tomorrow, afterWeek] of [
    ["2027-03-28T15:00Z", "2027-03-28T00:00Z", "2027-03-28T23:00Z", "2027-04-03T23:00Z"],
    ["2027-10-31T15:00Z", "2027-10-30T23:00Z", "2027-11-01T00:00Z", "2027-11-07T00:00Z"],
  ]) {
    run("DELETE FROM jobs");
    const asOf = new Date(now);
    const prior = (day: string) => new Date(Date.parse(day) - 1).toISOString();
    const add = (closingDate: string | null) => insertJob({ ...vacancy, closingDate }, meta);
    const expired = add(prior(start));
    const current = add(start);
    const end = add(prior(tomorrow));
    const next = add(tomorrow);
    const last = add(prior(afterWeek));
    const later = add(afterWeek);
    const unknown = add(null);
    const invalid = add("date unknown");
    const filter = { asOf, sort: "closing", view: "new" } as const;
    function check(closing: "today" | "week" | "past" | "unknown" | "current", ids: string[]) {
      assert.equal(countJobs({ ...filter, closing }), ids.length);
      assert.deepEqual(new Set(listJobs({ ...filter, closing }).map(j => j.id)), new Set(ids));
    }
    check("today", [current, end]);
    check("week", [current, end, next, last]);
    check("past", [expired]);
    check("unknown", [unknown, invalid]);
    check("current", [current, end, next, last, later, unknown, invalid]);
    assert.deepEqual(listJobs({ ...filter, limit: 3, offset: 1 }).map(j => j.id), [end, next, last]);
    assert.equal(listJobs(filter).at(-1)?.id, expired);
    run("UPDATE jobs SET created_at = ?", prior(start));
    run("UPDATE jobs SET created_at = ? WHERE id = ?", new Date(start).toISOString(), current);
    assert.deepEqual(listJobs({ ...filter, added: "today" }).map(j => j.id), [current]);
    assert.equal(countJobs({ ...filter, added: "week" }), 8);
  }
});

test("shortlist excludes applications already sent, closed stages and introductory calls", () => {
  const save = () => insertJob(vacancy, { ...meta, triage: "saved" });
  const untracked = save();
  const preparing = save();
  setStatus(preparing, "preparing");
  setStatus(save(), "rejected");
  setStatus(save(), "applied");
  const movedBack = save();
  setStatus(movedBack, "applied");
  setStatus(movedBack, "preparing");
  insertJob({ ...vacancy, source: "recruiter" }, { ...meta, triage: "saved" });
  const filter = { view: "saved", tracking: "shortlist" } as const;
  assert.deepEqual(new Set(listJobs(filter).map(j => j.id)), new Set([untracked, preparing]));
  assert.equal(countJobs({ ...filter, tracking: "tracked" }), 4);
  assert.equal(countJobs({ ...filter, tracking: "untracked" }), 2);
});

test("search only includes the advert by choice, and distinguishes full assessments from estimates", () => {
  const id = insertJob({ ...vacancy, description: "Compare 100%_! finance records" }, meta);
  insertJob({ ...vacancy, description: "Compare 10000x! finance records" }, meta);
  const search = jobSearch({ q: "100%_!", closing: "current", assessment: "unassessed", advert: "1", added: "week",
    sort: "closing", tracking: "untracked", location: "local", source: "manual", min: "70", page: "2" });
  assert.deepEqual(jobSearch(Object.fromEntries(new URL(jobsHref(search), "https://jobs.test").searchParams)), search);
  assert.equal(jobsHref(jobSearch({ closing: "constructor", assessment: ["failed"], added: "2026", tracking: "toString", sort: "__proto__" })), "/jobs");
  const f = searchFilter(search);
  assert.equal(countJobs({ ...f, inAdvert: false }), 0);
  assert.deepEqual(listJobs(f).map(j => j.id), [id]);
  run("UPDATE jobs SET screen_score = 81, match_error = 'timeout' WHERE id = ?", id);
  assert.equal(countJobs(f), 1);
  assert.equal(countJobs({ ...f, assessment: "failed" }), 1);
  run("UPDATE jobs SET match_score = 73, match_error = NULL WHERE id = ?", id);
  assert.equal(countJobs(f), 0);
  assert.equal(countJobs({ ...f, assessment: "assessed" }), 1);
});

test("expired adverts stay out of AI queues and counts even after a deadline changes during a batch", async () => {
  const { stillPending, unscoredCandidates, unscreenedCandidates } = await import("../../src/lib/jobs");
  const expired = insertJob({ ...vacancy, closingDate: "2001-01-02" }, { ...meta, prescore: 100 });
  const unknown = insertJob(vacancy, meta);
  const current = insertJob({ ...vacancy, closingDate: ukDayStart() }, meta);
  assert.equal(jobCounts().unscored, 2);
  for (const batch of [unscoredCandidates(0, 4), unscoredCandidates(0, 4, 50, true), unscreenedCandidates(4)]) {
    assert.deepEqual(new Set(batch.map(j => j.id)), new Set([unknown, current]));
  }
  assert.equal(stillPending(expired, "screen"), false);
  assert.equal(stillPending(current, "assess"), true);
  updateJobDetails(current, { closingDate: "2000-10-02" });
  assert.equal(stillPending(current, "screen", true), false);
  assert.equal(stillPending(current, "assess"), false);
  assert.equal(jobCounts().unscored, 1);
});

test("excluding a title hides stored jobs from review and AI queues, but not jobs you chose", async () => {
  const { stillPending, unscoredCandidates, unscreenedCandidates } = await import("../../src/lib/jobs");
  const { getProfile, saveProfile } = await import("../../src/lib/profile");
  const { skippedJobs } = await import("../../src/lib/matching/backlog");
  let n = 0;
  const fetched = (title: string, triage: "new" | "saved" = "new") =>
    insertJob({ ...vacancy, source: "reed", externalId: String(++n), title }, { ...meta, prescore: 5, triage });
  const hidden = fetched("Sales Manager");
  const analyst = fetched("Analyst");
  const saved = fetched("Account manager", "saved");
  const added = insertJob({ ...vacancy, title: "Office manager" }, meta);
  const tracked = fetched("Shift manager");
  setStatus(tracked, "applied");
  run("UPDATE jobs SET triage = 'new' WHERE id = ?", tracked);
  const view = (v: "new" | "saved" | "all") => new Set(listJobs({ view: v }).map(j => j.id));
  try {
    assert.equal(jobCounts().new, 3);
    assert.equal(jobCounts().hidden, 0);
    saveProfile({ ...getProfile(), excludeTitles: ["manager"] });
    assert.deepEqual(view("new"), new Set([analyst, added]));
    assert.deepEqual(view("saved"), new Set([saved]));
    assert.ok(view("all").has(hidden));
    const { new: review, all, hidden: count, unscored } = jobCounts();
    assert.deepEqual([review, all, count, unscored], [2, 5, 1, 4]);
    assert.equal(countJobs({ view: "new", q: "manager", closing: "current" }), 1);
    for (const batch of [unscoredCandidates(0, 9), unscoredCandidates(0, 9, 50, true), unscreenedCandidates(9)]) {
      assert.deepEqual(new Set(batch.map(j => j.id)), new Set([analyst, saved, added, tracked]));
    }
    assert.equal(stillPending(hidden, "assess", true), false);
    assert.equal(stillPending(added, "assess"), true);
    assert.deepEqual(skippedJobs({ limit: 9, q: "", includeClosed: true }).map(j => j.id), [analyst]);
    saveProfile({ ...getProfile(), excludeTitles: [] });
    assert.ok(view("new").has(hidden));
  } finally {
    saveProfile({ ...getProfile(), excludeTitles: [] });
  }
});

test("named searches are encrypted, local and explicit about sort, and cannot overwrite another tab", async () => {
  const { saveSearch, savedSearches, removeSearch, savedHref, savedFilters, SEARCH_LIMIT } = await import("../../src/lib/saved-searches");
  const { getConfig, getMeta } = await import("../../src/lib/settings");
  const before = getConfig();
  const search = jobSearch({ view: "saved", q: "Invoice checking", page: "9", closing: "week", advert: "1" });
  const href = savedHref(search);
  assert.equal(href, "/jobs?view=saved&q=Invoice+checking&closing=week&advert=1&sort=score");
  assert.equal(jobSearch(Object.fromEntries(new URL(href, "https://jobs.test").searchParams), true).sort, "score");
  assert.deepEqual(savedFilters(href), { ...search, page: 1 });
  for (const bad of ["//example.test/jobs", "https://example.test/", "/jobs/other", "/jobs?sort=score&x=1", "/jobs?sort=score&page=3"]) {
    assert.match(saveSearch("My search", bad)!, /filters/);
  }
  assert.ok(saveSearch("  ", href));
  assert.ok(saveSearch("x".repeat(61), href));
  assert.equal(saveSearch("  Local    shortlist ", href), undefined);
  assert.deepEqual(getConfig(), before);
  assert.doesNotMatch(getMeta("saved_searches")!, /shortlist|Invoice|view=saved/);
  const first = savedSearches()[0];
  assert.equal(first.name, "Local shortlist");
  assert.equal(first.href, href);
  const second = savedHref(jobSearch({ sort: "cv" }));
  assert.match(saveSearch("LOCAL shortlist", second)!, /name/);
  assert.match(saveSearch("Different", href)!, /already saved/);
  assert.equal(removeSearch(first.id), undefined);
  assert.equal(saveSearch(first.name, second), undefined);
  assert.ok(removeSearch(first.id));
  assert.equal(savedSearches()[0].href, second);
  for (let i = 1; i < SEARCH_LIMIT; i++) assert.equal(saveSearch("Name " + i, savedHref(jobSearch({ q: String(i) }))), undefined);
  assert.ok(saveSearch("Too many", href));
  assert.equal(savedSearches().length, SEARCH_LIMIT);
});

test("advert excerpts quote a bounded, literal match even with special characters", async () => {
  const { advertExcerpt } = await import("../../src/lib/job-search");
  assert.equal(advertExcerpt("C++ skills", ""), null);
  assert.equal(advertExcerpt("C++ skills", ".*"), null);
  assert.deepEqual(advertExcerpt("C++ skills", "c++"), { before: "", term: "C++", after: " skills" });
  const excerpt = advertExcerpt("before ".repeat(50) + "[100%_!]" + " after".repeat(50), "[100%_!]")!;
  assert.equal(excerpt.term, "[100%_!]");
  assert.ok(excerpt.before.startsWith("…") && excerpt.before.length <= 61);
  assert.ok(excerpt.after.endsWith("…") && excerpt.after.length <= 91);
});

test("saved deadline download includes the whole UK shortlist without application or advert text", async () => {
  const { CLOSING_SOON, savedDeadlines } = await import("../../src/lib/jobs");
  const { calendar } = await import("../../src/lib/calendar");
  const asOf = new Date("2027-03-28T15:00Z");
  const ids = Array.from({ length: 30 }, (_, i) => insertJob({
    ...vacancy, title: "Title " + i, closingDate: ukDayStart(asOf, i % 9 - 1), description: "Private advert",
  }, { ...meta, triage: "saved" }));
  setStatus(ids[1], "preparing");
  setStatus(ids[2], "applied");
  const items = savedDeadlines(asOf);
  assert.equal(items.length, 22);
  assert.ok(items.find(item => item.id === ids[1])?.preparing);
  assert.deepEqual(items.map(item => item.id), listJobs({ ...CLOSING_SOON, asOf }).map(job => job.id));
  const events = items.map(({ id, title, company, closingDate }) => ({ id, title, company, day: dateInput(closingDate) }));
  const snapshot = calendar("deadline", events);
  assert.equal(snapshot.match(/BEGIN:VEVENT/g)?.length, items.length);
  assert.ok(snapshot.includes("DTSTART;VALUE=DATE:20270329"));
  assert.ok(!snapshot.includes("Private advert"));
  assert.ok(!snapshot.includes(ids[1]));
  assert.notEqual(snapshot.match(/UID:.+/)?.[0], calendar("followup", events).match(/UID:.+/)?.[0]);
});

test("comparison links preserve the original search and reject invalid or repeated jobs", async () => {
  const { comparison, comparisonHref } = await import("../../src/lib/job-search");
  const from = "/jobs?view=saved&q=R%26D&closing=week&sort=closing&page=2";
  const ids = ["a_123", "b-234", "cc"];
  const url = comparisonHref(ids, from);
  const params = new URL(url, "https://jobs.example").searchParams;
  assert.deepEqual(comparison({ job: params.getAll("job"), from: params.get("from")! }), { ids, from });
  assert.equal(jobBackLink(url).label, "Compare jobs");
  const detail = new URL(jobHref(ids[1], url), "https://jobs.example");
  assert.equal(jobBackLink(detail.searchParams.get("from")!).href, url);
  for (const job of [["a"], ["a", "a"], ["a", "../jobs"], ["", "one"], ["a", "b", "c", "d", "e"], "one"]) {
    assert.deepEqual(comparison({ job, from: "//elsewhere.test" }), { ids: [], from: "/jobs" });
  }
  assert.equal(comparison({ job: ids, from: url }).from, "/jobs");
});

test("saved search counts use the same filters and UK midnight without reranking or changing the saved search", async () => {
  const { saveSearch, savedSearches, savedHref, savedFilters, checkSavedSearches } = await import("../../src/lib/saved-searches");
  const asOf = new Date("2027-06-04T10:00Z");
  for (const [name, q] of [["Finance", "100%"], ["No results", "Legal"]]) {
    const search = jobSearch({ closing: "week", view: "saved", q, advert: "1", location: "local", tracking: "shortlist", sort: "cv" });
    assert.equal(saveSearch(name, savedHref(search)), undefined);
  }
  for (const [day, description, deadline] of [[0, "Finance 100%", 0], [-1, "Finance 100%", 3],
    [0, "Finance 100x", 0], [0, "Finance 100%", -1]] as const) {
    const id = insertJob({ ...vacancy, description, closingDate: ukDayStart(asOf, deadline) }, { ...meta, triage: "saved" });
    run("UPDATE jobs SET created_at = ? WHERE id = ?", ukDayStart(asOf, day), id);
  }
  const before = savedSearches();
  const counts = checkSavedSearches(asOf);
  assert.deepEqual(counts.map(c => [c.id, c.total, c.today]), [[before[0].id, 2, 1], [before[1].id, 0, 0]]);
  const filter = searchFilter(savedFilters(counts[0].todayHref));
  assert.equal(countJobs({ ...filter, asOf }), 1);
  assert.equal(filter.sort, "cv");
  assert.equal(filter.added, "today");
  assert.deepEqual(savedSearches(), before);
});

test("saved searches can be renamed and retargeted at the limit without allowing a stale tab to replace or remove them", async () => {
  const { savedSearches, savedHref, saveSearch, removeSearch, SEARCH_LIMIT } = await import("../../src/lib/saved-searches");
  const href = (q: string) => savedHref(jobSearch({ view: "saved", q }));
  for (let i = 0; i < SEARCH_LIMIT; i++) assert.equal(saveSearch("Search " + i, href(String(i))), undefined);
  const [original, other] = savedSearches();
  assert.ok(saveSearch(other.name, original.href, original.id));
  assert.ok(saveSearch(original.name, other.href, original.id));
  assert.ok(saveSearch("Invalid", "https://example.test/jobs?q=unexpected", original.id));
  assert.deepEqual(savedSearches()[0], original);
  assert.equal(saveSearch("New name", original.href, original.id), undefined);
  const renamed = savedSearches()[0];
  assert.equal(renamed.name, "New name");
  assert.equal(renamed.href, original.href);
  assert.match(saveSearch("Stale", href("Wrong"), original.id)!, /changed/);
  assert.match(removeSearch(original.id)!, /changed/);
  assert.equal(saveSearch(renamed.name, href("New filter"), renamed.id), undefined);
  const edited = savedSearches();
  assert.equal(edited.length, SEARCH_LIMIT);
  assert.deepEqual(edited[1], other);
  assert.equal(edited[0].name, renamed.name);
  assert.equal(edited[0].href, href("New filter"));
  assert.match(removeSearch(renamed.id)!, /changed/);
});
