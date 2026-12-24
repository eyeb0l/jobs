import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import type { NormalisedJob, Triage } from "../../src/lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-dedupe-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
const { db, get, run } = await import("../../src/lib/db");
const { byRole, compareListings, compareText, employerKey, fingerprintOf, sameRole, vacancyReference } = await import("../../src/lib/dedupe");
const { changeCopies, dismissible, duplicateGroups, duplicatesOf } = await import("../../src/lib/duplicate-review");
const { canonicalJobUrl, directListing, jobListing, linkKey, urlDedupeKey } = await import("../../src/lib/job-url");
const { findByUrl, findDuplicate, findForApplicationPage, getJob, insertJob, jobCounts, matchingJobs, saveMatch, updateJobDetails } = await import("../../src/lib/jobs");
const { saveImportedJob } = await import("../../src/lib/capture");
const { getApplication, setStatus } = await import("../../src/lib/applications");
const { possibleDuplicateId } = await import("../../src/lib/auto-apply/duplicates");
const { createDocument } = await import("../../src/lib/documents");
const { masterCv } = await import("../../src/lib/cv/master");
const { emptyCv, emptyProfile } = await import("../../src/lib/types");

after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => db().exec("DELETE FROM jobs; DELETE FROM auto_apply_attempts;"));

const meta = { prescore: 60, locationOk: true, filterReason: null, coverLetterRequested: null };
const ADVERT = `Northwind is looking for a data analyst to join the finance reporting team in Belfast city centre.
You will build weekly dashboards for branch managers, reconcile supplier payments against purchase orders and explain variances each month.
The work involves writing SQL against our warehouse, checking source data for errors and presenting findings to senior colleagues.
Experience with Power BI and stakeholder communication would help, and full training is given on our internal systems.
We offer flexible hours, a pension, health cover and twenty five days of annual leave plus public holidays.`;
const OTHER = `Our research division needs somebody to study clinical trial results and prepare regulatory submissions for new medical devices.
Day to day you will design statistical models in R, validate laboratory records and coordinate with hospital partners across Europe.
Applicants should hold a doctorate in biostatistics and have published peer reviewed papers on survival analysis methods.
The post includes travel to conferences, a relocation allowance and access to specialist computing facilities on campus.`;
let n = 0;
function job(change: Partial<NormalisedJob> = {}): NormalisedJob {
  const url = `https://careers.example/role/${1000 + ++n}`;
  return { source: "manual", externalId: null, url, applyUrl: change.url ?? url, title: "Data Analyst", company: "Northwind", location: "Belfast",
    remote: "unknown", contractType: null, description: ADVERT, ...change };
}
const add = (change: Partial<NormalisedJob> = {}, triage: Triage = "new", score = 60) => insertJob(job(change), { ...meta, triage, prescore: score });
const age = (id: string, days: number) => run("UPDATE jobs SET created_at = ? WHERE id = ?", new Date(Date.now() - days * 86400_000).toISOString(), id);
const listing = (change: Partial<NormalisedJob> = {}) => ({ ...job(change), createdAt: "2026-06-01T12:00:00Z" });
const compare = (a: Partial<NormalisedJob>, b: Partial<NormalisedJob>) => compareListings(listing(a), listing(b));
const uuid = "0b9f2c1e-4d5a-4c3b-9a8e-123456789abc";

test("board and ATS links reduce to one advert address and one identity", () => {
  const same = (canonical: string, identity: string, ...links: string[]) => {
    for (const link of [canonical, ...links]) {
      assert.equal(canonicalJobUrl(link), canonical, link);
      assert.equal(linkKey(link), identity, link);
    }
  };
  same("https://job-boards.greenhouse.io/acme/jobs/7343996", "greenhouse:7343996",
    "https://boards.greenhouse.io/acme/jobs/7343996?gh_src=abc", "https://boards.greenhouse.io/acme/jobs/7343996?gh_jid=7343996#app",
    "https://boards.greenhouse.io/embed/job_app?for=acme&token=7343996");
  same("https://job-boards.eu.greenhouse.io/acme/jobs/4401", "greenhouse:4401", "https://boards.eu.greenhouse.io/acme/jobs/4401/");
  same(`https://jobs.lever.co/acme/${uuid}`, `lever:${uuid}`, `https://jobs.lever.co/acme/${uuid}/apply?lever-source%5B%5D=LinkedIn`, `https://jobs.lever.co/acme/${uuid}/`);
  same(`https://jobs.eu.lever.co/acme/${uuid}`, `lever:${uuid}`, `https://jobs.eu.lever.co/acme/${uuid}/apply`);
  same(`https://jobs.ashbyhq.com/acme/${uuid}`, `ashby:${uuid}`, `https://jobs.ashbyhq.com/acme/${uuid}/application?utm_source=x`);
  same("https://www.reed.co.uk/jobs/data-analyst/51234567", "reed:51234567", "https://reed.co.uk/jobs/data-analyst/51234567?source=searchResults&filter=%2Fjobs");
  same("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=42", "jobapplyni:42", "https://jobapplyni.com/vacancy/vacancydetail?keyword=officer&id=42");
  same("https://jobs.hscni.net/Job/42/payroll-officer", "hscni:42", "https://jobs.hscni.net:443/Job/42/payroll-officer/?_gl=1");
  same("https://www.linkedin.com/jobs/view/4012345678/", "linkedin:4012345678", "https://uk.linkedin.com/jobs/view/analyst-at-acme-4012345678?trk=x");
  same("https://uk.indeed.com/viewjob?jk=0a1b2c", "indeed:0a1b2c", "https://uk.indeed.com/jobs?q=analyst&vjk=0a1b2c");
  assert.equal(linkKey("https://www.reed.co.uk/jobs/renamed-advert/51234567"), "reed:51234567");
  assert.equal(linkKey("https://careers.acme.example/open-roles?gh_jid=7343996"), "greenhouse:7343996");
  assert.equal(linkKey(`https://acme.example/careers?ashby_jid=${uuid}`), `ashby:${uuid}`);
  assert.equal(linkKey("https://www.adzuna.co.uk/jobs/land/ad/4912?se=abc&v=1"), linkKey("https://www.adzuna.co.uk/jobs/details/4912"));
  // Adzuna's redirect may need its parameters, so the saved link keeps them.
  assert.match(canonicalJobUrl("https://www.adzuna.co.uk/jobs/land/ad/4912?se=abc&v=1"), /se=abc&v=1/);
});

test("only tracking is removed from other links, and lookalike hosts are not boards", () => {
  assert.equal(canonicalJobUrl("https://acme.example/careers/42?srsltid=a&mkt_tok=b&_hsenc=c&li_fat_id=d&gh_jid=99#apply"), "https://acme.example/careers/42?gh_jid=99");
  assert.equal(canonicalJobUrl("https://acme.example/job?id=42&team=data"), "https://acme.example/job?id=42&team=data");
  assert.notEqual(urlDedupeKey("https://acme.example/job?id=42"), urlDedupeKey("https://acme.example/job?id=43"));
  for (const link of ["https://boards.greenhouse.io.evil.test/acme/jobs/7343996", "https://evilreed.co.uk/jobs/data-analyst/51234567",
    `https://user@jobs.lever.co/acme/${uuid}`, `https://jobs.lever.co:444/acme/${uuid}`, "https://www.reed.co.uk/jobs/data-analyst-jobs",
    "https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=x", "ftp://jobs.hscni.net/Job/42/x", "not a url", ""]) assert.equal(jobListing(link), null, link);
});

test("sharing links for recognition never makes a rejected NIJobs or NIJobFinder link eligible to send", () => {
  for (const raw of ["https://www.nijobs.com/job/108459320?jobId=234567890", "https://www.nijobfinder.co.uk/job/2061049?returnUrl=https://elsewhere.test",
    "https://www.nijobfinder.co.uk/job/2061049?gh_jid=5&utm_redirect=elsewhere"]) {
    assert.equal(directListing(raw), null);
    assert.equal(directListing(canonicalJobUrl(raw)), null, raw);
  }
  assert.equal(linkKey("https://www.nijobs.com/job/108459320?cid=x"), linkKey("https://www.nijobs.com/job/data-analyst/acme-job108459320"));
  assert.notEqual(linkKey("https://www.nijobs.com/job/2061049"), linkKey("https://www.nijobfinder.co.uk/job/2061049"));
});

test("employer names ignore legal suffixes, regions, entities and accents", () => {
  for (const name of ["Acme Northern Ireland Ltd", "The Acme Group", "ACME (NI) Limited", "Acme UK plc"]) assert.equal(employerKey(name), "acme");
  assert.equal(employerKey("O&#8217;Neill &amp; Sons"), employerKey("O'Neill and Sons Ltd"));
  assert.equal(employerKey("Fáilte Tours"), employerKey("Failte Tours"));
  assert.notEqual(employerKey("Acme Foods"), employerKey("Acme Finance"));
  assert.equal(employerKey(null), "");
  assert.equal(fingerprintOf({ company: "Acme Ltd", title: "Data Analyst (NI)" }), "acme|data analyst ni");
});

const role = (title: string, change: Partial<NormalisedJob> = {}) => job({ title, ...change });
test("titles match through board formatting", () => {
  const plain = role("Senior Data Analyst");
  for (const title of ["Senior Data Analyst - Belfast (Hybrid)", "Senior Data Analyst – Permanent / Full Time", "Senior Data Analyst (Ref: ABC-123)",
    "Sr. Data Analyst", "Senior Data Analyst | Belfast, Northern Ireland", "Senior Data Analyst £35,000 - £40,000 per annum", "SENIOR DATA ANALYST, Full-Time, Immediate Start",
    "Senior Data Analyst – 12 Month FTC", "Senior Data Analyst (Fulltime)", "Senior Data Analyst - Contract"]) {
    assert.ok(sameRole(plain, role(title)), title);
    assert.equal(byRole([plain, role(title)]).length, 1, title);
  }
  assert.ok(sameRole(role("Research &amp; Policy Officer"), role("Policy and Research Officer")));
  assert.ok(sameRole(role("Clinical Co-ordinator"), role("Clinical Coordinator")));
  for (const title of ["Data Analyst", "Senior Data Engineer", "Senior Data Analyst Grade 7", "Senior UK Data Analyst", "Senior Data Analyst (Maternity Cover)", "Contract Data Analyst"]) {
    assert.equal(sameRole(plain, role(title)), false, title);
  }
});

test("places match at different levels of detail but not across towns or branches", () => {
  const at = (a: string | null, b: string | null) => sameRole(role("Data Analyst", { location: a }), role("Data Analyst", { location: b }));
  for (const [a, b] of [["Belfast", "Belfast, County Antrim"], ["Belfast, Co. Antrim", "Belfast, Northern Ireland, BT1 1AA, GB"], ["Derry/Londonderry", "Londonderry"],
    ["Hybrid – Belfast, UK", "Belfast"], ["Newry, Co Down", "Newry, County Down"], [null, "Belfast"], ["Northern Ireland", "Belfast"]] as const) assert.ok(at(a, b), `${a} / ${b}`);
  for (const [a, b] of [["Belfast", "Derry"], ["Belfast BT5", "Belfast BT15 2AA"], ["Newry, County Down", "Newry, County Armagh"], ["Belfast", "Dublin"]] as const) {
    assert.equal(at(a, b), false, `${a} / ${b}`);
  }
});

test("conflicting contracts, hours, lengths and references are separate vacancies even with the same text", () => {
  const conflicts: [Partial<NormalisedJob>, Partial<NormalisedJob>][] = [
    [{ contractType: "Permanent" }, { contractType: "Fixed Term" }], [{ contractType: "permanent" }, { contractType: "contract" }],
    [{ title: "Data Analyst (Permanent)" }, { title: "Data Analyst (Fixed-Term)" }], [{ contractType: "Permanent" }, { title: "Data Analyst - Contract" }],
    [{ contractType: "FULL_TIME" }, { contractType: "part-time" }], [{ title: "Data Analyst - Full Time" }, { title: "Data Analyst - Part Time" }],
    [{ title: "Data Analyst 6 month FTC" }, { title: "Data Analyst 12 month FTC" }], [{ location: "Belfast" }, { location: "Derry" }],
    [{ description: ADVERT + " Job ref: DA-101" }, { description: ADVERT + " Job reference: DA-102" }],
  ];
  for (const [a, b] of conflicts) assert.equal(compare(a, b), "distinct", JSON.stringify([a.title, a.contractType, b.title, b.contractType]));
  assert.equal(compare({ contractType: "Contract" }, { contractType: "fixed term, full time" }), "duplicate");
  assert.equal(compare({ contractType: "full time, part time" }, { contractType: "Part time" }), "duplicate");
});

test("text comparison accepts a contained snippet and never matches on short boilerplate", () => {
  const text = (description: string, descriptionTruncated = false) => ({ title: "", description, descriptionTruncated });
  const snippet = ADVERT.slice(0, 330);
  assert.equal(compareText(text(ADVERT), text("New! " + ADVERT.replace("weekly", "monthly"))), "same");
  assert.equal(compareText(text(snippet, true), text(ADVERT)), "same");
  assert.equal(compareText(text(ADVERT), text(snippet + "…")), "same");
  // The same words from something that claims to be a complete advert are weaker evidence.
  assert.equal(compareText(text(snippet), text(ADVERT)), "partial");
  assert.equal(compareText(text(ADVERT), text(OTHER)), "different");
  const boilerplate = "We are an equal opportunities employer.";
  assert.equal(compareText(text(boilerplate, true), text(ADVERT + " " + boilerplate)), "unknown");
  assert.equal(compareText(text(boilerplate), text(boilerplate)), "unknown");
  assert.equal(compareText(text(""), text(ADVERT)), "unknown");
  assert.equal(compareText(text(OTHER.slice(0, 300), true), text(ADVERT)), "unknown");
  assert.equal(compareText(text(OTHER, true), text(ADVERT, true)), "partial");
  assert.equal(vacancyReference({ title: "Data Analyst (Ref: ABC-123)", description: "" }), "abc-123");
  assert.equal(vacancyReference({ title: "Data Analyst", description: "References will be requested. Listing 12345." }), null);
});

test("a cross-board copy is recognised with a different title, employer format and a truncated advert", () => {
  const id = add({ source: "adzuna", externalId: "1", company: "Northwind Northern Ireland Ltd", description: ADVERT.slice(0, 300) + "…", descriptionTruncated: true, location: "Belfast, County Antrim" });
  assert.equal(findDuplicate(job({ source: "reed", externalId: "2", company: "The Northwind Group", title: "Data Analyst - Belfast (Hybrid)" })), id);
  // No text to compare, but the employer, role and place all match.
  assert.equal(findDuplicate(job({ source: "hscni", externalId: "3", description: "" })), id);
  // An unknown place isn't enough by itself: keep the listing and flag it.
  const vague = job({ source: "reed", externalId: "4", description: "", location: null });
  assert.equal(findDuplicate(vague), null);
  assert.deepEqual(matchingJobs({ ...vague, createdAt: new Date().toISOString() }), [{ id, match: "possible" }]);
});

test("distinct vacancies at one employer are all kept", () => {
  add({ contractType: "Permanent" });
  for (const change of [{ location: "Derry" }, { contractType: "Fixed term" }, { description: OTHER }, { title: "Lead Data Analyst" }, { company: "Southwind" }]) {
    assert.equal(findDuplicate(job(change)), null, JSON.stringify(change).slice(0, 60));
  }
  assert.ok(findDuplicate(job()));
});

test("time limits apply to similar text, but a shared reference identifies a vacancy at any age", () => {
  const id = add();
  age(id, 59);
  assert.equal(findDuplicate(job()), id);
  age(id, 61);
  assert.equal(findDuplicate(job()), null);
  assert.equal(matchingJobs({ ...job(), createdAt: new Date().toISOString() })[0]?.match, "possible");
  run("UPDATE jobs SET description = ? WHERE id = ?", OTHER + " Reference: FIN-42", id);
  age(id, 400);
  assert.equal(findDuplicate(job({ title: "Data Analyst (Ref: fin-42)" })), id);
  assert.equal(findDuplicate(job({ title: "Data Analyst (Ref: fin-43)" })), null);
});

test("an aggregator and the site it applies through are the same job, in either order", () => {
  const ats = "https://boards.greenhouse.io/northwind/jobs/7343996";
  const first = add({ source: "greenhouse", externalId: "northwind:7343996", url: ats, title: "Analyst II" });
  const reed = job({ source: "reed", externalId: "9", url: "https://www.reed.co.uk/jobs/x/51234567", applyUrl: "https://job-boards.greenhouse.io/northwind/jobs/7343996?gh_src=reed", company: "Agency", description: "" });
  assert.equal(findDuplicate(reed), first);
  assert.equal(findByUrl("https://northwind.example/careers?gh_jid=7343996")?.id, first);
  run("DELETE FROM jobs");
  const stored = insertJob(reed, meta);
  assert.equal(findByUrl(ats)?.id, stored);
  assert.equal(saveImportedJob(job({ url: ats, title: "Analyst II" })).id, stored);
  assert.equal(findDuplicate(job({ source: "adzuna", externalId: "7", applyUrl: ats, title: "Something else", company: null })), stored);
  assert.equal(findByUrl("https://job-boards.greenhouse.io/northwind/jobs/734399"), null);
  const lever = add({ url: `https://jobs.lever.co/acme/${uuid}`, company: "Acme" });
  assert.equal(findForApplicationPage(`https://jobs.lever.co/acme/${uuid}/apply`)?.id, lever);
});

test("an advert's own page wins over a job that only applies there", () => {
  const link = "https://careers.acme.example/job/4242";
  const viaLink = add({ source: "reed", externalId: "1", applyUrl: link, company: "Acme" });
  assert.equal(findByUrl(link + "?utm_source=reed")?.id, viaLink);
  const own = insertJob(job({ url: link, applyUrl: link, company: "Acme Two" }), meta);
  assert.equal(findByUrl(link)?.id, own);
});

test("a careers page shared by several vacancies doesn't merge them", () => {
  const careers = "https://acme.example/careers";
  const id = add({ source: "reed", externalId: "1", applyUrl: careers, company: "Acme" });
  assert.equal(findDuplicate(job({ source: "reed", externalId: "2", applyUrl: careers, company: "Acme", title: "Warehouse Manager" })), null);
  assert.equal(findDuplicate(job({ source: "reed", externalId: "3", applyUrl: careers, company: "Acme", description: OTHER })), null);
  assert.equal(findByUrl(careers), null);
  // Someone may have saved the page itself while it advertised another role.
  insertJob(job({ url: careers, applyUrl: careers, company: "Acme", title: "Head Chef" }), meta);
  assert.equal(findDuplicate(job({ source: "reed", externalId: "5", applyUrl: careers, company: "Acme", title: "Porter" })), null);
  // The same page is still useful evidence for one role with an unclear place.
  assert.equal(findDuplicate(job({ source: "reed", externalId: "4", applyUrl: careers, company: "Acme", description: "", location: null })), id);
});

test("numbered public-sector posts stay separate, including two captured links", () => {
  const post = (id: number, change: Partial<NormalisedJob> = {}) => job({ url: `https://jobs.hscni.net/Job/${id}/payroll-officer`, description: "", ...change });
  const first = insertJob(post(42), meta);
  assert.equal(findDuplicate(post(43)), null);
  assert.equal(findDuplicate(post(43, { source: "hscni", externalId: "43" })), null);
  assert.equal(findDuplicate(post(42, { source: "hscni", externalId: "42", title: "Renamed" })), first);
  const vacancy = (id: number) => job({ url: `https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=${id}`, company: "Council" });
  insertJob(vacancy(1), meta);
  assert.equal(findDuplicate(vacancy(2)), null);
  insertJob({ ...vacancy(3), source: "nics", externalId: "IRC100001", company: "Department" }, meta);
  assert.equal(findDuplicate(job({ company: "Department", description: ADVERT + " Reference: IRC100002" })), null);
  assert.ok(findDuplicate(job({ company: "Department", description: "Reference: IRC100001" })));
});

test("NIJobs and NIJobFinder copies are only discarded when their headings are identical", () => {
  const id = add({ url: "https://www.nijobs.com/job/108765432" });
  const finder = (change: Partial<NormalisedJob> = {}) => job({ url: "https://www.nijobfinder.co.uk/job/2061049", ...change });
  assert.equal(findDuplicate(finder({ title: "Data Analyst – Belfast (Hybrid)" })), null);
  assert.equal(findDuplicate(finder({ title: "Data Analyst – Belfast (Hybrid)", description: ADVERT + " Ref: 77" })), null);
  assert.equal(findDuplicate(finder()), id);
  const other = insertJob(finder({ title: "Data Analyst – Belfast (Hybrid)" }), meta);
  assert.deepEqual(duplicatesOf(getJob(id)!)?.extras.concat(duplicatesOf(getJob(id)!)!.keep).map(c => c.id).sort(), [id, other].sort());
});

test("pasted adverts without a link are matched, but recruiter calls stay separate", () => {
  const pasted = job({ url: null, applyUrl: null });
  const first = saveImportedJob(pasted);
  assert.deepEqual(saveImportedJob({ ...pasted, title: "Data Analyst (Hybrid)", company: "Northwind Ltd" }), { id: first.id, duplicate: true });
  assert.equal(saveImportedJob({ ...pasted, description: OTHER }).duplicate, false);
  const call = { source: "recruiter", externalId: null, url: null, title: "Recruiter call", company: "Agency", location: null, remote: "unknown" as const, description: "" };
  assert.notEqual(saveImportedJob(call).id, saveImportedJob(call).id);
  // An unknown employer needs matching text.
  const anonymous = saveImportedJob({ ...pasted, company: null, title: "Reporting Analyst" });
  assert.equal(saveImportedJob({ ...pasted, company: null, title: "Reporting Analyst" }).id, anonymous.id);
  assert.equal(saveImportedJob({ ...pasted, company: null, title: "Reporting Analyst", description: "Call us." }).duplicate, false);
});

test("a match returns the stored job without changing its assessment, triage or history", () => {
  const id = add({}, "saved");
  saveMatch(id, { score: 91, verdict: "excellent" } as never, "mock", false, "basis");
  setStatus(id, "applied");
  const read = () => JSON.stringify([get("SELECT * FROM jobs WHERE id = ?", id), getApplication(id)]);
  const before = read();
  assert.deepEqual(saveImportedJob(job({ title: "Data Analyst – Belfast", description: ADVERT + " Now with more detail." })), { id, duplicate: true });
  assert.equal(read(), before);
});

test("a tracked snippet holds the full advert on a direct-application board, but boilerplate doesn't", () => {
  const tracked = add({ source: "adzuna", externalId: "1", description: ADVERT.slice(0, 330), descriptionTruncated: true });
  setStatus(tracked, "applied");
  const direct = getJob(add({ url: "https://www.nijobs.com/job/108765432" }))!;
  assert.equal(possibleDuplicateId(direct), tracked);
  updateJobDetails(tracked, { description: "We are an equal opportunities employer." });
  assert.equal(possibleDuplicateId(direct), null);
});

test("groups suggest the copy with your work, then the fullest and best assessed advert", () => {
  const snippet = add({ source: "adzuna", externalId: "1", description: ADVERT.slice(0, 330), descriptionTruncated: true }, "new", 95);
  const full = add({ source: "reed", externalId: "2" });
  const best = () => { const [g] = duplicateGroups(); return [g!.keep.id, g!.reason]; };
  assert.deepEqual(best(), [full, "Has the full advert"]);
  const assessed = add({ source: "greenhouse", externalId: "3" });
  saveMatch(assessed, { score: 40, verdict: "long_shot" } as never, "mock", false);
  assert.deepEqual(best(), [assessed, "Fit has been assessed"]);
  createDocument(snippet, masterCv(emptyCv(), emptyProfile()), null);
  assert.deepEqual(best(), [snippet, "Has documents you’ve drafted"]);
  setStatus(full, "preparing");
  assert.deepEqual(best(), [full, "You’re tracking this application"]);
  assert.equal(duplicateGroups().length, 1);
  assert.equal(duplicateGroups()[0]!.uncertain, false);
  assert.deepEqual(duplicatesOf(getJob(snippet)!)?.keep.id, full);
});

test("a vague listing can't join two vacancies that are known to be different", () => {
  const vague = add({ description: "", source: "adzuna", externalId: "1", descriptionTruncated: true });
  const one = add({ description: ADVERT + " Ref: 1" });
  const two = add({ description: ADVERT + " Ref: 2" });
  // Even as the copy to keep, it can only be paired with one of them.
  setStatus(vague, "preparing");
  const [group, ...rest] = duplicateGroups();
  assert.equal(rest.length, 0);
  assert.equal(group!.keep.id, vague);
  assert.equal(group!.extras.length, 1);
  // Both are still shown from the vague listing itself, where each is dismissed individually.
  assert.deepEqual(duplicatesOf(getJob(vague)!)!.extras.concat(duplicatesOf(getJob(vague)!)!.keep).map(c => c.id).sort(), [vague, one, two].sort());
});

test("dismissed, out-of-area and fully tracked copies need no review", () => {
  add();
  const extra = add();
  assert.equal(duplicateGroups().length, 1);
  assert.equal(changeCopies([{ id: extra, from: "new", to: "dismissed", updatedAt: getJob(extra)!.updatedAt }])?.title, "Data Analyst");
  assert.equal(duplicateGroups().length, 0);
  insertJob(job(), { ...meta, locationOk: false });
  assert.equal(duplicateGroups().length, 0);
  run("DELETE FROM jobs");
  for (const id of [add(), add()]) setStatus(id, "applied");
  assert.equal(duplicateGroups().length, 0);
  // A dismissed copy is still remembered, so a later fetch doesn't bring it back.
  run("DELETE FROM jobs");
  const gone = add({}, "dismissed");
  assert.equal(findDuplicate(job()), gone);
});

test("dismissing extras is all or nothing, keeps tracked and sent copies, and can be undone", () => {
  const change = (id: string) => ({ id, from: getJob(id)!.triage, to: "dismissed" as const, updatedAt: getJob(id)!.updatedAt });
  const [keep, one, two] = [add(), add({}, "saved"), add()] as [string, string, string];
  const stranger = add({ company: "Southwind" });
  const triage = () => [keep, one, two].map(id => getJob(id)!.triage);
  assert.equal(changeCopies([change(one), change(stranger)], keep), null, "an unrelated job");
  assert.equal(changeCopies([change(keep)], keep), null, "the copy to keep");
  assert.equal(changeCopies([change(one), { ...change(two), updatedAt: "2020-01-01" }], keep), null, "a stale page");
  assert.deepEqual(triage(), ["new", "saved", "new"]);

  const result = changeCopies([change(one), change(two)], keep)!;
  assert.deepEqual(triage(), ["new", "dismissed", "dismissed"]);
  assert.equal(jobCounts().dismissed, 2);
  run("UPDATE jobs SET updated_at = '2030-01-01T00:00:00Z' WHERE id = ?", two);
  assert.equal(changeCopies(result.undo), null, "a copy that changed after dismissal");
  assert.deepEqual(triage(), ["new", "dismissed", "dismissed"]);
  run("UPDATE jobs SET updated_at = ? WHERE id = ?", result.undo[1]!.updatedAt, two);
  assert.ok(changeCopies(result.undo));
  assert.deepEqual(triage(), ["new", "saved", "new"]);

  // Tracking a saved job leaves updated_at alone, so the application itself has to be checked.
  const stale = change(one);
  setStatus(one, "applied");
  assert.equal(getJob(one)!.updatedAt, stale.updatedAt);
  assert.equal(changeCopies([stale]), null);
  run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, started_at, updated_at)
    VALUES ('a', ?, '108765432', 'b', 'r', 'x', 'unknown', '2026-01-01', '2026-01-01')`, two);
  assert.equal(changeCopies([change(two)]), null);
  const [group] = duplicateGroups();
  assert.deepEqual([group!.keep, ...group!.extras].filter(c => c.held).map(c => c.id).sort(), [one, two].sort());
  assert.deepEqual(dismissible(group!.extras).map(c => c.id), [keep]);
  assert.equal(getApplication(one)?.status, "applied");
});

test("migration 10 updates stored fingerprints without touching the jobs", () => {
  const id = add({ company: "The Northwind Group (NI) Ltd" }, "saved");
  const before = getJob(id);
  run("UPDATE jobs SET fingerprint = 'northwind|data analyst old' WHERE id = ?", id);
  run("UPDATE schema_version SET version = 9");
  db().close();
  (globalThis as { __jobsDb?: unknown }).__jobsDb = undefined;
  assert.equal(get<{ fingerprint: string }>("SELECT fingerprint FROM jobs WHERE id = ?", id)?.fingerprint, "northwind|data analyst");
  assert.deepEqual(getJob(id), before);
  assert.equal(findDuplicate(job()), id);
});
