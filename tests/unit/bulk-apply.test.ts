import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { candidateCv } from "../fixtures/cv-grounding";
import { unzip } from "../fixtures/unzip";
import type { TailoredCv } from "../../src/lib/cv/doc-types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-bulk-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[key];

// Imports follow isolation setup: no production database or encryption key is opened.
const { all, db, get, run } = await import("../../src/lib/db");
const { getApplication, setStatus } = await import("../../src/lib/applications");
const { bulkBlocker, bulkPackFiles, createBulkBatch, followRevision, getBulkPack, markPackApplied, recentBulkPacks, retryBulkBatch, runBulkQueue, uniqueNames } =
  await import("../../src/lib/bulk-apply");
const { MAX_BULK_JOBS, packCounts } = await import("../../src/lib/bulk-pack");
const { reviseCv, tailorCv } = await import("../../src/lib/cv/generate");
const { deleteDocument, getDocument, jobsWithCv, listDocuments, updateDocument } = await import("../../src/lib/documents");
const { deleteJob, insertJob, updateJobDetails } = await import("../../src/lib/jobs");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { saveConfig, setSecret } = await import("../../src/lib/settings");
const { cleanupStaleRuns } = await import("../../src/lib/sources");
const { submittedDocuments } = await import("../../src/lib/submissions");
const { ProfileSchema, emptyCv } = await import("../../src/lib/types");
const { zip } = await import("../../src/lib/zip");

const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

let sequence = 0;
function addJob(title: string, company: string | null = "Example") {
  return insertJob({
    source: "manual", externalId: null, url: `https://example.invalid/${++sequence}`, title, company,
    location: "Bangor", remote: "onsite", description: `${title}. Help with administration and events.`,
  }, { locationOk: true, filterReason: null, prescore: 40, coverLetterRequested: null });
}
const statuses = (id: string) => getBulkPack(id)!.items.map(i => i.status);
const calls = (task: string) => get<{ n: number }>("SELECT COUNT(*) AS n FROM ai_usage WHERE task = ?", task)!.n;

beforeEach(() => {
  globalThis.fetch = originalFetch;
  process.env.JOBS_AI_PROVIDER = "mock";
  setSecret("openai_api_key", null);
  for (const table of ["bulk_apply_batches", "jobs", "ai_usage"]) run(`DELETE FROM ${table}`);
  saveCv(candidateCv);
  saveProfile(ProfileSchema.parse({ fullName: "Test Candidate" }));
  saveConfig(c => { c.ai.monthlyBudgetUsd = 20; c.ai.autoVerify = true; });
});

/** Use the real provider adapter, answering every request locally. `reply` sees the advert title of each CV request. */
function provider(reply: (title: string) => Response | void | Promise<Response | void>, tokens = 0) {
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "sk-test-not-a-real-key");
  saveConfig(c => { for (const task of ["cv_tailor", "verify"] as const) c.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none" }; });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    const req = JSON.parse(String(init?.body)) as { input: string; text: { format: { name: string } } };
    let data: unknown;
    if (req.text.format.name === "fact_check") {
      data = { results: [...req.input.matchAll(/<statement id="([^"]+)">/g)].map(m => ({ id: m[1], verdict: "supported", explanation: "" })) };
    } else {
      const title = req.input.match(/(Role [A-Z0-9]+)/)![1]!;
      const response = await reply(title);
      if (response) return response;
      data = {
        headline: { text: "Law graduate", sourceIds: ["headline"] }, summary: { text: candidateCv.summary, sourceIds: ["summary"] },
        experience: [], projects: [], skillIds: [], extraSkills: [], notes: [], gaps: [],
      };
    }
    return Response.json({
      id: "resp_test", object: "response", status: "completed", model: "gpt-6.1-terra",
      output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }] }],
      usage: { input_tokens: tokens, output_tokens: 0, total_tokens: tokens },
    });
  };
}
const refused = (status: number) => Response.json({ error: { message: "Synthetic provider failure" } }, { status });

test("a batch needs a CV, a name and a model key, and between one job and the limit", () => {
  const job = addJob("Role A");
  assert.throws(() => createBulkBatch([]), /at least one/);
  assert.throws(() => createBulkBatch(["missing"]), /no longer in your list/);
  assert.throws(() => createBulkBatch(Array.from({ length: MAX_BULK_JOBS + 1 }, (_, i) => String(i))), /up to 20/);
  // Repeats don't count towards the limit, and a job deleted in another tab doesn't block the others.
  const id = createBulkBatch([...Array<string>(30).fill(job), "deleted-elsewhere"]);
  assert.deepEqual(getBulkPack(id)!.items.map(i => i.jobId), [job]);
  assert.equal(getBulkPack("missing"), null);

  delete process.env.JOBS_AI_PROVIDER;
  assert.equal(bulkBlocker()?.href, "/settings?tab=ai");
  assert.throws(() => createBulkBatch([job]), /no API key/);
  process.env.JOBS_AI_PROVIDER = "mock";
  saveProfile(ProfileSchema.parse({}));
  assert.equal(bulkBlocker()?.href, "/profile?tab=details");
  saveCv(emptyCv());
  assert.equal(bulkBlocker()?.href, "/profile?tab=cv");
  assert.throws(() => createBulkBatch([job]), /Add your CV/);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_apply_batches")!.n, 1, "rejected requests leave nothing behind");
});

test("every CV goes through the checked, encrypted tailoring pipeline and is logged", async () => {
  const jobs = Array.from({ length: 5 }, (_, i) => addJob(`Role ${i}`));
  setStatus(jobs[1]!, "preparing");
  const id = createBulkBatch(jobs);
  assert.equal(getBulkPack(id)!.running, true);
  assert.deepEqual(new Set(statuses(id)), new Set(["queued"]));
  await runBulkQueue();
  const pack = getBulkPack(id)!;
  assert.equal(pack.running, false);
  assert.equal(pack.stopped, null);
  assert.deepEqual(pack.items.map(i => i.jobId), jobs, "the pack keeps the order chosen");
  assert.deepEqual(packCounts(pack.items), { total: 5, ready: 5, sendable: 5, toCheck: 0, retryable: 0, finished: 5, applied: 0 });
  assert.equal(calls("cv_tailor"), 5);
  assert.equal(calls("verify"), 5);
  for (const item of pack.items) {
    const doc = getDocument(item.document!.id)!;
    assert.equal(doc.jobId, item.jobId);
    assert.equal(doc.status, "draft", "nothing is approved on your behalf");
    assert.equal(doc.content.verification.deterministic, true);
    assert.equal(doc.content.verification.aiModel, "mock");
    assert.ok(!get<{ content: string }>("SELECT content FROM documents WHERE id = ?", doc.id)!.content.includes("Test Candidate"));
  }
  assert.ok(getApplication(jobs[1]!)!.events.some(e => e.kind === "document" && e.note === "Tailored CV created"));
  assert.equal(getApplication(jobs[0]!), null, "tailoring alone doesn't start tracking an application");
  const [summary] = recentBulkPacks();
  assert.deepEqual({ ...summary, createdAt: "" }, { id, createdAt: "", titles: jobs.map((_, i) => `Role ${i}`), ready: 5, active: 0, applied: 0 });
});

test("three CVs are written at a time across all packs, with no gap between jobs", async () => {
  let active = 0;
  let peak = 0;
  const order: string[] = [];
  provider(async title => {
    order.push(title);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 15));
    active--;
  });
  const first = createBulkBatch(["A", "B", "C", "D", "E"].map(n => addJob(`Role ${n}`)));
  const running = runBulkQueue();
  assert.deepEqual(statuses(first), ["running", "running", "running", "queued", "queued"]);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = createBulkBatch(["F", "G"].map(n => addJob(`Role ${n}`)));
  await Promise.all([running, runBulkQueue()]);
  assert.equal(peak, 3);
  assert.deepEqual(order, ["A", "B", "C", "D", "E", "F", "G"].map(n => `Role ${n}`));
  assert.deepEqual(new Set([...statuses(first), ...statuses(second)]), new Set(["ready"]));
});

test("one failure doesn't stop the others, and can be retried on its own or with the rest", async () => {
  const broken = new Set(["Role B", "Role D"]);
  provider(title => broken.has(title) ? refused(400) : undefined);
  const jobs = ["A", "B", "C", "D", "E"].map(n => addJob(`Role ${n}`));
  const id = createBulkBatch(jobs);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "failed", "ready", "failed", "ready"]);
  assert.match(getBulkPack(id)!.items[1]!.error!, /OpenAI error 400/);
  assert.equal(getBulkPack(id)!.stopped, null);
  const kept = getBulkPack(id)!.items[0]!.document!.id;

  broken.delete("Role B");
  assert.equal(retryBulkBatch(id, jobs[1]), 1);
  assert.deepEqual(statuses(id), ["ready", "queued", "ready", "failed", "ready"]);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "ready", "ready", "failed", "ready"]);
  broken.clear();
  assert.equal(retryBulkBatch(id), 1);
  await runBulkQueue();
  assert.deepEqual(new Set(statuses(id)), new Set(["ready"]));
  assert.equal(getBulkPack(id)!.items[0]!.document!.id, kept, "finished CVs are left alone");
  assert.equal(retryBulkBatch(id), 0);
  assert.equal(retryBulkBatch("missing"), 0);
});

test("reaching the monthly budget stops the batch, says why, and can be resumed", async () => {
  // Each reply costs more than the whole budget, so only the calls already in flight can finish.
  provider(() => {}, 10_000_000);
  saveConfig(c => { c.ai.monthlyBudgetUsd = 1; c.ai.autoVerify = false; });
  const id = createBulkBatch(["A", "B", "C", "D", "E", "F", "G", "H"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  const pack = getBulkPack(id)!;
  // Each of the three workers may be refused once before the rest of the queue is stopped.
  assert.deepEqual(pack.items.slice(0, 4).map(i => i.status), ["ready", "ready", "ready", "failed"]);
  assert.deepEqual(pack.items.slice(6).map(i => i.status), ["interrupted", "interrupted"]);
  assert.match(pack.stopped!, /Monthly AI budget of \$1\.00 reached/);
  assert.match(pack.items[7]!.error!, /^Not attempted: Monthly AI budget/);
  assert.equal(calls("cv_tailor"), 3);
  assert.equal(pack.running, false);

  saveConfig(c => { c.ai.monthlyBudgetUsd = 0; });
  assert.equal(retryBulkBatch(id), 5);
  assert.equal(getBulkPack(id)!.stopped, null);
  await runBulkQueue();
  assert.deepEqual(new Set(statuses(id)), new Set(["ready"]));
});

test("a rejected key, or a key or CV removed part-way, stops the rest of the batch", async () => {
  provider(() => refused(401));
  const jobs = ["A", "B", "C", "D", "E", "F", "G"].map(n => addJob(`Role ${n}`));
  const rejected = createBulkBatch(jobs);
  await runBulkQueue();
  assert.equal(statuses(rejected)[0], "failed");
  assert.equal(statuses(rejected)[6], "interrupted");
  assert.equal(calls("verify"), 0);
  assert.match(getBulkPack(rejected)!.stopped!, /rejected the API key/);

  provider(async title => { if (title === "Role A") setSecret("openai_api_key", null); });
  const removed = createBulkBatch(jobs);
  await runBulkQueue();
  assert.equal(statuses(removed)[6], "interrupted");
  assert.match(getBulkPack(removed)!.stopped!, /API key/);
  assert.throws(() => retryBulkBatch(removed), /no API key/);

  provider(async title => { if (title === "Role A") saveCv(emptyCv()); });
  const emptied = createBulkBatch(jobs);
  await runBulkQueue();
  assert.equal(statuses(emptied)[6], "interrupted");
  assert.match(getBulkPack(emptied)!.stopped!, /Add your CV/);
});

test("a restart marks unfinished CVs as interrupted, keeps finished ones and allows a retry", async () => {
  const id = createBulkBatch(["A", "B", "C"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  run("UPDATE bulk_apply_items SET status = 'running', document_id = NULL WHERE batch_id = ? AND position = 1", id);
  run("UPDATE bulk_apply_items SET status = 'queued', document_id = NULL WHERE batch_id = ? AND position = 2", id);
  assert.equal(getBulkPack(id)!.running, true);
  cleanupStaleRuns();
  assert.deepEqual(statuses(id), ["ready", "interrupted", "interrupted"]);
  assert.equal(getBulkPack(id)!.running, false);
  assert.match(getBulkPack(id)!.items[1]!.error!, /restarted/);
  assert.equal(retryBulkBatch(id), 2);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "ready", "ready"]);
});

test("the same job in two running packs is written and paid for once", async () => {
  provider(() => new Promise(resolve => setTimeout(resolve, 15)));
  const [a, b] = [addJob("Role A"), addJob("Role B")];
  const first = createBulkBatch([a, b]);
  const running = runBulkQueue();
  const second = createBulkBatch([a, b]);
  await Promise.all([running, runBulkQueue()]);
  assert.equal(calls("cv_tailor"), 2);
  const docs = (id: string) => getBulkPack(id)!.items.map(i => i.document!.id);
  assert.deepEqual(docs(first), docs(second));
});

test("existing CVs are replaced with a fresh draft unless you ask to reuse them", async () => {
  const [a, b] = [addJob("Role A"), addJob("Role B")];
  const final = await tailorCv(a);
  updateDocument(final, getDocument(final)!.content, "final");
  await new Promise(resolve => setTimeout(resolve, 5));
  await tailorCv(a);
  assert.deepEqual(jobsWithCv([a, b]), new Set([a]));
  await new Promise(resolve => setTimeout(resolve, 5));

  const reuse = createBulkBatch([a, b], true);
  assert.deepEqual(statuses(reuse), ["ready", "queued"]);
  await runBulkQueue();
  assert.equal(getBulkPack(reuse)!.items[0]!.document!.id, final, "your approved version is preferred to a newer draft");
  assert.equal(calls("cv_tailor"), 3);

  const fresh = createBulkBatch([a]);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 4);
  assert.notEqual(getBulkPack(fresh)!.items[0]!.document!.id, final);
  assert.equal(listDocuments(a).length, 3, "earlier drafts are kept");
});

test("packs follow new drafts and survive deleted documents and jobs", async () => {
  const [a, b] = [addJob("Role A"), addJob("Role B")];
  const id = createBulkBatch([a, b]);
  await runBulkQueue();
  const draft = getBulkPack(id)!.items[0]!.document!.id;
  const next = await reviseCv(draft, [{ about: "Events", text: "I ran the annual book sale." }]);
  followRevision(draft, next);
  assert.equal(getBulkPack(id)!.items[0]!.document!.id, next);
  assert.equal(getBulkPack(id)!.items[0]!.document!.draft, 2);

  deleteDocument(next);
  const item = getBulkPack(id)!.items[0]!;
  assert.equal(item.status, "failed");
  assert.equal(item.error, "This CV was deleted.");
  assert.equal(retryBulkBatch(id, a), 1);
  await runBulkQueue();
  assert.equal(getBulkPack(id)!.items[0]!.status, "ready");

  // Deleted while queued: nothing is written for it and the pack still finishes.
  const queued = createBulkBatch([a, b]);
  deleteJob(b);
  await runBulkQueue();
  assert.deepEqual(getBulkPack(queued)!.items.map(i => [i.jobId, i.status]), [[a, "ready"]]);
  deleteJob(a);
  assert.deepEqual(getBulkPack(queued)!.items, []);
  assert.deepEqual(recentBulkPacks(), [], "empty packs aren't listed");
});

/** Put an unresolved verification error on a pack's CV, as a failed fact-check would. */
function flag(documentId: string) {
  const doc = getDocument(documentId)!;
  const content = structuredClone(doc.content) as TailoredCv;
  content.summary = { ...content.summary, origin: "ai", flags: [{ kind: "ai_unsupported", severity: "error", message: "Fact-check: not in the CV" }] };
  updateDocument(documentId, content);
}

test("the ZIP holds each CV that is ready to send, with distinct names, and leaves flagged ones out", async () => {
  const id = createBulkBatch([addJob("Role A", "Acme"), addJob("Role B", "ACME"), addJob("Role C", "Acme"), addJob("Role D", null), addJob("Role E", "Flagged Ltd")]);
  assert.deepEqual(await bulkPackFiles(getBulkPack(id)!, "docx"), [], "nothing to download yet");
  await runBulkQueue();
  flag(getBulkPack(id)!.items[4]!.document!.id);
  const pack = getBulkPack(id)!;
  assert.equal(pack.items[4]!.status, "ready");
  assert.equal(pack.items[4]!.document!.errors, 1);
  assert.deepEqual(packCounts(pack.items), { total: 5, ready: 5, sendable: 4, toCheck: 1, retryable: 0, finished: 5, applied: 0 });

  const files = unzip(zip(await bulkPackFiles(pack, "docx")));
  assert.deepEqual(files.map(f => f.name), ["Test-Candidate-CV-Acme.docx", "Test-Candidate-CV-ACME_2.docx", "Test-Candidate-CV-Acme_3.docx", "Test-Candidate-CV.docx"]);
  for (const { data } of files) {
    const document = unzip(data).find(f => f.name === "word/document.xml")!;
    assert.match(document.data.toString(), /Test Candidate/);
    assert.match(document.data.toString(), /Law with Criminology LLB/);
  }
  assert.deepEqual(uniqueNames([]), []);
});

test("marking as applied freezes the CV shown and refuses stale, flagged or repeated requests", async () => {
  const [a, b, c] = [addJob("Role A"), addJob("Role B"), addJob("Role C")];
  const id = createBulkBatch([a, b, c]);
  assert.throws(() => markPackApplied(id, a, "x"), /no longer in the pack/);
  await runBulkQueue();
  const [first, second, third] = getBulkPack(id)!.items.map(i => i.document!);
  setStatus(a, "preparing");
  // Your approved draft would normally be suggested, but the pack records what it showed.
  await new Promise(resolve => setTimeout(resolve, 5));
  const other = await tailorCv(a);
  updateDocument(other, getDocument(other)!.content, "final");

  assert.throws(() => markPackApplied(id, a, "2020-01-01T00:00:00.000Z"), /has changed/);
  assert.equal(getApplication(a)!.status, "preparing");
  markPackApplied(id, a, first!.version);
  const app = getApplication(a)!;
  assert.equal(app.status, "applied");
  assert.ok(app.appliedAt && app.nextActionAt);
  const [copy] = submittedDocuments(a);
  assert.ok(copy?.source === "document" && copy.id === first!.id);
  updateJobDetails(a, { title: "Renamed role" });
  assert.equal(getBulkPack(id)!.items[0]!.applicationStatus, "applied");
  assert.equal(recentBulkPacks()[0]!.applied, 1);

  setStatus(a, "interviewing");
  assert.throws(() => markPackApplied(id, a, first!.version), /Already tracked as interviewing/i);
  assert.equal(getApplication(a)!.status, "interviewing", "a stale tab can't move an application backwards");

  flag(second!.id);
  assert.throws(() => markPackApplied(id, b, getBulkPack(id)!.items[1]!.document!.version), /Fix the statements/);
  assert.equal(getApplication(b), null);
  assert.throws(() => markPackApplied("missing", c, third!.version), /no longer in the pack/);
  assert.equal(all("SELECT 1 FROM applications").length, 1);
});
