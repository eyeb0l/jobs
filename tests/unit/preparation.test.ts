import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { getApplication, setStatus } from "../../src/lib/applications";
import { masterCv } from "../../src/lib/cv/master";
import { createDocument, deleteDocument, getDocument, updateDocument } from "../../src/lib/documents";
import { db, get } from "../../src/lib/db";
import { getJob, insertJob } from "../../src/lib/jobs";
import { getPreparation, prepareConversation, preparationSources } from "../../src/lib/preparation";
import { getCv, getProfile, saveCv, saveProfile } from "../../src/lib/profile";
import { submittedDocuments } from "../../src/lib/submissions";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-preparation-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
process.env.JOBS_AI_PROVIDER = "mock";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

function addJob() {
  return insertJob({ title: "Analyst", company: "Example", source: "manual", location: null, remote: "unknown",
    url: null, externalId: null, description: "Build the reporting pack." },
  { locationOk: true, prescore: null, filterReason: null, coverLetterRequested: null });
}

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
    assert.ok(saved && "error" in saved && /API key/.test(saved.error));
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
