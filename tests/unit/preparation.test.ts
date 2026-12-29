import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { addNote, applicationStats, getApplication, setStatus, updateApplicationDetails } from "../../src/lib/applications";
import { defaultConversation } from "../../src/lib/application-defaults";
import { createBulkBatch, getBulkPack, markPackApplied } from "../../src/lib/bulk-apply";
import { reviewBulkBatch } from "../../src/lib/bulk-review";
import { writeCoverLetter } from "../../src/lib/cv/generate";
import { masterCv } from "../../src/lib/cv/master";
import { createDocument, deleteDocument, getDocument, updateDocument } from "../../src/lib/documents";
import { saveImportedJob } from "../../src/lib/capture";
import { db, get } from "../../src/lib/db";
import { findDuplicate, getJob, insertJob, unscoredCandidates, unscreenedCandidates, updateJobDetails } from "../../src/lib/jobs";
import { getPreparation, listPreparations, prepareConversation, preparationSources } from "../../src/lib/preparation";
import { getCv, getProfile, saveCv, saveProfile } from "../../src/lib/profile";
import { submissionRecords, submittedDocuments, suggestedDocument, suggestedSelections } from "../../src/lib/submissions";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-preparation-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
process.env.JOBS_AI_PROVIDER = "mock";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
// This disposable WAL database tests transactions and clean reopens, not power loss.
db().exec("PRAGMA synchronous = NORMAL");

after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

function addJob(company = "Example") {
  return insertJob({ title: "Analyst", company, source: "manual", location: null, remote: "unknown",
    url: null, externalId: null, description: "Build the reporting pack." },
  { locationOk: true, prescore: null, filterReason: null, coverLetterRequested: null });
}

test("company matching sets new applications and keeps conversation overrides", () => {
  assert.equal(defaultConversation("MCS Group (NI) Ltd."), "agency");
  assert.equal(defaultConversation("Reed Exhibitions"), "employer");
  assert.equal(defaultConversation(null), "employer");
  const job = addJob("VANRATH");
  addNote(job, "Contacted today");
  assert.equal(getApplication(job)?.conversation, "agency");
  setStatus(job, "applied", { conversation: "employer" });
  setStatus(job, "screening");
  assert.equal(getApplication(job)?.conversation, "employer");
});

test("document suggestions prefer the newest final, then the newest draft", () => {
  const drafts = [{ status: "draft" }, { status: "draft" }] as const;
  const finals = [{ status: "final" }, { status: "final" }] as const;
  assert.equal(suggestedDocument([...drafts, ...finals]), finals[0]);
  assert.equal(suggestedDocument([...drafts]), drafts[0]);
  assert.equal(suggestedDocument([]), undefined);
});

test("preparing defers automatic snapshots until the board marks the application applied", () => {
  const job = addJob();
  const cv = masterCv(getCv().cv, getProfile());
  const first = getDocument(createDocument(job, cv, null))!;
  setStatus(job, "preparing", { submissions: { cv: { choice: `auto|${first.id}|${first.updatedAt}` } } });
  assert.deepEqual(submittedDocuments(job), []);
  const final = createDocument(job, cv, null);
  updateDocument(final, cv, "final");
  setStatus(job, "applied");
  const [copy] = submittedDocuments(job);
  assert.ok(copy.source === "document" && copy.id === final);
});

test("CV-only adverts suppress inferred letters on the board, job and bulk pack without changing explicit choices", async t => {
  const profile = getProfile(), cv = getCv().cv;
  t.after(() => { saveProfile(profile); saveCv(cv); });
  saveProfile({ ...profile, fullName: "Test Applicant" });
  saveCv({ ...cv, headline: "Analyst", summary: "I prepare reports." });

  async function drafts() {
    const job = addJob();
    const id = createDocument(job, masterCv(getCv().cv, getProfile()), null);
    const letter = getDocument(await writeCoverLetter(job))!;
    const defaults = suggestedSelections(job);
    assert.ok(defaults.cover_letter);
    return { job, id, letter, defaults };
  }
  const cvOnly = (job: string) => updateJobDetails(job, { description: "Send your CV only." });

  // A separate reason to pause the application must not hide the refusal
  // when we infer what was sent. Bulk actions also check writing restrictions.
  for (const [flow, extra, instruction = "Send your CV only. "] of [
    ["board", ""],
    ["stale form", ""],
    ["bulk pack", ""],
    ["board", "Do not use AI to write your application."],
    ["stale form", "A signed application form is also required."],
    ["board", "Nothing else.", "Please send your CV. "],
    ["stale form", "No other documents will be accepted.", "Please upload a CV. "],
    ["bulk pack", "Please include nothing else.", "Send us a CV. "],
    ["board", "We offer training", "Please send a CV only\n"],
    ["board", "Do not attach a cover letter to your application.", ""],
    ["board", "Please do not send a cover letter at this stage.", ""],
    ["board", "Do not send a cover letter, CV only.", ""],
    ["board", "Please do not send a cover letter", "We are a charity that supports families\n"],
    ["stale form", "Please do not send a cover letter", "We are looking for candidates whose experience includes SQL\n"],
    ["board", "Please do not send a cover letter", "We want applicants whose values match ours\n"],
    ["board", "Do not send a cover letter", "We are a place where people thrive.\n"],
    ["board", "Please note that applicants should not include a cover letter, our panel shortlists from CVs.", ""],
    ["board", "We kindly ask that you do not include a cover letter.", ""],
    ["bulk pack", "Please be aware that you should not include a cover letter.", ""],
    ["stale form", "Because we shortlist from CVs, please do not send a cover letter.", ""],
    ["board", "Please send your CV only", "We are a charity that supports families\n"],
    ["board", "Applicants for this role should not send a cover letter.", ""],
    ["stale form", "Closing date: 9 January 2027\nCandidates should not include a covering letter.", ""],
    ["bulk pack", "Only shortlisted candidates will be contacted, please do not send a letter of application.", ""],
    ["board", "We offer training\nCandidates should not send a cover letter.", ""],
    ["bulk pack", "We only read CVs, so please do not send a cover letter.", ""],
    ["board", "We only read CVs, so do not send a cover letter.", ""],
    ["board", "We only read CVs, so do not send a cover letter, and we are a small team so cannot reply to everyone.", ""],
    ["board", "We only accept CVs. Internal applicants do not need a cover letter. Others should send a CV and letter.", ""],
    ["board", "We offer CV advice, so do not send a cover letter.", ""],
    ["stale form", "To save you time, please do not send a cover letter.", ""],
    ["board", "Location: Belfast\nPlease do not send a cover letter.", ""],
    ["board", "You will work as part of a team\nPlease do not send a cover letter.", ""],
    ["bulk pack", "Knowledge of SQL\nPlease do not send a cover letter.", ""],
    ["stale form", "Please let us know if you need any support\nPlease do not send a cover letter.", ""],
    ["board", "You will learn new skills\nPlease do not send a cover letter.", ""],
    ["board", "We are an equal opportunities employer\nPlease do not send a cover letter.", ""],
    ["board", "You must be able to drive, and you must not include a cover letter.", ""],
    ["bulk pack", "You must be available at weekends and you should not send a cover letter.", ""],
    ["stale form", "If you need this advert in large print, please contact us\nDo not send a cover letter.", ""],
    ["stale form", "If you need this advert in large print, please contact our HR team\nDo not send a cover letter.", ""],
    ["bulk pack", "If you need this advert in another format, please get in touch\nPlease do not send a cover letter.", ""],
    ["board", "If you need this advert in another format, contact Human Resources but please do not send a cover letter.", ""],
    ["board", "If you need this advert in large print contact our HR team\nDo not send a cover letter.", ""],
    ["board", "If you need this advert in large print, contact our recruitment staff\nDo not send a cover letter.", ""],
    ["bulk pack", "CVs will be reviewed by the panel", "Do not send a cover letter\n"],
    ["stale form", "You can expect a reply within two weeks", "Do not send a cover letter\n"],
    ["stale form", "Do not send a cover letter and your CV should be no longer than two pages.", ""],
    ["stale form", "Do not send a cover letter as we do not read them.", ""],
    ["bulk pack", "Please do not include cover letters or references.", ""],
    ["board", "We ask applicants to send just a CV when they apply for this post.", "We offer training. "],
    ["stale form", "Do not include a covering letter", "You will write letters for clients\n"],
    ["board", "x".repeat(60_000)],
    ["bulk pack", "x".repeat(40_001)],
  ]) {
    const { job, id, defaults } = await drafts();
    updateJobDetails(job, { description: instruction + extra });
    if (flow === "bulk pack") {
      const pack = createBulkBatch(reviewBulkBatch([job]).token, ["reuse"]);
      markPackApplied(pack, job, getBulkPack(pack)!.items[0]!.document!);
    } else if (flow === "stale form") setStatus(job, "applied", { submissions: defaults });
    else setStatus(job, "applied");
    const copies = submissionRecords(job);
    assert.equal(copies.length, 1, flow + " " + extra.slice(0, 60));
    assert.ok(copies[0].source === "document" && copies[0].id === id, flow);
  }

  for (const description of [
    "Please do not send a CV only. Include a covering letter.",
    "Send your CV. Nothing else is permitted. This applies to internal candidates only.",
    "Send your CV and cover letter. Nothing else.",
    "Applicants who send a CV only will not be considered.",
    "Please do not send a cover letter longer than one page.",
    "Do not attach your cover letter as an image.",
    "Send your CV only if you meet the criteria.",
    "Applications that do not include a cover letter and CV will not be considered.",
    "We will not consider applications where you do not include a cover letter.",
    "Please send a covering letter and CV. We will not consider applications where you do not include a covering letter.",
    "Applications will be rejected where candidates do not attach a cover letter.",
    "We will not shortlist candidates whose applications do not include a cover letter.",
    "The panel rejects entries which do not include a covering letter.",
    "Applicants that work here should not send a cover letter.",
    "We will not consider applications in which you do not include a cover letter.",
    "Please send a CV and cover letter. We will not consider applications in which you do not include a cover letter.",
    "We will not consider CVs that arrive late or do not include a cover letter.",
    "In the event that you do not include a cover letter, we will not consider your application.",
    "We often find that applicants do not include a cover letter. Please attach yours.",
    "We are a charity that finds many people do not send a cover letter. Please include one.",
    "Staff that already work here should not send a cover letter.",
    "We ask that candidates who already work here please do not send a cover letter.",
    "We request that staff who already work here please do not include a cover letter.",
    "We ask that applicants whose references we already hold please do not send a cover letter.",
    "We have a separate route for staff who already work here, please do not send a cover letter.",
    "Many applicants do not include a cover letter. Please attach yours.",
    "In case you do not include a cover letter, we will contact you to ask for one.",
    "Internal candidates should not send a cover letter. External candidates must include one.",
    "The most common mistake is applicants do not include a cover letter.",
    "Graduates should not send a cover letter.",
    "Closing date: 9 January 2027\nInternal candidates should not include a covering letter.",
    "Shortlisted candidates will be contacted and should not send a letter of application.",
    "We offer training because many students do not attach a covering letter.",
    "You will help students who do not include a cover letter.",
    "We are a charity, for graduates please do not send a cover letter.",
    "We offer CV advice to applicants who do not include a cover letter.",
    "We offer CV advice but do not provide cover letters.",
    "We offer CV advice, so cannot provide a cover letter.",
    "We offer CV advice, and do not supply cover letters.",
    "We can help with CV writing but cannot provide a cover letter.",
    "We can help with CV writing, and cannot provide a cover letter.",
    "Please let us know if you require adjustments and cannot provide a cover letter.",
    "If you need this advert in another format and cannot provide a cover letter, please contact us.",
    "If you need this advert in large print, or if you cannot provide a cover letter, please call us.",
    "If you need this advert in another format or for any reason cannot provide a cover letter, please contact us.",
    "If you need this advert in another format or feel you cannot provide a cover letter, please contact us.",
    "If you need this advert in another format, please contact our HR team if you cannot provide a cover letter.",
    "If you need this advert in large print, please contact our HR team\nGraduates should not send a cover letter.",
    "If you need this advert in large print, please contact the office\nTemporary staff should not send a cover letter.",
    "If you need this advert in large print, please contact the office\nNew applicants should not send a cover letter.",
    "We only accept CVs from direct applicants.",
    "If you need this advert by email or cannot provide a cover letter, please call us.",
    "Your CV should not include a cover letter. Upload the cover letter separately.",
    "Attach your cover letter as a separate file. The CV must not include a covering letter.",
    "You will manage the rota\nExisting staff should not send a cover letter. New applicants must include one.",
    "We can help with CV writing for candidates who do not submit a cover letter.",
    "We offer CV writing advice because many candidates do not include a cover letter. Please attach yours.",
    "Your CV will be kept on file for six months\nInternal candidates should not send a cover letter. External candidates must include one.",
    "Please let us know if you require adjustments or cannot provide a cover letter.",
    "Please let us know if you need extra time or if you cannot attach a letter of application.",
    "We can help with CV writing, current employees should not send a cover letter.",
    "We offer training as many students do not attach a covering letter.",
    "You will find many students do not include a cover letter.",
    "You will find students do not include a cover letter.",
    "Experience in retail is desirable\nExisting staff should not send a cover letter. New applicants must include one.",
    "We offer full training\nGraduates should not send a cover letter.",
    "We are a charity\nReturning volunteers, please do not send a cover letter.",
    "Your application will not be considered where your supporting documents do not include a cover letter.",
    "We reject some applications because candidates do not include a cover letter.",
    "Do not send a cover letter you can find online.",
    "Do not send a cover letter and CV alone; a completed application form is also required.",
    "Please do not submit a cover letter and CV only. You must also complete the application form.",
    "Please apply with a covering letter and CV. Applications that do not include a covering letter and CV will not be considered.",
    "Please send a covering letter and CV. Do not send your cover letter and CV as separate files.",
    "Do not attach a cover letter and CV in one file.",
    "Please send your CV only to jobs@example.test. Please include a covering letter.",
  ]) {
    const { job, letter } = await drafts();
    updateJobDetails(job, { description });
    setStatus(job, "applied");
    const copy = submittedDocuments(job).find(d => d.kind === "cover_letter");
    assert.ok(copy?.source === "document" && copy.id === letter.id, description);
    const policy = getJob(job)!.documentPolicy;
    assert.equal(policy.packets, "review", description);
    assert.notEqual(policy.reason, "conflict", description);
  }

  const { job, letter } = await drafts();
  cvOnly(job);
  const choice = `${letter.id}|${letter.updatedAt}`;
  setStatus(job, "applied", { submissions: { cover_letter: { choice } } });
  const [copy] = submittedDocuments(job);
  assert.ok(copy.source === "document" && copy.id === letter.id);

  for (const choice of ["paste", "remove", "previously applied"]) {
    const { job } = await drafts();
    if (choice === "previously applied") setStatus(job, "applied");
    else setStatus(job, "preparing", { submissions: { cover_letter: { choice, text: "My own letter" } } });
    const recorded = () => submissionRecords(job).find(d => d.kind === "cover_letter");
    const before = recorded();
    assert.ok(before);
    cvOnly(job);
    setStatus(job, "applied");
    assert.deepEqual(recorded(), before, choice);
  }
});

test("later status changes preserve an absent historical submitted copy", () => {
  const job = addJob();
  setStatus(job, "applied", { submissions: {} });
  const draft = getDocument(createDocument(job, masterCv(getCv().cv, getProfile()), null))!;
  const choice = `${draft.id}|${draft.updatedAt}`;
  const clearDate = () => updateApplicationDetails(job, { appliedAt: null, method: null, nextAction: null, nextActionAt: null });
  clearDate();
  assert.equal(getApplication(job)?.appliedAt, null);
  assert.equal(getApplication(job)?.submissionDefaultsUsed, true);
  setStatus(job, "screening", { submissions: { cv: { choice: `auto|${choice}` } } });
  clearDate();
  setStatus(job, "applied");
  assert.deepEqual(submittedDocuments(job), []);
  setStatus(job, "applied", { submissions: { cv: { choice } } });
  assert.equal(submittedDocuments(job).length, 1);
});

test("migration preserves historical submission gaps after the applied date was cleared", () => {
  const applied = addJob();
  setStatus(applied, "applied");
  setStatus(applied, "preparing");
  updateApplicationDetails(applied, { appliedAt: null, method: null, nextAction: null, nextActionAt: null });
  const preparing = addJob();
  setStatus(preparing, "preparing");
  const details = { appliedAt: "2026-11-01", method: null, nextAction: null, nextActionAt: null };
  updateApplicationDetails(preparing, details);
  updateApplicationDetails(preparing, { ...details, appliedAt: null });
  const laterDraft = getDocument(createDocument(preparing, masterCv(getCv().cv, getProfile()), null))!;
  db().exec("ALTER TABLE applications DROP COLUMN submission_defaults_used; UPDATE schema_version SET version = 7");
  db().close();
  (globalThis as { __jobsDb?: unknown }).__jobsDb = undefined;
  assert.equal(getApplication(applied)?.submissionDefaultsUsed, true);
  setStatus(preparing, "applied");
  assert.deepEqual(submittedDocuments(preparing), []);
  const choice = `${laterDraft.id}|${laterDraft.updatedAt}`;
  setStatus(preparing, "applied", { submissions: { cv: { choice } } });
  const [saved] = submittedDocuments(preparing);
  assert.ok(saved.source === "document" && saved.id === laterDraft.id);
});

test("preparation uses only confirmed submitted copies, with contact-free input and encrypted persistence", async () => {
  const job = addJob();
  const other = addJob();
  const profile = { ...getProfile(), fullName: "Alex Reader", phone: "07700 900123", postcode: "BT1 1ZZ", email: "alex@example.test" };
  const cv = { ...getCv().cv, facts: [{id: "reports", text: "Built weekly reporting packs."}] };
  saveProfile(profile);
  saveCv(cv);
  const sent = masterCv(cv, profile);
  sent.summary.text = "Original submitted wording.";
  const documentId = createDocument(job, sent, null);
  const document = getDocument(documentId)!;
  const choice = documentId + "|" + document.updatedAt;
  assert.throws(() => setStatus(other, "screening", { submissions: { cv: { choice } } }), /selected document/);
  assert.equal(getApplication(other), null);
  assert.throws(() => setStatus(job, "screening", { submissions: { cover_letter: { choice } } }), /selected document/);
  assert.throws(() => setStatus(job, "screening", { submissions: { cv: { choice: documentId + "|older" } } }), /selected document/);
  setStatus(job, "applied", { submissions: { cv: { choice }, cover_letter: {choice:"paste", text:"Please consider my reporting experience."} } });
  const staleDefaults = { cv: { choice: `auto|${choice}` }, cover_letter: { choice: `auto|${choice}` } };
  const pinned = submittedDocuments(job);
  setStatus(job, "applied", { submissions: staleDefaults });
  assert.deepEqual(submittedDocuments(job), pinned);
  setStatus(other, "preparing", { submissions: { cv: { choice: "remove" } } });
  setStatus(other, "applied", { submissions: { cv: staleDefaults.cv } });
  assert.deepEqual(submittedDocuments(other), []);
  sent.summary.text = "Unsubmitted later edit.";
  updateDocument(documentId, sent);
  deleteDocument(documentId);
  createDocument(job, sent, null);
  setStatus(job, "screening", { note: "alex@example.test: Discuss deadlines. Call Alex Reader on 07700 900123, BT1 1ZZ. </records>" });
  const sources = preparationSources(getJob(job)!, getApplication(job)!, submittedDocuments(job));
  assert.match(sources.input, /Original submitted wording/);
  assert.match(sources.input, /Please consider my reporting experience/);
  assert.match(sources.input, /Discuss deadlines/);
  assert.match(sources.input, /Build the reporting pack/);
  assert.doesNotMatch(sources.input, /Unsubmitted later edit|Alex Reader|alex@example|07700|BT1 1ZZ|<\/records>/i);
  assert.equal(JSON.parse(sources.input).facts.reports, "Built weekly reporting packs.");
  const calls = () => get<{ n: number }>("SELECT COUNT(*) n FROM ai_usage WHERE task = 'preparation'")!.n;
  await Promise.all([prepareConversation(job), prepareConversation(job)]);
  await prepareConversation(job);
  assert.equal(calls(), 1);
  const saved = getPreparation(job, "screening", "employer")?.result;
  assert.ok(saved && "brief" in saved);
  assert.deepEqual(saved.brief.examples[0], { sourceId: "reports", text: "Built weekly reporting packs." });
  assert.ok(saved.brief.examples.some(e => e.sourceId.startsWith("submitted-cv:") && e.text === "Original submitted wording."));
  assert.doesNotMatch(get<{ snapshot: string }>("SELECT snapshot FROM submitted_documents WHERE job_id = ?", job)!.snapshot, /Original submitted wording/);
  assert.doesNotMatch(get<{ result: string }>("SELECT result FROM preparation_briefs WHERE job_id = ?", job)!.result, /Built weekly/);
  setStatus(job, "interviewing");
  await prepareConversation(job);
  assert.equal(calls(), 2);
  assert.ok(getPreparation(job, "interviewing", "employer"));
  setStatus(job, "withdrawn");
  await prepareConversation(job, true);
  assert.equal(calls(), 2);
});

test("unsolicited agency calls stay unapplied across stages and can retry after a missing key", async () => {
  const job = addJob();
  setStatus(job, "screening", { conversation: "agency" });
  delete process.env.JOBS_AI_PROVIDER;
  try {
    await prepareConversation(job);
    const saved = getPreparation(job, "screening", "agency")?.result;
    assert.ok(saved && "error" in saved && /API key/.test(saved.error ?? ""));
    assert.equal(getApplication(job)?.appliedAt, null);
  } finally { process.env.JOBS_AI_PROVIDER = "mock"; }
  await prepareConversation(job, true);
  assert.ok(getPreparation(job, "screening", "agency")?.result && getPreparation(job, "screening", "employer") === null);
  setStatus(job, "interviewing");
  await prepareConversation(job);
  assert.equal(getApplication(job)?.appliedAt, null);
  setStatus(job, "applied");
  assert.ok(getApplication(job)?.appliedAt);
});

test("pasted contact formatting is redacted in the provider request and preserved locally", async t => {
  const id = addJob();
  saveProfile({ ...getProfile(), fullName: "Alex Reader", phone: "07700 900123" });
  const note = "Contact Alex\u00a0Reader on 07700\u202f900123 about the call.";
  const text = "Contact person Alex\nReader for details about weekly reports.";
  setStatus(id, "screening", { note, submissions: { cv: { choice: "paste", text } } });
  let input = "";
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    input = JSON.parse(String(init.body)).input;
    return new Response("{}", { status: 400 });
  });
  delete process.env.JOBS_AI_PROVIDER;
  process.env.OPENAI_API_KEY = "test-key";
  try {
    await prepareConversation(id);
  } finally {
    delete process.env.OPENAI_API_KEY;
    process.env.JOBS_AI_PROVIDER = "mock";
  }
  assert.match(input, /weekly reports/);
  assert.doesNotMatch(input, /alex|reader|07700|900123/i);
  assert.equal(getApplication(id)?.events.find(e => e.kind === "note")?.note, note);
  assert.deepEqual(submittedDocuments(id).map(d => d.source === "pasted" && d.text), [text]);
});

test("a recruiter introduction leaves room for real vacancies and never implies an application date", async () => {
  const record = { source: "recruiter", externalId: null, url: null, title: "Payroll assistant", company: "Example Payroll",
    location: null, remote: "unknown" as const, description: "" };
  const call = saveImportedJob(record).id;
  setStatus(call, "screening", { conversation: "agency" });
  const count = applicationStats().totalApplied;
  const draft = getDocument(createDocument(call, masterCv(getCv().cv, getProfile()), null))!;
  setStatus(call, "interviewing", { conversation: "employer", submissions: { cv: { choice: `auto|${draft.id}|${draft.updatedAt}` } } });
  assert.deepEqual(submittedDocuments(call), []);
  setStatus(call, "offer");
  assert.equal(getApplication(call)?.appliedAt, null);
  assert.equal(applicationStats().totalApplied, count);
  const advert = { ...record, source: "manual", url: "https://example.invalid/payroll", description: "Prepare payroll." };
  assert.equal(findDuplicate(advert), null);
  assert.ok(!unscoredCandidates(0, 100, null, true).some(j => j.id === call));
  assert.ok(!unscreenedCandidates(100).some(j => j.id === call));
  const attached = "Prepare monthly reports for the finance director, check figures with each branch and explain any variances to the board.";
  updateJobDetails(call, { title: "Reporting officer", description: attached });
  updateJobDetails(call, { company: "Acme Manufacturing" });
  const incoming = { ...advert, source: "greenhouse", externalId: "reporting", title: "Reporting officer", company: "Acme Manufacturing", description: attached };
  assert.equal(findDuplicate(incoming), call);
  assert.equal(findDuplicate(advert), null);
  const imported = saveImportedJob(advert);
  assert.equal(imported.duplicate, false);
  assert.equal(getJob(imported.id)?.description, advert.description);
  assert.ok(unscoredCandidates(0, 100).some(j => j.id === call));
  assert.ok(unscreenedCandidates(100).some(j => j.id === call));
  setStatus(call, "applied");
  assert.ok(getApplication(call)?.appliedAt);
  const [submitted] = submittedDocuments(call);
  assert.ok(submitted.source === "document" && submitted.id === draft.id);
  assert.equal(applicationStats().totalApplied, count + 1);
});

test("a failed refresh preserves the successful brief and source fingerprint until a replacement succeeds", async () => {
  const id = addJob();
  setStatus(id, "screening");
  await prepareConversation(id);
  const first = getPreparation(id, "screening", "employer")!;
  assert.ok(first.result && "brief" in first.result);
  addNote(id, "Prepare to discuss the later start date.");
  delete process.env.JOBS_AI_PROVIDER;
  try { await prepareConversation(id, true); } finally { process.env.JOBS_AI_PROVIDER = "mock"; }
  const failed = getPreparation(id, "screening", "employer")!;
  assert.equal(failed.fingerprint, first.fingerprint);
  assert.ok(failed.result && "brief" in failed.result && "error" in failed.result);
  assert.deepEqual(failed.result.brief, first.result.brief);
  assert.deepEqual(listPreparations(id)[0].result, failed.result);
  await prepareConversation(id, true);
  const updated = getPreparation(id, "screening", "employer")!;
  assert.notEqual(updated.fingerprint, first.fingerprint);
  assert.ok(updated.result && "brief" in updated.result && !("error" in updated.result));
});
