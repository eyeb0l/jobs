import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import type { AutoApplyRule } from "../../src/lib/settings";
import { emptyCv, emptyProfile, type NormalisedJob } from "../../src/lib/types";

const dir = mkdtempSync(path.join(os.tmpdir(), "jobs-auto-apply-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
process.env.JOBS_AUTO_APPLY_FIXTURE = "1";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
const { db, get, run } = await import("../../src/lib/db");
const { createApiToken, setTokenAutofill } = await import("../../src/lib/api-tokens");
const { getApplication, setStatus } = await import("../../src/lib/applications");
const { submittedDocuments } = await import("../../src/lib/submissions");
const { getConfig, saveConfig, setSecret, AutoApplySchema } = await import("../../src/lib/settings");
const { saveProfile, saveCv, getProfile } = await import("../../src/lib/profile");
const { JOB_TEXT_LIMIT } = await import("../../src/lib/ai/prompts");
const { sha256 } = await import("../../src/lib/crypto");
const { DESCRIPTION_LIMIT, documentPolicyFor, deleteJob, findByUrl, findDuplicate, getJob, insertJob, saveMatch, setTriage, updateJobDetails } = await import("../../src/lib/jobs");
const { canonicalJobUrl, directListing, niJobsListing } = await import("../../src/lib/job-url");
const { jobFromJsonLd } = await import("../../src/lib/import");
const { assessJob } = await import("../../src/lib/matching/assess");
const { getDocument, listDocuments, updateDocument, deleteDocument } = await import("../../src/lib/documents");
const { advertDocuments } = await import("../../src/lib/matching/documents");
const { candidateFor, inputs } = await import("../../src/lib/auto-apply/eligibility");
const { submissionHistory } = await import("../../src/lib/auto-apply/duplicates");
const { documentHash, applicationAnswers, beginEditing, canAttach, changeRule, continueApplication, currentAttempt, confirmSubmission, expireAttempts, formChecked, grantSubmit, nextTask, retryCheck, stopAttempt, usedToday, recentAttempts, queuePreview } = await import("../../src/lib/auto-apply/queue");
const { collectDocuments, prepareDocuments } = await import("../../src/lib/auto-apply/documents");

// This disposable WAL database tests transactions and clean reopens, not power loss.
db().exec("PRAGMA synchronous = NORMAL");

const browser = createApiToken("Home", { autofill: true }).id;
const other = createApiToken("Other", { autofill: true }).id;
const listing = "108765432";
const url = "https://www.nijobs.com/job/data-analyst/north-quay-job" + listing;
const advert = "North Quay wants a Data Analyst to build SQL reports in Belfast. Experience preparing weekly reports is desirable.";
const form = { field: "optional", cv: "docx", letter: "text" } as const;
const finder = "https://www.nijobfinder.co.uk/job/2061049/data-analyst/";
const finderForm = { ...form, field: "required" } as const;

beforeEach(() => {
  db().exec("DELETE FROM jobs; DELETE FROM auto_apply_attempts; DELETE FROM settings; DELETE FROM ai_usage;");
  setTokenAutofill(browser, true);
  saveProfile({ ...emptyProfile(), fullName: "Alex Example", email: "alex@example.com", targetTitles: ["Data Analyst"] });
  saveCv({ ...emptyCv(), headline: "Data Analyst", summary: "I write SQL reports.", skills: [{ id: "skill", name: "SQL", category: "" }] });
});
after(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

function configure(mode: AutoApplyRule["mode"] = "send", extra: Partial<AutoApplyRule> = {}) {
  changeRule({ ...getConfig().autoApply, mode, browserId: browser, ...extra });
}

async function save(link = url, description = advert, details: Partial<NormalisedJob> = {}) {
  const id = insertJob({ source: "manual", title: "Data Analyst", externalId: null, company: "North Quay", url: link,
    location: "Belfast", remote: "onsite", description, ...details }, { triage: "saved", locationOk: true, filterReason: null, prescore: 99, coverLetterRequested: null });
  assert.equal((await assessJob(id)).ok, true);
  return id;
}

function claim() {
  const result = nextTask(browser);
  assert.ok(result?.task, JSON.stringify(result));
  return result.task;
}
async function editing(needsLetter = false) {
  const task = claim();
  assert.equal(formChecked(browser, task.id, needsLetter ? "required" : "optional"), "writing");
  await prepareDocuments(browser, task.id);
  assert.equal(currentAttempt(listing)?.state, "ready", JSON.stringify(currentAttempt(listing)));
  assert.equal(claim().ready, true, "a restarted worker can collect a completed draft");
  assert.equal(beginEditing(other, task.id, "optional"), null);
  assert.equal(await collectDocuments(browser, task.id, form), null);
  assert.equal(beginEditing(browser, task.id, needsLetter ? "required" : "optional")?.name, "Alex Example");
  assert.equal(beginEditing(browser, task.id, needsLetter ? "required" : "optional"), null);
  assert.equal(currentAttempt(listing)?.state, "editing");
  return task.id;
}

test("NIJobs recognises only HTTPS vacancy URLs and visits a clean www URL", () => {
  const publicListing = "https://www.nijobs.com/job/customer-support-admin-temp/honeycomb-jobs-limited-job108368171";
  assert.deepEqual(niJobsListing(publicListing), { url: publicListing, listing: "108368171" });
  assert.deepEqual(niJobsListing(url.replace("www.", "") + "?returnUrl=https://elsewhere.test#apply"), { url, listing });
  for (const bad of ["https://nijobs.com.evil.test", "http://www.nijobs.com", "https://www.nijobs.com:444", "https://user@www.nijobs.com",
    "https://nijobs.com@careers.test", "https://accounts.nijobs.com"]) assert.equal(niJobsListing(bad + new URL(url).pathname), null);
  for (const bad of [null, "", url + "/apply", url.replace("/job/", "/jobs/"), url.replace("-job", "-job%2F"), "https://www.nijobs.com/redirect"]) assert.equal(niJobsListing(bad), null);
});

test("NIJobs partner links are cleaned and stay bound to the advertised number", () => {
  const short = "https://www.nijobs.com/job/108459320";
  const partner = short + "?cid=Partner_Adzuna___1_adz_9999-none";
  assert.deepEqual(niJobsListing(partner), { listing: "108459320", url: short });
  assert.equal(canonicalJobUrl(partner), short);
  assert.equal(canonicalJobUrl("https://other.example/job/108459320?cid=42"), "https://other.example/job/108459320?cid=42");
  for (const invalid of ["108459320/apply", "108459320?jobId=234567890", "108459320?listing_id=0", "108459320x",
    "123", "0108459320", "1084593200000", "108459320%2Fapply", "slug/108459320"]) {
    assert.equal(niJobsListing("https://www.nijobs.com/job/" + invalid), null);
  }
});

test("NIJobFinder cleans tracking links, rejects ambiguous destinations and keeps listing numbers site-specific", () => {
  const tracked = finder.replace("www.", "") + "?TrackID=2310&pcid=example#application-form";
  const target = directListing(tracked);
  assert.equal(target?.site, "NIJobFinder");
  assert.equal(target?.url, finder);
  assert.equal(canonicalJobUrl(tracked), finder);
  assert.equal(directListing("https://www.nijobfinder.co.uk/job/2061049")?.listing, target?.listing);
  assert.notEqual(directListing("https://www.nijobs.com/job/2061049")?.listing, target?.listing);
  for (const bad of ["https://nijobfinder.co.uk.fake.test", "http://www.nijobfinder.co.uk", "https://www.nijobfinder.co.uk:444",
    "https://user@www.nijobfinder.co.uk", "https://employers.nijobfinder.co.uk"]) {
    assert.equal(directListing(bad + new URL(finder).pathname), null);
  }
  for (const bad of ["2061049/x/apply", "2061049?jobId=2061050", "2061049?listing_id=0", "2061049x", "123",
    "02061049", "2061049/%2Fapply", "2061049?returnUrl=https://elsewhere.test", "2061049?utm_source=https%3A%2F%2Fexample.test",
    "2061049?ref=%2F%2Fexample.test", "2061049?utm_redirect=elsewhere"]) {
    const raw = "https://www.nijobfinder.co.uk/job/" + bad;
    assert.equal(directListing(raw), null);
    assert.equal(directListing(canonicalJobUrl(raw)), null, bad);
  }
});

test("an old NIJobs rule or worker never claims NIJobFinder, and switching sites revokes pending work", async () => {
  const id = await save(finder + "?TrackID=2310&pcid=example");
  assert.equal(findByUrl(finder)?.id, id);
  assert.equal(findByUrl(finder.replace("data-analyst/", ""))?.id, id);
  assert.equal(findByUrl("https://www.nijobs.com/job/2061049"), null);
  assert.deepEqual(AutoApplySchema.parse({ mode: "send", browserId: browser }).sites, ["NIJobs"]);
  assert.throws(() => configure("send", { sites: [] }));
  assert.equal(AutoApplySchema.safeParse({ sites: ["Other"] }).success, false);
  configure();
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  configure("send", { sites: ["NIJobFinder"] });
  assert.ok(!nextTask(browser)?.task);
  assert.ok(!nextTask(other, ["NIJobFinder"]));
  const task = nextTask(browser, ["NIJobFinder"])!.task!;
  assert.equal(task.url, finder);
  assert.equal(task.site, "NIJobFinder");
  assert.equal(continueApplication(browser, task.id, false).allowed, false);
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork"]), null);
  assert.equal(formChecked(browser, task.id, "required"), "writing");
  await prepareDocuments(browser, task.id);
  assert.ok(!nextTask(browser)?.task);
  assert.equal(nextTask(browser, ["NIJobFinder"])?.task?.ready, true);
  configure("send", { sites: ["NIJobs"] });
  assert.equal(beginEditing(browser, task.id, "required"), null);
  assert.equal(currentAttempt(task.listing)?.state, "review");
  assert.equal(retryCheck(task.id, getConfig().autoApply.revision), false);
});

test("both boards share a fit-ordered queue, constrained by the browser's site permissions", async () => {
  const high = await save(finder);
  const low = await save("https://www.nijobs.com/job/2061049");
  for (const [id, score] of [[high, 95], [low, 90]] as const) {
    const j = getJob(id)!;
    saveMatch(j, { ...j.match!, score }, j.matchModel!, j.matchBasis);
  }
  configure("check", { sites: ["NIJobs", "NIJobFinder"] });
  run("UPDATE jobs SET apply_url = ? WHERE id = ?", getJob(low)!.url, high);
  assert.equal(candidateFor(high, inputs())?.reason, "Separate or external application link.");
  run("UPDATE jobs SET apply_url = url WHERE id = ?", high);
  assert.deepEqual([...queuePreview(inputs())].filter(c => c.waiting).map(c => c.site), ["NIJobFinder", "NIJobs"]);
  const first = nextTask(browser, ["NIJobs", "NIJobFinder"])!.task!;
  assert.equal(first.site, "NIJobFinder");
  assert.ok(!nextTask(browser, ["NIJobs"])?.task);
  assert.equal(formChecked(browser, first.id, "required"), "checked");
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  assert.equal(claim().site, "NIJobs");
});

test("sponsorship affects eligibility separately from the documents an employer requests", async () => {
  configure("check");
  const reason = async (rightToWork: "sponsorship" | "visa" | "unspecified", offer: string) => {
    db().exec("DELETE FROM jobs");
    saveProfile({ ...getProfile(), rightToWork });
    const job = await save(url, advert + " " + offer);
    const candidate = candidateFor(job, inputs())!;
    assert.equal(candidate.documents.packets, "either", offer);
    return candidate.reason;
  };
  const denial = "We cannot offer visa sponsorship or support visa applications for this position.";
  for (const notice of [
    denial, "We won't sponsor visa applications.", "Visa sponsorship is not available.",
    "We can't sponsor visas.", "This role is not eligible for visa sponsorship.",
    "We are unable to sponsor this position.", "We are not licensed to sponsor work visas.",
    "Candidates must be eligible to work in the UK without sponsorship.", "Full time • No visa sponsorship.",
  ]) {
    assert.match((await reason("sponsorship", notice)) ?? "", /Check visa sponsorship/, notice);
    assert.ok(!nextTask(browser)?.task);
    assert.equal(await reason("visa", notice), null);
  }
  assert.equal(await reason("unspecified", denial), null);
  assert.equal(await reason("sponsorship", "We can offer visa sponsorship and support visa applications."), null);
  assert.equal(await reason("sponsorship", "We can sponsor visas. No sponsorship fees."), null);
  assert.equal(await reason("sponsorship", "We do not require you to work in the UK without sponsorship."), null);
  assert.equal(await reason("sponsorship", "We can offer visa sponsorship. " + denial), await reason("sponsorship", denial));
});

test("a job that refuses relocation help someone requires is left for them", async () => {
  const moving = { ...getProfile(), relocation: "open" as const, relocationLocations: ["Edinburgh"] };
  const reason = async (relocationSupport: "required" | "preferred", location: string, line: string) => {
    db().exec("DELETE FROM jobs");
    saveProfile({ ...moving, relocationSupport });
    return candidateFor(await save(url, `${advert} ${line}`, { location }), inputs())!.reason;
  };
  configure("check");
  const refusal = "We cannot offer relocation support.";
  assert.equal(await reason("required", "Edinburgh", refusal), "Refuses the relocation help you need.");
  for (const line of ["Relocation is not provided.", "No relocation available.", "Relocation will not be funded.", "Relocation expenses must be paid by you.",
    "We cannot provide financial assistance to relocate.", "We are unable to help you relocate.", "We do not offer support to relocate."]) {
    assert.equal(await reason("required", "Edinburgh", line), "Refuses the relocation help you need.", line);
    assert.equal(await reason("required", "Edinburgh", `We offer a relocation package to directors. ${line}`), "Refuses the relocation help you need.", line);
  }
  assert.equal(await reason("required", "Edinburgh", "You must already live in Scotland. Relocation is not possible."), null, "having to live nearby isn't about who pays");
  assert.equal(await reason("preferred", "Edinburgh", refusal), null);
  assert.equal(await reason("required", "Edinburgh", "A relocation package is available."), null);
  assert.equal(await reason("required", "Belfast", refusal), null, "no move, so no help needed");
});

test("revoked access holds a ready packet without blocking the other site, while a one-off filter preserves it", async () => {
  await save(finder);
  configure("send", { sites: ["NIJobs", "NIJobFinder"] });
  const first = nextTask(browser, ["NIJobFinder"])!.task!;
  assert.equal(formChecked(browser, first.id, "required"), "writing");
  await prepareDocuments(browser, first.id);
  await save(url);
  assert.equal(nextTask(browser, ["NIJobs", "NIJobFinder"], "NIJobs")?.message, "An application is in progress.");
  assert.equal(nextTask(browser, ["NIJobs", "NIJobFinder"])?.task?.id, first.id);
  assert.equal(currentAttempt(first.listing)?.state, "ready");
  const next = nextTask(browser, ["NIJobs"]);
  assert.equal(next?.task?.site, "NIJobs");
  assert.equal(currentAttempt(first.listing)?.state, "review");
  assert.match(currentAttempt(first.listing)!.reason!, /access.*NIJobFinder/);
  assert.equal(beginEditing(browser, first.id, "required"), null);
});

test("a tracker entry from another source can point to the same NIJobFinder application", async () => {
  const tracked = await save("https://other.example/vacancy/123");
  updateJobDetails(tracked, { applyUrl: "https://nijobfinder.co.uk/job/2061049?TrackID=42" });
  setStatus(tracked, "applied");
  const saved = await save(finder);
  configure("send", { sites: ["NIJobFinder"] });
  assert.equal(candidateFor(saved, inputs())?.reason, "Already in Applications.");
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
});

const duplicateReason = /possible duplicate.*review/i;
const otherDuties = "Analyse clinical trial data in Belfast using SQL. Develop statistical models and work with the research team on regulatory filings.";
const duties = advert + " Work with the finance team to reconcile payments, maintain branch dashboards and explain variances to managers.";

test("cross-board variants escape capture but need review before a claim, even with only the second site selected", async () => {
  const text = duties.replace("North Quay", "O’Neill & Sons");
  const tracked = await save(url, text, { company: "O’Neill & Sons (NI) Ltd" });
  setStatus(tracked, "applied");
  const variant = { ...getJob(tracked)!, company: "O'Neill and Sons Limited", title: "Data Analyst – Belfast (Hybrid)",
    location: "Belfast, Northern Ireland", url: finder, applyUrl: finder };
  assert.equal(findDuplicate(variant), null);
  const id = await save(finder, "New opportunity! " + text.replace("weekly", "monthly") + " Apply today.",
    { company: variant.company, title: variant.title, location: variant.location });
  configure("check", { sites: ["NIJobFinder"] });
  const [preview] = [...queuePreview(inputs())];
  assert.equal(preview!.job.id, id);
  assert.match(preview!.reason!, duplicateReason);
  assert.equal(preview!.duplicateId, tracked);
  assert.equal(preview!.canSend, false);
  assert.equal(preview!.waiting, false);
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  assert.equal(recentAttempts().length, 0);
  assert.equal(usedToday(), 0);
  assert.equal(getApplication(id), null);
  assert.equal(listDocuments(id).length, 0);
});

test("an older advert and an application from another source still protect a repost outside the capture window", async () => {
  const tracked = await save("https://other.example/123", duties);
  run("UPDATE jobs SET created_at = '2020-01-01' WHERE id = ?", tracked);
  setStatus(tracked, "preparing");
  assert.equal(findDuplicate({ ...getJob(tracked)!, url, applyUrl: url }), null);
  const id = await save(url, duties.toUpperCase().replaceAll(" ", " • "));
  configure("check");
  assert.match(candidateFor(id, inputs())!.reason!, duplicateReason);
  assert.ok(!nextTask(browser)?.task);
});

test("different roles, locations, references, employers and descriptions remain independent", async () => {
  const id = await save(finder, duties + " Job reference: DA-1234", { contractType: "Permanent" });
  const tracked = await save("https://www.nijobs.com/job/2061049", duties + " Job reference: DA-1234");
  setStatus(tracked, "applied");
  configure("check", { sites: ["NIJobFinder"] });
  const original = getJob(tracked)!;
  for (const change of [
    { title: "Senior Data Analyst" }, { title: "Data Engineer" }, { title: "UK Data Analyst – Belfast" },
    { location: "Lisburn" }, { company: "South Quay" },
    { contractType: "Temporary" }, { description: duties + " Job reference: DA-5678" },
    { description: otherDuties },
    { description: "Apply today." }, { company: null },
  ]) {
    updateJobDetails(tracked, { ...original, ...change });
    assert.equal(candidateFor(id, inputs())!.reason, null, JSON.stringify(change));
  }
  updateJobDetails(tracked, original);
  assert.match(candidateFor(id, inputs())!.reason!, duplicateReason);
});

test("only a possible submission or tracked vacancy holds the other board, including lost receipts", async () => {
  await save(url);
  const second = await save(finder, advert, { title: "Data Analyst (Hybrid)" });
  configure("check", { sites: ["NIJobs", "NIJobFinder"] });
  const first = claim();
  assert.equal(formChecked(browser, first.id, "optional"), "checked");
  assert.equal(candidateFor(second, inputs())!.reason, null);
  configure("send");
  const id = await editing();
  assert.ok(await collectDocuments(browser, id, form));
  assert.ok(grantSubmit(browser, id));
  assert.match(candidateFor(second, inputs())!.reason!, duplicateReason);
  stopAttempt(browser, id, "interrupted");
  assert.equal(currentAttempt(listing)?.state, "unknown");
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  assert.equal(getApplication(second), null);
  assert.equal(usedToday(), 1);
  assert.ok(confirmSubmission(id));
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  run("DELETE FROM applications"); // The sent attempt also protects the other board independently.
  assert.match(candidateFor(second, inputs())!.reason!, duplicateReason);
});

test("changing the board on the original job cannot escape an uncertain submission", async () => {
  const job = await save();
  configure("send", { sites: ["NIJobs", "NIJobFinder"] });
  const id = await editing();
  assert.ok(await collectDocuments(browser, id, form));
  assert.ok(grantSubmit(browser, id));
  stopAttempt(browser, id, "interrupted");
  updateJobDetails(job, { url: finder });
  assert.ok((await assessJob(job)).ok);
  assert.match(candidateFor(job, inputs())!.reason!, duplicateReason);
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  assert.equal(currentAttempt(listing)?.state, "unknown");
});

test("an explicit vacancy reference can corroborate a rewritten advert, while conflicting hours or grades keep it separate", async () => {
  const tracked = await save(finder, "Vacancy reference: FIN-4242. Create reports for finance.", {
    title: "Data Analyst (Permanent)", location: "Belfast, County Antrim", contractType: "Full time",
  });
  setStatus(tracked, "applied");
  const job = await save(url, duties + " Ref: fin-4242", { title: "Data Analyst – Belfast", contractType: "FULL_TIME" });
  assert.match(candidateFor(job, inputs())!.reason!, duplicateReason);
  updateJobDetails(tracked, { contractType: "Part-time" });
  assert.equal(candidateFor(job, inputs())!.reason, null);
  updateJobDetails(tracked, { contractType: "Full time", title: "Data Analyst – Grade 6" });
  assert.equal(candidateFor(job, inputs())!.reason, null);
});

test("a full location in the title still holds a fresh claim against a shorter matching location", async () => {
  const tracked = await save(url);
  setStatus(tracked, "applied");
  const copy = await save(finder, advert, { title: "Data Analyst – Belfast, County Antrim", location: "Belfast, County Antrim" });
  configure("check", { sites: ["NIJobFinder"] });
  assert.equal(candidateFor(copy, inputs())!.duplicateId, tracked);
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
});

for (const [one, two] of [["2026_FIN_01", "2026_FIN_02"], ["1", "2"], ["2026.001", "2026.002"]]) {
  test(`labelled reference ${one} distinguishes a separate vacancy and survives rewritten duties`, async () => {
    const tracked = await save(finder, duties + " Job reference: " + two);
    setStatus(tracked, "applied");
    const job = await save(url, duties + " Job reference: " + one);
    configure("check");
    assert.equal(claim().listing, listing);
    updateJobDetails(tracked, { description: otherDuties + " Ref: " + one });
    assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
  });
}

test("dotted references distinguish unrelated duties and match across titles and sentence endings", async () => {
  const tracked = await save(finder, otherDuties + " Job reference: 2026.002");
  setStatus(tracked, "applied");
  const job = await save(url, duties + " Job reference: 2026.001.");
  configure("check");
  assert.equal(claim().listing, listing);
  updateJobDetails(tracked, { title: "Data Analyst (Ref: 2026.001)", description: otherDuties });
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
});

test("abbreviated references distinguish different IDs and corroborate a rewritten advert", async () => {
  const tracked = await save(finder, duties + " Ref. 2");
  setStatus(tracked, "applied");
  const job = await save(url, duties + " Job reference: 1");
  configure("check");
  assert.equal(claim().listing, listing);
  updateJobDetails(tracked, { description: otherDuties + " Ref. 1" });
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
});

function employment(...employmentType: string[]) {
  const posting = { "@type": "JobPosting", title: "Data Analyst", employmentType };
  return jobFromJsonLd([JSON.stringify(posting)], url)!.contractType;
}

test("the order of imported hours options does not change the vacancy", async () => {
  const tracked = await save(finder, duties, { contractType: employment("FULL_TIME", "PART_TIME") });
  setStatus(tracked, "applied");
  const job = await save(url, duties, { contractType: employment("PART_TIME", "FULL_TIME") });
  configure("check");
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
  assert.ok(!nextTask(browser)?.task);
});

test("a contractor and permanent post sharing the same template remain independent", async () => {
  const tracked = await save(finder, duties, { contractType: employment("FULL_TIME", "PERMANENT") });
  setStatus(tracked, "applied");
  await save(url, duties, { contractType: employment("FULL_TIME", "CONTRACTOR") });
  configure("check");
  assert.equal(claim().listing, listing);
});

for (const title of ["Data Analyst (Contractor)", "Data Analyst – Contractor – Belfast", "Data Analyst – Contractor- Belfast"]) {
  test(`the annotation in ${title} cannot bypass the grant or a new claim`, async () => {
    const job = await save(url, duties, { contractType: employment("CONTRACTOR") });
    const otherBoard = await save(finder, duties, { title });
    configure();
    const id = await editing();
    assert.ok(await collectDocuments(browser, id, form));
    setStatus(otherBoard, "applied");
    assert.equal(grantSubmit(browser, id), false);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.equal(candidateFor(job, inputs())!.duplicateId, otherBoard);
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
    assert.ok(!nextTask(browser)?.task);
  });
}

for (const [title, variant] of [["Data Analyst £35k", "Data Analyst 35k"], ["Data Analyst 35,000", "Data Analyst – £35,000"], ["Data Analyst Contract", "Contract Data Analyst"]] as const) {
  test(`${title} still holds ${variant} at the queue and the submission grant`, async () => {
    const text = duties + " Job reference: CQ-1001";
    const job = await save(url, text, { title });
    const otherBoard = await save(finder, otherDuties + " Ref: CQ-1001", { title: variant });
    configure();
    const id = await editing();
    assert.ok(await collectDocuments(browser, id, form));
    assert.equal(candidateFor(job, inputs())!.duplicateId ?? null, null);
    setStatus(otherBoard, "applied");
    assert.equal(grantSubmit(browser, id), false);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.equal(candidateFor(job, inputs())!.duplicateId, otherBoard);
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
    assert.ok(!nextTask(browser)?.task);
  });
}

// Boards run words together when they drop a line break or an element.
for (const [difference, one, two] of [
  ["employers", { company: "CaféNI" }, { company: "Café NI" }],
  ["employers with a suffix", { company: "Café Ltd" }, { company: "The CaféNI Group" }],
  ["titles", { title: "Data Analyst, CaféRemote" }, { title: "Data Analyst, Café Remote" }],
  ["locations", { location: "Belfast, CaféNI" }, { location: "Belfast, Café NI" }],
] as const) {
  for (const [mine, theirs] of [[one, two], [two, one]]) {
    test(`${difference} written ${Object.values(mine)[0]} and ${Object.values(theirs)[0]} still hold at the queue and the submission grant`, async () => {
      const job = await save(url, duties, mine);
      const otherBoard = await save(finder, duties, theirs);
      configure();
      const id = await editing();
      assert.ok(await collectDocuments(browser, id, form));
      assert.equal(candidateFor(job, inputs())!.duplicateId ?? null, null);
      setStatus(otherBoard, "applied");
      assert.equal(grantSubmit(browser, id), false);
      assert.equal(currentAttempt(listing)?.state, "review");
      assert.equal(candidateFor(job, inputs())!.duplicateId, otherBoard);
      assert.ok(retryCheck(id, getConfig().autoApply.revision));
      assert.ok(!nextTask(browser)?.task);
    });
  }
}

test("an employer is found with or without its accents", async () => {
  const older = await save(finder, duties, { company: "Café Quay Ltd" });
  const newer = await save("https://www.nijobfinder.co.uk/job/2061050/data-analyst/", duties, { company: "Cafe Quay" });
  run("UPDATE jobs SET created_at = '2020-01-01T00:00:00Z' WHERE id = ?", older);
  for (const id of [older, newer]) setStatus(id, "applied");
  assert.deepEqual(submissionHistory().get("cafequay")?.map(other => other.id), [newer, older]);
  assert.deepEqual(submissionHistory().get("caféquay")?.map(other => other.id), [older]);
  const job = await save(url, duties, { company: "Café Quay" });
  configure("check");
  assert.equal(candidateFor(job, inputs())!.duplicateId, newer);
  updateJobDetails(newer, { title: "Head Chef" });
  assert.equal(candidateFor(job, inputs())!.duplicateId, older);
  updateJobDetails(older, { title: "Head Chef" });
  assert.equal(candidateFor(job, inputs())!.duplicateId ?? null, null);
});

test("an advert numbered with emoji still holds the same advert numbered plainly", async () => {
  const lines = ["Build weekly dashboards for branch managers", "Reconcile supplier payments against purchase orders", "Write SQL against our warehouse",
    "Check source data for errors", "Present findings to senior colleagues"];
  const tracked = await save(finder, lines.map((line, i) => `${i + 1}. ${line}`).join("\n"));
  setStatus(tracked, "applied");
  const job = await save(url, lines.map((line, i) => `${i + 1}\uFE0F\u20E3${line}`).join("\n"));
  configure("check");
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
});

test("a post labelled Contract is separate from a permanent one", async () => {
  const tracked = await save(finder, duties, { title: "Data Analyst – Permanent" });
  setStatus(tracked, "applied");
  const job = await save(url, duties, { title: "Data Analyst – Contract" });
  configure("check");
  assert.equal(candidateFor(job, inputs())!.reason, null);
  // Without the conflict, the label alone doesn't hide a copy.
  updateJobDetails(tracked, { title: "Data Analyst" });
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
  // Only the contract field differs. The original rule held this, so it still does.
  updateJobDetails(tracked, { contractType: "permanent" });
  updateJobDetails(job, { title: "Data Analyst", contractType: "contract" });
  assert.ok((await assessJob(job)).ok);
  assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
});

for (const [title, variant] of [
  ["Contractor – Belfast", "Contractor"],
  ["Contractor", "Belfast – Contractor – Full Time"],
  ["Facilities Contractor-Liaison Officer", "Facilities – Contractor-Liaison Officer"],
] as const) {
  test(`Contractor as part of the role survives title cleanup in ${title} and ${variant}`, async () => {
    saveProfile({ ...getProfile(), targetTitles: [title] });
    const text = duties.replace("Data Analyst", title) + " Job reference: CQ-1001";
    const tracked = await save(finder, text, { title: variant, contractType: "contractor" });
    const job = await save(url, text, { title, contractType: "contractor" });
    configure();
    const id = await editing();
    assert.ok(await collectDocuments(browser, id, form));
    setStatus(tracked, "applied");
    assert.equal(grantSubmit(browser, id), false);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.equal(candidateFor(job, inputs())!.duplicateId, tracked);
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
    assert.ok(!nextTask(browser)?.task);
  });
}

test("Contractor Support Officer is a different role from Support Officer", async () => {
  saveProfile({ ...getProfile(), targetTitles: ["Support Officer"] });
  const tracked = await save(finder, duties, { title: "Contractor Support Officer", contractType: "permanent" });
  setStatus(tracked, "applied");
  await save(url, duties, { title: "Support Officer", contractType: "permanent" });
  configure("check");
  assert.equal(claim().listing, listing);
});

for (const [suffix, location] of [
  ["Belfast, County Antrim", "Belfast, County Antrim"],
  ["Belfast, Northern Ireland", "Belfast, Northern Ireland"],
  ["Belfast, UK", "Belfast"],
] as const) {
  test(`a newly tracked copy with ${suffix} in the title revokes a staged grant and blocks retry`, async () => {
    const job = await save(url);
    const otherBoard = await save(finder, advert, { title: "Data Analyst – " + suffix, location });
    configure();
    const id = await editing();
    assert.ok(await collectDocuments(browser, id, form));
    setStatus(otherBoard, "applied");
    assert.equal(grantSubmit(browser, id), false);
    const attempt = currentAttempt(listing)!;
    assert.equal(attempt.state, "review");
    assert.match(attempt.reason!, duplicateReason);
    assert.equal(attempt.sending_at, null);
    assert.equal(attempt.pending, null);
    assert.equal(getApplication(job), null);
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
    assert.ok(!nextTask(browser)?.task);
  });
}

test("NIJobFinder holds a single name before spending on documents", async () => {
  saveProfile({ ...getProfile(), fullName: "Alex" });
  const job = await save(finder);
  configure("send", { sites: ["NIJobFinder"] });
  const { id } = nextTask(browser, ["NIJobFinder"])!.task!;
  assert.equal(formChecked(browser, id, "required"), "review");
  assert.equal(usedToday(), 0);
  assert.equal(listDocuments(job).length, 0);
});

test("NIJobFinder requires a cover message and never grants profile replacement or deletion", async () => {
  const job = await save(finder);
  configure("send", { sites: ["NIJobs", "NIJobFinder"], allowCvDeletion: true });
  const claimFinder = () => nextTask(browser, ["NIJobFinder"])!.task!;
  for (const [field, replace] of [["absent", false], ["optional", false], ["required", true]] as const) {
    const { id } = claimFinder();
    assert.equal(formChecked(browser, id, field, replace), "review");
    assert.equal(usedToday(), 0);
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
  }
  const { id } = claimFinder();
  assert.equal(formChecked(browser, id, "required"), "writing");
  await prepareDocuments(browser, id);
  assert.equal(beginEditing(browser, id, "required")?.name, "Alex Example");
  assert.equal(canAttach(browser, id, "replace"), false);
  assert.equal(await collectDocuments(browser, id, { ...finderForm, letter: "docx" }), null);
  assert.equal(grantSubmit(browser, id), false);
  assert.equal(getApplication(job), null);
});

test("NIJobFinder shares the daily cap but keeps receipts, retries and tracker exclusions separate from NIJobs", async () => {
  const job = await save(finder);
  const alias = await save(finder.replace("data-analyst/", "other-slug/"));
  const niJobs = await save("https://www.nijobs.com/job/2061049", otherDuties);
  setStatus(niJobs, "applied");
  configure("send", { sites: ["NIJobs", "NIJobFinder"], dailyLimit: 1, allowCvDeletion: true });
  const { id, listing: key } = nextTask(browser, ["NIJobFinder"])!.task!;
  const selected = currentAttempt(key)!.job_id!;
  const otherCopy = selected === job ? alias : job;
  assert.equal(formChecked(browser, id, "required"), "writing");
  await prepareDocuments(browser, id);
  assert.ok(beginEditing(browser, id, "required"));
  const files = await collectDocuments(browser, id, finderForm);
  assert.match(String(files?.letter), /Dear Hiring Manager/);
  assert.equal(canAttach(browser, id, "delete"), false);
  assert.ok(grantSubmit(browser, id));
  assert.ok(!grantSubmit(browser, id));
  stopAttempt(browser, id, "interrupted");
  assert.equal(getApplication(selected), null);
  assert.match(currentAttempt(key)!.reason!, /NIJobFinder/);
  assert.equal(retryCheck(id, getConfig().autoApply.revision), false);
  await save(url);
  assert.equal(nextTask(browser)?.message, "Daily limit reached.");
  assert.ok(confirmSubmission(id));
  assert.equal(getApplication(selected)?.method, "NIJobFinder auto-apply");
  assert.equal(submittedDocuments(selected).length, 2);
  assert.equal(candidateFor(otherCopy, inputs())?.reason, "Already in Applications.");
  deleteJob(selected);
  configure("send", { dailyLimit: 3 });
  assert.ok(!nextTask(browser, ["NIJobFinder"])?.task);
  assert.equal(claim().listing, listing);
});

test("a partner URL and named URL identify the same job for capture and for legacy tracker exclusions", async () => {
  const short = "https://www.nijobs.com/job/" + listing;
  const partner = short + "?cid=Partner_Adzuna";
  const first = await save(partner);
  assert.equal(findByUrl(url)?.id, first);
  assert.equal(findByUrl(short)?.id, first);
  assert.equal(findByUrl(short + "0"), null);
  assert.equal(findByUrl("https://other.example/job/" + listing), null);
  updateJobDetails(first, { applyUrl: url });
  await assessJob(first);
  configure("check");
  assert.equal(claim().url, short);
  assert.ok(stopAttempt(browser, currentAttempt(listing)!.id, "resume"));
  assert.equal(usedToday(), 0);
  assert.ok(!nextTask(browser)?.task);
  const alternate = await save(url);
  setStatus(first, "applied");
  assert.equal(candidateFor(alternate, inputs())?.reason, "Already in Applications.");
  deleteJob(first);
  assert.equal(findByUrl(partner)?.id, alternate);
  setStatus(alternate, "applied");
  const replacement = await save(short);
  assert.equal(candidateFor(replacement, inputs())?.reason, "Already in Applications.");
});

test("disabled by default, validates settings and rejects stale re-enablement and a different browser", async () => {
  await save();
  const original = getConfig().autoApply;
  assert.equal(original.mode, "off");
  assert.equal(original.allowCvDeletion, false);
  assert.equal(nextTask(browser), null);
  for (const above of [-1, 0.5, 101, NaN]) assert.equal(AutoApplySchema.safeParse({ above }).success, false);
  assert.throws(() => configure("send", { browserId: createApiToken("Save only").id }), /browser/);
  configure("check");
  assert.equal(nextTask(other), null);
  configure("off");
  assert.throws(() => changeRule({ ...original, mode: "send", browserId: browser }), /another tab/);
  saveConfig(c => { c.ai.autoVerify = false; });
  assert.throws(() => configure(), /fact-checking/);
});

test("upgrading keeps existing scores and settings but never automatically acts on an unbound assessment", async () => {
  const id = await save();
  const original = getJob(id)!;
  saveConfig(c => { c.ai.monthlyBudgetUsd = 17; });
  // Reopen our isolated database as it was before migration 9.
  db().exec(`DROP TRIGGER forget_auto_apply_documents;
    DROP TABLE auto_apply_attempts;
    ALTER TABLE jobs DROP COLUMN match_basis;
    UPDATE settings SET value = json_remove(value, '$.autoApply') WHERE key = 'config';
    UPDATE schema_version SET version = 8;`);
  db().close();
  (globalThis as { __jobsDb?: unknown }).__jobsDb = undefined;
  assert.equal(getConfig().ai.monthlyBudgetUsd, 17);
  assert.equal(getConfig().autoApply.mode, "off");
  assert.deepEqual(getJob(id)?.match, original.match);
  assert.equal(getJob(id)?.matchBasis, null);
  configure();
  assert.match(candidateFor(id, inputs())!.reason!, /Reassess/);
  assert.ok(!nextTask(browser)?.task);
  assert.ok((await assessJob(id)).ok);
  assert.equal(claim().listing, listing);
});

test("strict full fit, fresh evidence and preference filters, never estimated or stale scores", async () => {
  const id = await save();
  const original = getJob(id)!;
  const why = () => candidateFor(id, inputs())?.reason;
  configure("check", { above: original.matchScore! });
  assert.match(why()!, /above/);
  configure("check", { above: original.matchScore! - 1 });
  assert.equal(why(), null);
  configure("check", { above: 50 });
  run("UPDATE jobs SET match_json = NULL, screen_score = 100 WHERE id = ?", id);
  assert.match(why()!, /full fit/);
  saveMatch(original, { ...original.match!, hardBlockers: ["Licence"] }, "mock", original.matchBasis);
  assert.match(why()!, /blocker/);
  assert.ok((await assessJob(id)).ok);
  run("UPDATE jobs SET screen_review_only = 1");
  assert.ok(why());
  run("UPDATE jobs SET screen_review_only = 0, match_error = 'failed'");
  assert.ok(why());
  run("UPDATE jobs SET match_error = NULL, closing_date = '2001-01-01'");
  assert.match(why()!, /Closed/);
  run("UPDATE jobs SET closing_date = NULL, apply_url = 'https://apply.test'");
  assert.match(why()!, /external/);
  run("UPDATE jobs SET apply_url = url");
  setTriage(id, "dismissed");
  assert.ok(why());
  setTriage(id, "saved");
  saveProfile({ ...getProfile(), excludeKeywords: ["SQL"] });
  assert.match(why()!, /preferences/);
  saveProfile({ ...getProfile(), excludeKeywords: [], excludeTitles: [getJob(id)!.title] });
  assert.match(why()!, /preferences/);
  saveProfile({ ...getProfile(), excludeTitles: [] });
  updateJobDetails(id, { description: "Different vacancy with SQL" });
  assert.match(why()!, /Reassess/);
  await assessJob(id);
  assert.equal(why(), null);
  saveCv({ ...emptyCv(), summary: "Updated evidence." });
  assert.match(why()!, /Reassess/);
  await assessJob(id);
  setStatus(id, "preparing");
  assert.ok(why());
  assert.ok(!nextTask(browser)?.task);
});

test("a dry check consumes no document budget and confers no submit or download capability", async () => {
  const jobId = await save();
  configure("check");
  const { id } = claim();
  assert.ok(!nextTask(browser)?.task);
  assert.equal(formChecked(other, id, "required"), null);
  assert.equal(formChecked(browser, id, "required"), "checked");
  await prepareDocuments(browser, id);
  assert.equal(beginEditing(browser, id, "optional"), null);
  assert.equal(await collectDocuments(browser, id, form), null);
  assert.equal(grantSubmit(browser, id), false);
  assert.equal(usedToday(), 0);
  assert.equal(listDocuments(jobId).length, 0);
  assert.ok(!nextTask(browser)?.task);
  configure();
  assert.notEqual(claim().id, id, "automatic mode requires a new inspection");
});

test("check mode defers Continue application without opening a draft, sending mode rechecks eligibility", async () => {
  const jobId = await save();
  configure("check");
  const first = claim();
  assert.deepEqual(continueApplication(other, first.id, false), { allowed: false });
  assert.deepEqual(continueApplication(browser, first.id, false), { allowed: false, deferred: true });
  assert.equal(currentAttempt(listing)?.state, "deferred");
  assert.equal(applicationAnswers(browser, first.id, false, ["ukWork"]), null);
  assert.equal(formChecked(browser, first.id, "optional"), null);
  assert.equal(listDocuments(jobId).length, 0);
  assert.equal(usedToday(), 0);
  assert.ok(!nextTask(browser)?.task);
  configure();
  const next = claim();
  assert.notEqual(next.id, first.id);
  assert.equal(continueApplication(browser, first.id, false).allowed, false);
  assert.equal(continueApplication(browser, next.id, true).allowed, false);
  assert.equal(continueApplication(browser, next.id, false).allowed, true);
  setTriage(jobId, "dismissed");
  assert.equal(continueApplication(browser, next.id, false).allowed, false);
  assert.equal(currentAttempt(listing)?.state, "review");
});

test("only recognised questions use explicit profile answers before writing, with no guessed or partial choices", async () => {
  const jobId = await save();
  configure();
  let task = claim();
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork"]), null);
  assert.equal(continueApplication(browser, task.id, false).allowCvDeletion, false);
  stopAttempt(browser, task.id, "answers");
  saveProfile({ ...getProfile(), rightToWork: "settled" });
  await assessJob(jobId);
  assert.ok(retryCheck(task.id, getConfig().autoApply.revision));
  task = claim();
  assert.equal(applicationAnswers(other, task.id, false, ["ukWork"]), null);
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork", "fullLicence"]), null);
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork", "ukWork"]), null);
  assert.deepEqual(applicationAnswers(browser, task.id, false, ["ukWork", "sponsorship"]), { ukWork: true, sponsorship: false });
  assert.deepEqual(applicationAnswers(browser, task.id, false, ["sponsorship"]), { sponsorship: false });
  assert.equal(usedToday(), 0);
  saveProfile({ ...getProfile(), rightToWork: "sponsorship" });
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork"]), null);
  assert.equal(currentAttempt(listing)?.state, "review");
  await assessJob(jobId);
  assert.ok(retryCheck(task.id, getConfig().autoApply.revision));
  task = claim();
  assert.deepEqual(applicationAnswers(browser, task.id, false, ["sponsorship"]), { sponsorship: true });
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork"]), null);
  assert.equal(applicationAnswers(browser, task.id, false, ["ukWork", "sponsorship"]), null);
});

test("file deletion needs a separate opt-in and a collected packet, and Stop revokes it", async () => {
  await save();
  configure("send", { allowCvDeletion: true });
  const id = await editing();
  assert.equal(canAttach(browser, id, "delete"), false);
  assert.ok(await collectDocuments(browser, id, form));
  assert.equal(canAttach(browser, id, "delete"), true);
  assert.equal(canAttach(browser, id, "letter"), false);
  configure("off");
  assert.equal(canAttach(browser, id, "delete"), false);
});

test("opening a prepared application and attaching its letter require current authority and unchanged documents", async () => {
  const id = await save(url, advert + " Please attach a cover letter.");
  configure();
  const task = claim();
  assert.equal(formChecked(browser, task.id, "optional", true), "writing");
  await prepareDocuments(browser, task.id);
  assert.equal(continueApplication(browser, task.id, true).allowed, true);
  assert.equal(continueApplication(other, task.id, true).allowed, false);
  assert.ok(beginEditing(browser, task.id, "optional"));
  assert.equal(canAttach(browser, task.id, "letter"), false);
  assert.equal(canAttach(browser, task.id, "replace"), true);
  // Keep authority tests independent of Chromium. The packaged extension
  // exercises PDF rendering and upload in the browser suite.
  const packet = await collectDocuments(browser, task.id, { ...form, letter: "docx" });
  assert.ok(packet?.letter && typeof packet.letter !== "string");
  assert.equal(packet.letter.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(Buffer.from(packet.letter.data, "base64").subarray(0, 4).toString("hex"), "504b0304");
  assert.equal(canAttach(browser, task.id, "replace"), false);
  assert.equal(canAttach(browser, task.id, "delete"), false);
  assert.equal(canAttach(other, task.id, "letter"), false);
  assert.equal(canAttach(browser, task.id, "letter"), true);
  setStatus(id, "preparing");
  assert.equal(canAttach(browser, task.id, "letter"), false);
  assert.equal(grantSubmit(browser, task.id), false);
});

test("the advert or the form can require a letter, and a missing destination never silently drops one", async () => {
  const jobId = await save(url, advert + " Please attach a covering letter.");
  configure();
  const { id } = claim();
  assert.equal(formChecked(browser, id, "absent"), "review");
  assert.equal(usedToday(), 0);
  assert.ok(!nextTask(browser)?.task);
  assert.ok(retryCheck(id, getConfig().autoApply.revision));
  const next = await editing();
  const files = await collectDocuments(browser, next, form);
  assert.match(String(files?.letter), /Dear Hiring Manager/);
  assert.equal(listDocuments(jobId).length, 2);
  assert.equal(await collectDocuments(browser, next, form), null);
  assert.equal(grantSubmit(other, next), false);
  assert.equal(grantSubmit(browser, next), true);
  assert.equal(grantSubmit(browser, next), false);
  assert.equal(getApplication(jobId), null);
  assert.ok(!currentAttempt(listing)?.pending?.includes("Alex"));
  for (const d of listDocuments(jobId)) deleteDocument(d.id);
  assert.equal(confirmSubmission(next, other), false);
  assert.ok(confirmSubmission(next, browser));
  assert.ok(confirmSubmission(next, browser));
  assert.equal(getApplication(jobId)?.method, "NIJobs auto-apply");
  assert.equal(getApplication(jobId)?.events.length, 1);
  assert.equal(submittedDocuments(jobId).length, 2);
  assert.equal(currentAttempt(listing)?.pending, null);
  deleteJob(jobId);
  await save(url.replace("north-quay", "a"));
  assert.ok(!nextTask(browser)?.task, "listing number stays consumed even after deletion and import");
});

test("a form-only letter is generated and an ambiguous result is never resubmitted", async () => {
  const jobId = await save();
  configure();
  const id = await editing(true);
  assert.equal(currentAttempt(listing)?.letter, 1);
  const files = await collectDocuments(browser, id, { ...form, field: "required", letter: "docx" });
  assert.ok(files?.letter && typeof files.letter !== "string");
  assert.ok(files.letter.name.endsWith(".docx"));
  assert.ok(grantSubmit(browser, id));
  stopAttempt(browser, id, "interrupted");
  assert.equal(currentAttempt(listing)?.state, "unknown");
  assert.equal(getApplication(jobId), null);
  assert.equal(retryCheck(id, getConfig().autoApply.revision), false);
  assert.ok(!nextTask(browser)?.task);
  assert.ok(confirmSubmission(id));
  assert.equal(getApplication(jobId)?.status, "applied");
});

test("workers racing for a CV-only packet cannot collect twice and edits invalidate the grant", async () => {
  await save();
  configure();
  const id = await editing();
  assert.equal(await collectDocuments(other, id, form), null);
  const results = await Promise.all([collectDocuments(browser, id, form), collectDocuments(browser, id, form)]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(results.find(Boolean)?.letter, null);
  assert.equal(currentAttempt(listing)?.state, "staging");
  const doc = getDocument(currentAttempt(listing)!.cv_id!)!;
  updateDocument(doc.id, { ...doc.content, notes: ["edited"] });
  assert.equal(grantSubmit(browser, id), false);
  assert.equal(currentAttempt(listing)?.state, "review");
});

test("stop, revoked permissions, changed profile and a manual application invalidate work in flight", async () => {
  const jobId = await save();
  configure("send", { dailyLimit: 10 });
  for (const condition of ["settings", "token", "profile", "manual"]) {
    const id = await editing();
    assert.ok(await collectDocuments(browser, id, form));
    if (condition === "settings") configure("off");
    if (condition === "token") setTokenAutofill(browser, false);
    if (condition === "profile") saveProfile({ ...getProfile(), email: "different@example.test" });
    if (condition === "manual") setStatus(jobId, "preparing");
    assert.equal(grantSubmit(browser, id), false, condition);
    assert.equal(currentAttempt(listing)?.state, "review");
    setTokenAutofill(browser, true);
    configure("send", { dailyLimit: 10 });
    assert.ok(retryCheck(id, getConfig().autoApply.revision));
  }
  assert.equal(getApplication(jobId)?.status, "preparing");
});

test("daily cap includes abandoned drafts, expired grants become unknown", async () => {
  await save();
  configure("send", { dailyLimit: 1 });
  const id = await editing();
  assert.ok(await collectDocuments(browser, id, form));
  assert.ok(grantSubmit(browser, id));
  run("UPDATE auto_apply_attempts SET sending_at = '2000-01-01', updated_at = '2000-01-01'");
  expireAttempts();
  assert.equal(currentAttempt(listing)?.state, "unknown");
  await save(url.replace(listing, "108765433"));
  assert.equal(nextTask(browser)?.message, "Daily limit reached.");
  assert.equal(usedToday(), 1);
});

test("ordinary mock servers can check forms but cannot authorise synthetic applications", async () => {
  await save();
  delete process.env.JOBS_AUTO_APPLY_FIXTURE;
  try {
    configure("check");
    assert.throws(() => configure(), /Simulated AI/);
    assert.equal(getConfig().autoApply.mode, "check");
    const { id } = claim();
    assert.equal(formChecked(browser, id, "optional", true), "checked");
    assert.equal(beginEditing(browser, id, "optional"), null);
  } finally {
    process.env.JOBS_AUTO_APPLY_FIXTURE = "1";
  }
});

test("a preselected CV is left alone after a stale check, revoked permission, changed budget or cancelled generation", async () => {
  const jobId = await save();
  configure();
  const { id } = claim();
  const revision = getConfig().autoApply.revision;
  run("UPDATE auto_apply_attempts SET updated_at = '2000-01-01'");
  assert.equal(recentAttempts()[0]?.state, "review", "expiry visible even if the browser stops");
  assert.equal(formChecked(browser, id, "required", true), null);
  configure("check");
  assert.equal(retryCheck(id, revision), false, "stale tabs cannot authorise a different mode");
  assert.ok(retryCheck(id, getConfig().autoApply.revision));
  configure();
  const check = claim();
  assert.equal(formChecked(browser, check.id, "required", true), "writing");
  run("UPDATE ai_usage SET cost_usd = 21");
  await prepareDocuments(browser, check.id);
  assert.match(currentAttempt(listing)!.reason!, /monthly AI budget/);
  assert.equal(beginEditing(browser, check.id, "required"), null);
  assert.equal(listDocuments(jobId).length, 0);
  run("DELETE FROM ai_usage");
  assert.ok(retryCheck(check.id, getConfig().autoApply.revision));
  const writing = claim();
  assert.equal(formChecked(browser, writing.id, "required"), "writing");
  const preparing = prepareDocuments(browser, writing.id);
  configure("off");
  await preparing;
  assert.equal(beginEditing(browser, writing.id, "required"), null);
  assert.ok(!listDocuments(jobId).some(doc => doc.kind === "cover_letter"), "no further writer starts after Stop");
  assert.equal(currentAttempt(listing)?.state, "review");
  assert.equal(getApplication(jobId), null);
});

test("editing a saved job preserves the assessed text when only line endings differ", async () => {
  const original = advert + "\r\nApply online.";
  const id = await save(url, original);
  const job = getJob(id)!;
  assert.ok(job.matchBasis);
  const description = original.replace("\r\n", "\n");
  updateJobDetails(id, { description });
  assert.equal(getJob(id)!.description, original);
  assert.equal(candidateFor(id, inputs())!.blocked, null);
  saveMatch(job, { ...job.match!, coverLetterRequested: true }, "mock", job.matchBasis);
  updateJobDetails(id, { salaryText: "£32,000", description });
  assert.equal(getJob(id)!.coverLetterRequested, true);
  assert.match(candidateFor(id, inputs())!.blocked!, /Reassess/);
});

test("restoring the advert cannot clear an assessment warning and reuse its score", async () => {
  configure("send", { sites: ["NIJobs", "NIJobFinder"] });
  for (const board of [url, finder]) {
    const id = await save(board);
    const job = getJob(id)!;
    saveMatch(job, { ...job.match!, coverLetterRequested: true }, "mock", job.matchBasis);
    assert.match(candidateFor(id, inputs())!.blocked!, /possible letter/);
    updateJobDetails(id, { description: advert + " More detail." });
    updateJobDetails(id, { description: advert });
    assert.match(candidateFor(id, inputs())!.blocked!, /Reassess/);
  }
  assert.ok(!nextTask(browser, ["NIJobs", "NIJobFinder"])?.task);
});

test("an assessment finishing after an edit cannot restore the old letter request", async () => {
  const id = await save(url, advert + " Attach a covering letter.");
  const pending = assessJob(id);
  updateJobDetails(id, { description: advert });
  assert.equal((await pending).ok, false);
  assert.equal(getJob(id)!.documentPolicy.packets, "either");
  assert.equal(getJob(id)!.matchBasis, null);
  assert.ok((await assessJob(id)).ok);
  assert.equal(candidateFor(id, inputs())!.blocked, null);
});

test("instructions lost at the storage limit cannot authorise an application", async () => {
  configure();
  const id = await save(url, advert.padEnd(60_000, " ") + "No CVs.");
  assert.equal(getJob(id)!.descriptionTruncated, true);
  // Older rows could be clipped without recording that fact.
  run("UPDATE jobs SET description_truncated = 0 WHERE id = ?", id);
  assert.equal(getJob(id)!.description.length, 60_000);
  assert.equal(candidateFor(id, inputs())?.blocked, "Incomplete advert.");
  assert.ok(!nextTask(browser)?.task);
  // Trimming a clipped row must not silently clear the hold.
  updateJobDetails(id, { description: advert, descriptionTruncated: false });
  assert.ok((await assessJob(id)).ok);
  assert.equal(candidateFor(id, inputs())?.blocked, "Incomplete advert.");
  updateJobDetails(id, { description: advert + " Apply online.", descriptionTruncated: false });
  assert.equal(getJob(id)!.descriptionTruncated, false);
  assert.equal(getJob(id)!.matchBasis, null);
  assert.ok((await assessJob(id)).ok);
  assert.equal(candidateFor(id, inputs())?.blocked, null);
});

test("an assessment missing the end of a long advert cannot qualify for automatic preparation", async () => {
  configure();
  const id = await save(url, advert.padEnd(40_001, " "));
  assert.equal(getJob(id)!.descriptionTruncated, false);
  assert.deepEqual(getJob(id)!.documentPolicy, { packets: "review", requested: false, letterRefused: false, reason: "length" });
  assert.ok(!nextTask(browser)?.task);
});

test("a separate application channel can block both boards without a document mention", async () => {
  configure("send", { sites: ["NIJobs", "NIJobFinder"] });
  await save(url, advert + " Applications by email only.");
  await save(finder, advert + " Please apply using our company portal.");
  assert.deepEqual([...queuePreview(inputs())].map(row => row.documents),
    Array(2).fill({ requested: false, letterRefused: false, packets: "review", reason: "delivery" }));
  assert.ok(!nextTask(browser, ["NIJobs", "NIJobFinder"])?.task);
  assert.equal(usedToday(), 0);
});

test("manual-only adverts are visible in settings and never reach either worker", async () => {
  configure("send", { sites: ["NIJobs", "NIJobFinder"] });
  const cvBan = await save(url, advert + " CVs will not be accepted.");
  const letterBan = await save(finder, advert + " Please do not attach a covering letter.");
  const preview = [...queuePreview(inputs())];
  assert.equal(preview.length, 2);
  for (const row of preview) {
    assert.equal(row.canSend, false);
    assert.match(row.reason!, row.job.id === cvBan ? /document instructions/ : /NIJobFinder requires a message/);
  }
  assert.ok(!nextTask(browser, ["NIJobs", "NIJobFinder"])?.task);
  assert.equal(usedToday(), 0);
  for (const id of [cvBan, letterBan]) {
    assert.deepEqual(listDocuments(id), []);
    assert.equal(getApplication(id), null);
  }
});

test("a required NIJobs field cannot override the advert’s refusal, even in check mode", async () => {
  const id = await save(url, advert + " Cover letters will not be accepted.");
  for (const mode of ["check", "send"] as const) {
    configure(mode);
    const task = claim();
    assert.equal(formChecked(browser, task.id, "required"), "review");
    assert.equal(usedToday(), 0);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.ok(retryCheck(task.id, getConfig().autoApply.revision));
  }
  assert.deepEqual(listDocuments(id), []);
});

for (const from of ["form", "advert"]) {
  test(`a valid CV hash cannot replace the documents required by the ${from} at submission`, async () => {
    const advertRule = from === "advert";
    const id = await save(url, advertRule ? advert + " Please include a covering letter." : advert);
    configure();
    const attempt = await editing(!advertRule);
    const spec = advertRule ? form : { ...form, field: "required" } as const;
    assert.ok((await collectDocuments(browser, attempt, spec))?.letter);
    const cv = getDocument(currentAttempt(listing)!.cv_id!)!;
    run("UPDATE auto_apply_attempts SET letter = 0, letter_id = NULL, documents_hash = ? WHERE id = ?", documentHash([cv]), attempt);
    assert.equal(grantSubmit(browser, attempt), false);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.equal(getApplication(id), null);
  });
}

test("a ready packet cannot resume with an unrequested extra document", async () => {
  await save();
  configure();
  const { id } = claim();
  assert.equal(formChecked(browser, id, "required"), "writing");
  await prepareDocuments(browser, id);
  assert.equal(currentAttempt(listing)?.state, "ready");
  run("UPDATE auto_apply_attempts SET letter = 0 WHERE id = ?", id);
  assert.equal(continueApplication(browser, id, true).allowed, false);
  assert.equal(currentAttempt(listing)?.state, "review");
});

test("optional wording is scoped to the letter, including adverts with multiple mentions", () => {
  const needs = (description: string) => advertDocuments(description, true).requested;
  assert.equal(needs("Apply with a covering letter for this post with optional overtime."), true);
  assert.equal(needs("Driving is not required but please send a supporting statement."), true);
  assert.equal(needs("CV and personal statement (optional)."), false);
  assert.equal(needs("Your letter of application isn’t necessary."), false);
  assert.equal(needs("There is no need to submit a covering letter."), false);
  assert.equal(needs("A covering letter is optional but a supporting statement is required."), true);
  assert.equal(needs("Explain your motivation in a separate letter."), true);
});

test("a negative or explicitly optional mention does not send an unwanted letter", async () => {
  configure();
  for (const [index, text] of ["No covering letter is required.", "A cover letter is optional.", "Please do not attach a cover letter."].entries()) {
    const url2 = url.replace(listing, String(Number(listing) + index));
    const job = await save(url2, advert + " " + text);
    const task = claim();
    assert.equal(task.url, url2);
    assert.equal(formChecked(browser, task.id, "optional"), "writing");
    await prepareDocuments(browser, task.id);
    assert.deepEqual(listDocuments(job).map(d => d.kind), ["cv"]);
    assert.ok(stopAttempt(browser, task.id, "interrupted"));
  }
});

test("only the highest qualifying copy of a listing is queued, and existing application records win", async () => {
  const first = await save();
  const duplicate = await save(url.replace("north-quay", "changed"));
  const second = await save(url.replace(listing, "108765433"), otherDuties);
  for (const [id, score] of [[first, 89], [duplicate, 96], [second, 88]] as const) {
    const j = getJob(id)!;
    saveMatch(j, { ...j.match!, score }, j.matchModel!, j.matchBasis);
  }
  configure();
  const preview = [...queuePreview(inputs())];
  assert.deepEqual(preview.filter(c => c.waiting).map(c => c.job.id), [duplicate, second]);
  const task = claim();
  assert.equal(task.url, getJob(duplicate)?.url);
  setStatus(first, "applied");
  assert.equal(formChecked(browser, task.id, "absent"), null);
  assert.equal(claim().listing, "108765433");
  assert.equal(listDocuments(duplicate).length, 0);
});

test("an uncertain click survives a restart and manual tracker changes are never overwritten by a receipt", async () => {
  const jobId = await save();
  configure();
  const id = await editing();
  assert.ok(await collectDocuments(browser, id, form));
  assert.ok(grantSubmit(browser, id));
  configure("off");
  run("UPDATE auto_apply_attempts SET updated_at = '2000-01-01'");
  assert.equal(currentAttempt(listing)?.state, "unknown");
  assert.equal(recentAttempts()[0]?.state, "unknown");
  assert.ok(get("SELECT 1 FROM auto_apply_attempts WHERE state = 'sending'"), "reading the UI does not write");
  setStatus(jobId, "interviewing", { method: "By email", submissions: { cv: { choice: "paste", text: "My own recorded version" } } });
  assert.ok(confirmSubmission(id, browser));
  assert.equal(getApplication(jobId)?.method, "By email");
  assert.equal(getApplication(jobId)?.status, "interviewing");
  const submitted = submittedDocuments(jobId)[0];
  assert.equal(submitted?.source, "pasted");
  assert.equal(submitted.text, "My own recorded version");
  assert.equal(currentAttempt(listing)?.pending, null);
});

test("writing and verification use the shared model path, with no release after an incomplete or negative verdict", async t => {
  const jobId = await save();
  run("UPDATE jobs SET match_model = 'gpt-6.1-terra'");
  const calls: string[] = [];
  let response = "missing";
  t.mock.method(globalThis, "fetch", async (input: unknown, init: RequestInit) => {
    assert.equal(String(input), "https://api.openai.com/v1/responses");
    const req = JSON.parse(String(init.body));
    const schema = req.text.format.name;
    calls.push(schema);
    assert.doesNotMatch(req.input, /alex@example\.com|Alex Example/);
    assert.equal(req.service_tier, "default", "background work opts out of fast mode, including a project default");
    const ids = [...String(req.input).matchAll(/<statement id="([^"]+)">/g)].map(m => m[1]);
    const verdicts = ids.map(id => ({ id, verdict: response === "flag" ? "overstated" : "supported", explanation: "Fixture" }));
    const data = schema === "tailored_cv"
      ? { headline: { text: "Data Analyst", sourceIds: ["headline"] }, summary: { text: "I write SQL reports.", sourceIds: ["summary"] },
        experience: [], projects: [], skillIds: ["skill"], extraSkills: [], notes: [], gaps: [] }
      : { results: response === "missing" ? [] : response === "duplicate" ? [verdicts[0], verdicts[0]] : verdicts };
    return Response.json({
      id: "resp_test", object: "response", status: "completed", model: "gpt-6.1-terra",
      output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }] }],
      usage: { input_tokens: 1000, output_tokens: 100, total_tokens: 1100 },
    });
  });
  delete process.env.JOBS_AI_PROVIDER;
  try {
    setSecret("openai_api_key", "sk-test-not-a-real-key");
    saveConfig(c => {
      for (const task of ["cv_tailor", "verify"] as const) c.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none", fast: true };
    });
    configure();
    for (response of ["missing", "duplicate", "flag"]) {
      const { id } = claim();
      assert.equal(formChecked(browser, id, "absent"), "writing");
      await prepareDocuments(browser, id);
      assert.equal(currentAttempt(listing)?.state, "review");
      assert.match(currentAttempt(listing)!.reason!, /draft needs review/);
      assert.equal(beginEditing(browser, id, "optional"), null);
      assert.equal(await collectDocuments(browser, id, form), null);
      assert.equal(grantSubmit(browser, id), false);
      assert.ok(retryCheck(id, getConfig().autoApply.revision));
    }
    assert.deepEqual(calls, Array(3).fill(["tailored_cv", "fact_check"]).flat());
    assert.equal(listDocuments(jobId).filter(d => d.content.verification.aiError).length, 2);
    const rows = db().prepare("SELECT ok, error, cost_usd > 0 AS charged FROM ai_usage WHERE task = 'verify' ORDER BY rowid").all();
    assert.deepEqual(rows.map(r => [r.ok, r.error, r.charged]), [
      [0, "Unusable response", 1], [0, "Unusable response", 1], [1, null, 1],
    ]);
    assert.equal(getApplication(jobId), null);
  } finally {
    process.env.JOBS_AI_PROVIDER = "mock";
  }
});

test("background drafts run at standard speed even when Settings turns fast mode on", async () => {
  const jobId = await save();
  saveConfig(c => { for (const task of ["cv_tailor", "cover_letter"] as const) c.ai.routes[task].fast = true; });
  assert.ok(getConfig().ai.routes.cv_tailor.fast);
  configure();
  await editing(true);
  assert.deepEqual(listDocuments(jobId).map(d => [d.kind, d.content.fastMode]).sort(), [["cover_letter", undefined], ["cv", undefined]]);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM ai_usage WHERE task IN ('cv_tailor', 'cover_letter')")!.n, 2);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM ai_usage WHERE fast = 1")!.n, 0);
});

test("a new letter requirement on a resumed form prevents even opening the preselected CV menu", async () => {
  const jobId = await save();
  configure();
  const task = claim();
  assert.equal(formChecked(browser, task.id, "optional", true), "writing");
  await prepareDocuments(browser, task.id);
  assert.equal(claim().ready, true);
  assert.equal(beginEditing(browser, task.id, "required"), null);
  assert.match(currentAttempt(listing)!.reason!, /requirements changed/);
  assert.ok(!nextTask(browser)?.task);
  assert.equal(getApplication(jobId), null);
});

test("repeat reads recheck the hint and capture boundary and return independent decisions", () => {
  const description = "Grade four. Hybrid contract.";
  const base = { description, cover_letter_requested: null, description_truncated: 0 };
  const hint = { ...base, cover_letter_requested: 1 };
  const first = documentPolicyFor(base);
  assert.equal(first.packets, "either");
  Object.assign(first, { packets: "cv", letterRefused: true });
  const repeat = documentPolicyFor(base);
  assert.deepEqual(repeat, advertDocuments(description));
  Object.assign(repeat, { packets: "both", requested: true });

  for (const requested of [null, 0, 1, null, 1, 0]) {
    const row = { ...base, cover_letter_requested: requested };
    assert.deepEqual(documentPolicyFor(row), advertDocuments(description, requested === 1));
    assert.deepEqual(documentPolicyFor({ ...row, description_truncated: 1 }),
      { packets: "review", requested: requested === 1, letterRefused: false, reason: "incomplete" });
  }
  for (const [n, reason] of [[JOB_TEXT_LIMIT, null], [JOB_TEXT_LIMIT + 1, "length"],
    [DESCRIPTION_LIMIT - 1, "length"], [DESCRIPTION_LIMIT, "incomplete"]] as const) {
    const row = { ...base, description: description.padEnd(n, " ") };
    const plan = documentPolicyFor(row);
    assert.equal(plan.packets === "review" ? plan.reason : null, reason);
    assert.equal(documentPolicyFor({ ...row, description_truncated: 1 }).packets, "review");
    assert.deepEqual(documentPolicyFor(row), plan);
  }

  // Move both versions past the cache capacity, then repeat in reverse.
  for (let i = 0; i < 260; i++) documentPolicyFor({ ...base, description: "Reference " + i });
  assert.deepEqual(documentPolicyFor(hint), advertDocuments(description, true));
  assert.deepEqual(documentPolicyFor(base), advertDocuments(description));
});

test("an edit after a claim stops delayed checks, even with the same job id and a warm page", async () => {
  const jobId = await save();
  configure();
  const task = claim();
  assert.equal(continueApplication(browser, task.id, false).allowed, true);
  assert.equal(getJob(jobId)?.documentPolicy.packets, "either");
  const changed = advert + " Do not use AI to prepare your application.";
  updateJobDetails(jobId, { description: changed });
  const edited = getJob(jobId)!;
  assert.deepEqual(edited.documentPolicy, advertDocuments(changed));
  const ranges = [{ start: advert.length + 1, end: changed.length }];
  assert.deepEqual(edited.documentPassages, ranges);
  edited.documentPassages[0].start = 0;
  edited.documentPassages.pop();
  assert.deepEqual(getJob(jobId)?.documentPassages, ranges);
  assert.equal(continueApplication(browser, task.id, false).allowed, false);
  updateJobDetails(jobId, { description: advert });
  assert.equal((await assessJob(jobId)).ok, true);
  assert.equal(getJob(jobId)?.documentPolicy.packets, "either");
  assert.deepEqual(getJob(jobId)?.documentPassages, []);
  assert.equal(formChecked(browser, task.id, "optional"), null);
  assert.equal(currentAttempt(listing)?.state, "review");
  assert.deepEqual(listDocuments(jobId), []);
  assert.equal(getApplication(jobId), null);
});

test("claims and prepared documents issued under the previous advert checks cannot resume", async () => {
  for (const ready of [false, true]) {
    const jobId = await save();
    configure();
    const { id } = claim();
    if (ready) {
      assert.equal(formChecked(browser, id, "optional"), "writing");
      await prepareDocuments(browser, id);
    }
    assert.equal(continueApplication(browser, id, ready).allowed, true);
    // Persist the exact basis written by the previous version. The text,
    // match, rule, profile and intended attachments are still identical.
    const context = inputs();
    const { job, documents } = candidateFor(jobId, context)!;
    const old = sha256(JSON.stringify([job.id, job.updatedAt, job.matchBasis, job.matchedAt, job.matchScore,
      job.coverLetterRequested, documents.packets, context.profile, context.cv]));
    run("UPDATE auto_apply_attempts SET basis = ? WHERE id = ?", ready ? sha256(JSON.stringify([old, false])) : old, id);
    assert.equal(continueApplication(browser, id, ready).allowed, false);
    assert.equal(currentAttempt(listing)?.state, "review");
    assert.equal(formChecked(browser, id, "optional"), null);
    assert.equal(beginEditing(browser, id, "optional"), null);
    assert.equal(grantSubmit(browser, id), false);
    assert.equal(getApplication(jobId), null);
    deleteJob(jobId);
    run("DELETE FROM auto_apply_attempts WHERE id = ?", id);
  }
});
