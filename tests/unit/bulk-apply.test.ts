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
const { getApplication, setStatus, updateApplicationDetails } = await import("../../src/lib/applications");
const { bulkBlocker, bulkPackFiles, createBulkBatch: confirmBatch, followRevision, getBulkPack, markPackApplied, packCv, recentBulkPacks, runBulkQueue, uniqueNames } =
  await import("../../src/lib/bulk-apply");
const { reviewBulkBatch } = await import("../../src/lib/bulk-review");
const { MAX_BULK_JOBS, canRetry, newCvCost, packCounts, pollDelay } = await import("../../src/lib/bulk-pack");
const { reviseCv, tailorCv } = await import("../../src/lib/cv/generate");
const { deleteDocument, getDocument, listDocuments, updateDocument } = await import("../../src/lib/documents");
const { deleteJob, getJob, insertJob, listJobs, updateJobDetails } = await import("../../src/lib/jobs");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { getConfig, saveConfig, setSecret } = await import("../../src/lib/settings");
const { cleanupStaleRuns } = await import("../../src/lib/sources");
const { submissionRecords, submittedDocuments } = await import("../../src/lib/submissions");
const { ProfileSchema, emptyCv } = await import("../../src/lib/types");
const { zip } = await import("../../src/lib/zip");

// This disposable WAL database tests transactions and clean reopens, not power loss.
db().exec("PRAGMA synchronous = NORMAL");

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
// Most queue tests confirm every selected job. The review-specific tests below exercise other choices.
function createBulkBatch(jobIds: string[], reuse = false) {
  const review = reviewBulkBatch(jobIds);
  return confirmBatch(review.token, review.items.map(item => reuse && item.cv ? "reuse" : "new"));
}
function retryBulkBatch(batch: string, job?: string) {
  const ids = getBulkPack(batch)?.items.filter(i => canRetry(i) && (!job || job === i.jobId)).map(i => i.jobId);
  if (!ids?.length) return 0;
  const review = reviewBulkBatch(ids, batch);
  assert.equal(confirmBatch(review.token, ids.map(() => "new")), batch);
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_apply_items WHERE batch_id = ? AND status = 'queued' AND job_id IN (SELECT value FROM json_each(?))", batch, JSON.stringify(ids))!.n;
}
const statuses = (id: string) => getBulkPack(id)!.items.map(i => i.status);
const calls = (task: string) => get<{ n: number }>("SELECT COUNT(*) AS n FROM ai_usage WHERE task = ?", task)!.n;

beforeEach(() => {
  globalThis.fetch = originalFetch;
  process.env.JOBS_AI_PROVIDER = "mock";
  setSecret("openai_api_key", null);
  setSecret("anthropic_api_key", null);
  for (const table of ["bulk_apply_batches", "auto_apply_attempts", "jobs", "ai_usage"]) run(`DELETE FROM ${table}`);
  saveCv(candidateCv);
  saveProfile(ProfileSchema.parse({ fullName: "Test Candidate" }));
  saveConfig(c => { c.ai.monthlyBudgetUsd = 20; c.ai.autoVerify = true; });
});

/**
 * Use the real provider adapter, answering every request locally. `reply` sees the advert title of each CV request.
 * With `check`, fact-checking has its own provider and key. That answers instead, supporting every statement unless told otherwise.
 */
function provider(reply: (title: string) => Response | void | Promise<Response | void>, tokens = 0, check?: () => Response | void) {
  const supported = (input: string) => ({ results: [...input.matchAll(/<statement id="([^"]+)">/g)].map(m => ({ id: m[1], verdict: "supported", explanation: "" })) });
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "sk-test-not-a-real-key");
  saveConfig(c => { for (const task of ["cv_tailor", "verify"] as const) c.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none", fast: false }; });
  if (check) {
    setSecret("anthropic_api_key", "sk-ant-test-not-a-real-key");
    saveConfig(c => { c.ai.routes.verify = { model: "claude-haiku-5-5", effort: "low", fast: false }; });
  }
  globalThis.fetch = async (url, init) => {
    if (check && new URL(String(url)).host === "api.anthropic.com") {
      const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      return check() ?? Response.json({
        id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify(supported(messages[0]!.content)) }], usage: { input_tokens: 0, output_tokens: 0 },
      });
    }
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    const req = JSON.parse(String(init?.body)) as { input: string; text: { format: { name: string } } };
    let data: unknown;
    if (req.text.format.name === "fact_check") {
      data = supported(req.input);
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
  // Repeats are collapsed. A removed job can be dropped from the review without losing the rest.
  const review = reviewBulkBatch([job, job, "deleted-elsewhere"]);
  assert.equal(review.items.length, 2);
  assert.throws(() => confirmBatch(review.token, ["new", "new"]), /no longer in your list/);
  const id = confirmBatch(review.token, ["new", "remove"]);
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

test("a local pack estimate follows the advert, fast pricing, optional checker and reuse choices", async t => {
  const previous = getConfig().ai;
  t.after(() => { saveConfig(c => { c.ai = previous; }); });
  const jobs = [addJob("Reporting"), addJob("Planning")];
  const [a, b] = jobs;
  await tailorCv(a!);
  assert.deepEqual(reviewBulkBatch(jobs).items.map(i => i.usd), [0, 0]);
  delete process.env.JOBS_AI_PROVIDER;
  saveConfig(c => {
    c.ai.routes.cv_tailor = { model: "gpt-6.1-terra", effort: "low", fast: false };
    c.ai.routes.verify = { model: "claude-haiku-5-5", effort: "low", fast: false };
    c.ai.autoVerify = false;
  });
  const standard = reviewBulkBatch(jobs);
  const writing = standard.items[0]!.usd;
  assert.ok(writing > 12000 * 5 / 1e6, "writer input plus all 12,000 output tokens");
  assert.equal(standard.checker, null);
  assert.equal(standard.remaining, 20);
  saveConfig(c => { c.ai.routes.cv_tailor.fast = true; });
  const fast = reviewBulkBatch(jobs);
  assert.match(fast.writer, /fast/);
  assert.equal(fast.items[0]!.usd, writing * 2);
  saveConfig(c => { c.ai.autoVerify = true; });
  const checked = reviewBulkBatch(jobs);
  assert.match(checked.checker!, /Haiku/);
  assert.ok(checked.items[0]!.usd - fast.items[0]!.usd > 8000 * 0.5 / 1e6, "checker input and output priced separately");
  assert.equal(newCvCost(checked.items, new Set([a!])), checked.items[1]!.usd);
  assert.equal(newCvCost(checked.items.slice(0, 1), new Set([a!])), 0);
  updateJobDetails(b!, { description: "Manage records. ".repeat(300) });
  const longer = reviewBulkBatch(jobs);
  assert.ok(longer.items[1]!.usd > checked.items[1]!.usd);
  assert.equal(longer.items[0]!.usd, checked.items[0]!.usd);
  assert.equal(calls("cv_tailor"), 1);
  assert.equal(calls("verify"), 1, "the two initial mock calls are the only usage");
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
});

test("missing API keys permit explicit reuse only, with no fallback to writing", async () => {
  const job = addJob("Existing CV"), other = addJob("No CV");
  const doc = await tailorCv(job);
  delete process.env.JOBS_AI_PROVIDER;
  const review = reviewBulkBatch([job, other]);
  assert.throws(() => confirmBatch(review.token, ["reuse", "new"]), /no API key/);
  assert.throws(() => confirmBatch(review.token, ["new", "remove"]), /no API key/);
  assert.throws(() => confirmBatch(review.token, ["reuse", "reuse"]), /changed/);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
  const pack = confirmBatch(review.token, ["reuse", "remove"]);
  assert.deepEqual(statuses(pack), ["ready"]);
  assert.equal(getBulkPack(pack)!.items[0]!.document!.id, doc);
  assert.equal(calls("cv_tailor"), 1);
});

test("reviewing twenty jobs is free, keeps their order and confirms at most once", async () => {
  const jobs = Array.from({ length: MAX_BULK_JOBS }, (_, i) => addJob(`Role ${i}`));
  const review = reviewBulkBatch(jobs);
  assert.deepEqual(review.items.map(item => item.id), jobs);
  assert.equal(review.items.every(item => !item.blocked && !item.cv), true);
  assert.equal(review.mock, true);
  assert.doesNotMatch(JSON.stringify(review), /Test Candidate|Help with administration|Leicester/);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
  assert.equal(calls("cv_tailor"), 0);

  const choices = jobs.map((_, i) => i === 0 || i === 19 ? "new" : "remove");
  for (const invalid of [null, [], ["new"], jobs.map(() => "remove"), jobs.map(() => "bad")]) {
    assert.throws(() => confirmBatch(review.token, invalid as typeof choices), /selection|at least one|Invalid CV/);
  }
  assert.throws(() => confirmBatch("invalid", choices), /invalid or has expired/);
  assert.throws(() => confirmBatch(review.token, jobs.map(() => "reuse")), /changed/);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);

  const id = confirmBatch(review.token, choices);
  assert.throws(() => confirmBatch(review.token, choices), /already been started/);
  assert.throws(() => confirmBatch(review.token, jobs.map(() => "new")), /already been started/);
  assert.deepEqual(getBulkPack(id)!.items.map(i => i.jobId), [jobs[0], jobs[19]]);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 2);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 1);
});

test("a new, edited or deleted CV cannot silently change a pack’s reuse or spend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const [a, b] = [addJob("Role A"), addJob("Role B")];
  const before = reviewBulkBatch([a, b]);
  const draft = await tailorCv(b);
  assert.throws(() => confirmBatch(before.token, ["new", "new"]), /changed/);
  const first = reviewBulkBatch([a, b]);
  flag(draft);
  // Old Jobs versions could reuse the timestamp on a same-millisecond edit.
  run("UPDATE documents SET updated_at = created_at WHERE id = ?", draft);
  const flagged = reviewBulkBatch([a, b]);
  assert.equal(flagged.items[1].cv!.updatedAt, first.items[1].cv!.updatedAt, "the edit shares a timestamp");
  assert.equal(flagged.items[1].cv!.errors, 1);
  assert.throws(() => confirmBatch(first.token, ["new", "reuse"]), /changed/);
  deleteDocument(draft);
  assert.throws(() => confirmBatch(flagged.token, ["new", "reuse"]), /changed/);
  await runBulkQueue();
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
  assert.equal(calls("cv_tailor"), 1, "only the individually requested CV was written");
});

test("a bulk review expires and binds the advert, application, profile, CV and AI settings", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const job = addJob("Role A");
  for (const change of [
    () => updateJobDetails(job, { description: "A different role in payroll." }),
    () => setStatus(job, "applied"),
    () => saveProfile(ProfileSchema.parse({ fullName: "Different Candidate" })),
    () => saveCv({ ...candidateCv, summary: "Different facts" }),
    () => saveConfig(c => { c.ai.routes.cv_tailor.fast = !c.ai.routes.cv_tailor.fast; }),
    () => saveConfig(c => { c.ai.autoVerify = false; }),
    () => saveConfig(c => { c.ai.monthlyBudgetUsd = 10; }),
  ]) {
    const review = reviewBulkBatch([job]);
    change();
    assert.throws(() => confirmBatch(review.token, ["new"]), /changed/);
  }
  const review = reviewBulkBatch([job]);
  t.mock.timers.tick(15 * 60_000);
  assert.throws(() => confirmBatch(review.token, ["new"]), /expired/);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
});

test("past UK deadlines and dismissals block bulk writing at review, launch, claim and retry", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-07-02T22:59:59Z") });
  const [a, b, c] = [addJob("Role A"), addJob("Role B"), addJob("Role C")];
  updateJobDetails(a, { closingDate: "2026-07-01T23:15:00Z" }); // 2 July in the UK
  const first = reviewBulkBatch([a]);
  assert.equal(first.items[0].blocked, null);
  const id = createBulkBatch([a, b, c]);
  t.mock.timers.tick(1000);
  run("UPDATE jobs SET triage = 'dismissed' WHERE id = ?", b);
  assert.throws(() => confirmBatch(first.token, ["new"]), /closing date has passed/);
  const review = reviewBulkBatch([a, b, c]);
  assert.match(review.items[0].blocked!, /closing date/);
  assert.match(review.items[1].blocked!, /dismissed/);
  assert.throws(() => confirmBatch(review.token, ["remove", "new", "new"]), /dismissed/);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["interrupted", "interrupted", "ready"]);
  assert.equal(calls("cv_tailor"), 1);
  assert.throws(() => retryBulkBatch(id), /closing date has passed/);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["interrupted", "interrupted", "ready"]);
  assert.equal(calls("cv_tailor"), 1);
});

test("retries review changed adverts and missing reusable CVs in place and consume the whole review once", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-07-02T22:59:59Z") });
  const a = addJob("One"), b = addJob("Two"), c = addJob("Elsewhere");
  const draft = await tailorCv(a);
  const batch = createBulkBatch([a, b], true);
  assert.throws(() => reviewBulkBatch([a], batch), /pack changed/);
  assert.throws(() => reviewBulkBatch([b], batch), /pack changed/);
  updateJobDetails(b, { description: "Different from the reviewed advert." });
  deleteDocument(draft);
  await runBulkQueue();
  assert.deepEqual(statuses(batch), ["failed", "interrupted"]);
  assert.throws(() => reviewBulkBatch([c], batch), /pack changed/);
  assert.throws(() => reviewBulkBatch([a], "unknown"), /pack changed/);
  const stale = reviewBulkBatch([a, b], batch);
  updateJobDetails(b, { title: "Another change after the retry review" });
  assert.throws(() => confirmBatch(stale.token, ["new", "new"]), /changed/);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 1);
  assert.deepEqual(statuses(batch), ["failed", "interrupted"]);
  const fresh = reviewBulkBatch([a, b], batch);
  const other = reviewBulkBatch([b], batch);
  assert.equal(confirmBatch(fresh.token, ["new", "remove"]), batch);
  assert.throws(() => confirmBatch(fresh.token, ["new", "remove"]), /already started/);
  assert.throws(() => confirmBatch(fresh.token, ["remove", "new"]), /already started/);
  assert.throws(() => confirmBatch(other.token, ["new"]), /already started/);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 2);
  assert.deepEqual(statuses(batch), ["ready", "interrupted"]);
  const existing = await tailorCv(b);
  const reuse = reviewBulkBatch([b], batch);
  assert.equal(confirmBatch(reuse.token, ["reuse"]), batch);
  assert.equal(getBulkPack(batch)?.items[1].document?.id, existing);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 3);
  assert.equal(all("SELECT id FROM bulk_apply_batches").length, 1);
});

test("a queued or in-flight CV cannot spend on changed inputs or save against a different advert", async () => {
  const [a, b, c] = [addJob("Role A"), addJob("Role B"), addJob("Role C")];
  provider(title => {
    if (title === "Role B") updateJobDetails(b, { description: "Do not use AI to write your application." });
  }, 0, () => { updateJobDetails(c, { title: "Different job" }); });
  const id = createBulkBatch([a, b, c]);
  updateJobDetails(a, { description: "A different advert." });
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["interrupted", "held", "interrupted"]);
  assert.equal(calls("cv_tailor"), 2, "the queued job never reaches the writer");
  assert.equal(calls("verify"), 1, "the new writing restriction precludes a fact-check");
  assert.deepEqual(all("SELECT 1 FROM documents"), []);
});

test("a fresh draft is shared between matching packs even when timestamps tie, including setup failures", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const a = addJob("Role A");
  const prior = await tailorCv(a);
  const first = createBulkBatch([a]);
  const second = createBulkBatch([a]);
  await runBulkQueue();
  const doc = getBulkPack(first)!.items[0].document!.id;
  assert.notEqual(doc, prior);
  assert.equal(getBulkPack(second)!.items[0].document!.id, doc);
  assert.equal(calls("cv_tailor"), 2, "one earlier draft and one new shared write");

  provider(() => {}, 0, () => refused(401));
  const b = addJob("Role B");
  const packs = [createBulkBatch([b]), createBulkBatch([b])];
  await runBulkQueue();
  for (const id of packs) {
    assert.match(getBulkPack(id)!.stopped!, /rejected the API key/);
    assert.equal(getBulkPack(id)!.items[0].document!.factCheckFailed, true);
  }
  assert.equal(calls("cv_tailor"), 3);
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
  assert.match(getBulkPack(emptied)!.stopped!, /profile\. Add your CV/, "the page links to the profile when the reason names it");
  assert.equal(statuses(emptied).filter(s => s === "failed").length, 0, "nothing is attempted without a CV");
});

test("a fact-check model that can't run stops the batch and keeps the CVs already written", async () => {
  const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
  for (const [status, reason] of [[401, /Anthropic rejected the API key \(401\)/], [403, /Anthropic rejected the API key \(403\)/], [404, /recognise the configured model/]] as const) {
    run("DELETE FROM ai_usage");
    provider(() => {}, 0, () => refused(status));
    const id = createBulkBatch(names.map(n => addJob(`Role ${n}`)));
    await runBulkQueue();
    const pack = getBulkPack(id)!;
    assert.deepEqual(pack.items.map(i => i.status), [...Array(3).fill("ready"), ...Array(5).fill("interrupted")], `only calls already in flight finish after a ${status}`);
    assert.equal(calls("cv_tailor"), 3);
    assert.match(pack.stopped!, /^The AI fact-check couldn’t run\./);
    assert.match(pack.stopped!, reason);
    assert.match(pack.items[7]!.error!, /^Not attempted: The AI fact-check/);
    const kept = pack.items.slice(0, 3).map(i => i.document!);
    assert.ok(kept.every(d => d.factCheckFailed));
    assert.match(getDocument(kept[0]!.id)!.content.verification.aiError!, reason, "the draft keeps its warning");

    provider(() => {});
    assert.equal(retryBulkBatch(id), 5);
    await runBulkQueue();
    assert.deepEqual(new Set(statuses(id)), new Set(["ready"]));
    assert.deepEqual(getBulkPack(id)!.items.slice(0, 3).map(i => i.document!.id), kept.map(d => d.id));
  }
});

test("a missing fact-check key blocks launch and retry, unless fact-checking is turned off", async () => {
  const flaky = new Set(["Role B", "Role C"]);
  provider(title => flaky.has(title) ? refused(400) : undefined, 0, () => {});
  const jobs = ["A", "B", "C"].map(n => addJob(`Role ${n}`));
  const id = createBulkBatch(jobs);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "failed", "failed"]);
  assert.equal(getBulkPack(id)!.items[0]!.document!.factCheckFailed, false);
  assert.equal(getDocument(getBulkPack(id)!.items[0]!.document!.id)!.content.verification.aiModel, "claude-haiku-5-5");

  flaky.clear();
  run("DELETE FROM ai_usage");
  setSecret("anthropic_api_key", null);
  assert.deepEqual(bulkBlocker(), { message: "The fact-check model has no API key.", href: "/settings?tab=ai", action: "Add a key or turn off fact-checking" });
  assert.throws(() => createBulkBatch(jobs), /fact-check model has no API key\. Add a key or turn off fact-checking\./);
  assert.throws(() => retryBulkBatch(id), /fact-check model has no API key/);
  assert.throws(() => retryBulkBatch(id, jobs[1]), /fact-check model has no API key/);
  await runBulkQueue();
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_apply_batches")!.n, 1);
  assert.deepEqual(statuses(id), ["ready", "failed", "failed"]);
  assert.equal(all("SELECT 1 FROM ai_usage").length, 0, "nothing is spent");

  // Turned off deliberately: the CVs are written, with no fact-check and no warning about one.
  saveConfig(c => { c.ai.autoVerify = false; });
  assert.equal(bulkBlocker(), null);
  assert.equal(retryBulkBatch(id), 2);
  const launched = createBulkBatch([addJob("Role D")]);
  await runBulkQueue();
  assert.deepEqual([...statuses(id), ...statuses(launched)], Array(4).fill("ready"));
  assert.equal(getBulkPack(launched)!.items[0]!.document!.factCheckFailed, false);
  assert.equal(getBulkPack(launched)!.stopped, null);
  assert.equal(calls("cv_tailor"), 3);
  assert.equal(calls("verify"), 0);

  // The writer's own key is still needed.
  setSecret("openai_api_key", null);
  assert.throws(() => createBulkBatch(jobs), /CV-tailoring model has no API key/);
});

test("removing the fact-check key while CVs are being written keeps them with a warning and stops the rest", async () => {
  let checks = 0;
  provider(title => { if (title === "Role A") setSecret("anthropic_api_key", null); }, 0, () => { checks++; });
  const id = createBulkBatch(["A", "B", "C", "D", "E", "F", "G", "H"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  const pack = getBulkPack(id)!;
  assert.deepEqual(pack.items.map(i => i.status), [...Array(3).fill("ready"), ...Array(5).fill("interrupted")]);
  assert.equal(calls("cv_tailor"), 3, "only CVs already being written are paid for");
  assert.equal(checks, 0);
  assert.match(pack.stopped!, /^The AI fact-check couldn’t run\. Add an Anthropic API key in Settings/);
  assert.match(pack.items[7]!.error!, /^Not attempted: .*API key/);
  const kept = pack.items.slice(0, 3).map(i => i.document!);
  for (const { id: documentId, factCheckFailed } of kept) {
    assert.equal(factCheckFailed, true);
    const { verification } = getDocument(documentId)!.content;
    assert.equal(verification.aiModel, null);
    assert.match(verification.aiError!, /Add an Anthropic API key in Settings/);
  }
  assert.throws(() => retryBulkBatch(id), /fact-check model has no API key/);

  provider(() => {}, 0, () => { checks++; });
  assert.equal(retryBulkBatch(id), 5);
  await runBulkQueue();
  assert.deepEqual(new Set(statuses(id)), new Set(["ready"]));
  assert.equal(checks, 5);
  assert.deepEqual(getBulkPack(id)!.items.slice(0, 3).map(i => i.document!.id), kept.map(d => d.id), "finished CVs aren't written again");
});

test("removing the fact-check key between CVs stops every waiting pack before anything else is written", async () => {
  // Each check in progress gets its verdict, so no CV has an error to report: only the check before the next claim can stop the queue.
  provider(() => {}, 0, () => setSecret("anthropic_api_key", null));
  const first = createBulkBatch(["A", "B", "C", "D", "E"].map(n => addJob(`Role ${n}`)));
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = createBulkBatch(["F", "G"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  const packs = [first, second].map(id => getBulkPack(id)!);
  const items = packs.flatMap(p => p.items);
  const written = items.filter(i => i.status === "ready");
  assert.ok(written.length >= 1 && written.length <= 3);
  assert.ok(written.some(i => !i.document!.factCheckFailed));
  assert.equal(calls("cv_tailor"), written.length);
  assert.deepEqual(items.slice(3).map(i => i.status), Array(4).fill("interrupted"));
  assert.equal(packs[1]!.stopped, "The fact-check model has no API key. Add a key or turn off fact-checking.");
  assert.ok(packs.every(p => p.stopped && !p.running));

  // Turning fact-checking off is enough to carry on.
  saveConfig(c => { c.ai.autoVerify = false; });
  retryBulkBatch(first);
  retryBulkBatch(second);
  await runBulkQueue();
  assert.deepEqual(new Set([...statuses(first), ...statuses(second)]), new Set(["ready"]));
});

test("reaching the budget at the fact-check stops the batch, but a one-off fact-check failure doesn't", async () => {
  provider(() => {}, 10_000_000);
  saveConfig(c => { c.ai.monthlyBudgetUsd = 1; });
  const over = createBulkBatch(["A", "B", "C", "D", "E"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  assert.deepEqual(statuses(over), ["ready", "ready", "ready", "interrupted", "interrupted"]);
  assert.match(getBulkPack(over)!.stopped!, /fact-check couldn’t run\. Monthly AI budget of \$1\.00 reached/);

  run("DELETE FROM ai_usage");
  provider(() => {}, 0, () => refused(400));
  const flaky = createBulkBatch(["F", "G", "H", "I", "J"].map(n => addJob(`Role ${n}`)));
  await runBulkQueue();
  assert.deepEqual(new Set(statuses(flaky)), new Set(["ready"]));
  assert.equal(getBulkPack(flaky)!.stopped, null);
  assert.ok(getBulkPack(flaky)!.items.every(i => i.document!.factCheckFailed));
});

/** A recruiter's call as recorded in the app, optionally with an advert attached later. */
const addCall = (title: string, advert: { url?: string; description?: string } = {}) => insertJob({
  source: "recruiter", externalId: null, url: advert.url ?? null, title, company: "Example Agency", location: null, remote: "unknown", description: advert.description ?? "",
}, { locationOk: true, filterReason: null, prescore: null, coverLetterRequested: null });

test("a recruiter call needs an advert before a CV is tailored to it", async () => {
  const call = addCall("Recruiter call");
  const linked = addCall("Role L", { url: "https://example.invalid/linked" });
  const pasted = addCall("Role P", { description: "Payroll administration." });
  assert.deepEqual(new Map(listJobs().map(j => [j.id, j.hasVacancy])), new Map([[call, false], [linked, true], [pasted, true]]));

  assert.throws(() => createBulkBatch([call]), /no advert to tailor a CV to/);
  assert.equal(all("SELECT 1 FROM bulk_apply_batches").length, 0);
  const id = confirmBatch(reviewBulkBatch([call, linked, pasted]).token, ["remove", "new", "new"]);
  assert.deepEqual(getBulkPack(id)!.items.map(i => i.jobId), [linked, pasted]);

  // The advert can also be removed after the job was queued.
  updateJobDetails(pasted, { description: "" });
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "failed"]);
  assert.match(getBulkPack(id)!.items[1]!.error!, /no advert/);
  assert.equal(getBulkPack(id)!.stopped, null);
  assert.equal(calls("cv_tailor"), 1);
  updateJobDetails(pasted, { description: "Payroll administration." });
  assert.equal(retryBulkBatch(id), 1);
  await runBulkQueue();
  assert.deepEqual(statuses(id), ["ready", "ready"]);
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
  assert.deepEqual(reviewBulkBatch([a, b]).items.map(i => i.cv?.id), [final, undefined]);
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

test("a same-millisecond CV edit invalidates stale editor, download and application requests", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-28T10:30:00.999Z") });
  const job = addJob("Reporting");
  const pack = createBulkBatch([job]);
  await runBulkQueue();
  const shown = getBulkPack(pack)!.items[0]!.document!;
  const original = getDocument(shown.id)!.content;
  const version = updateDocument(shown.id, { ...original, notes: ["Corrected"] }, "final", shown.version);
  assert.ok(version && version > shown.version);
  assert.equal(updateDocument(shown.id, original, "draft", shown.version), undefined, "a stale tab cannot overwrite the edit");
  const download = packCv(pack, shown.id, shown.version);
  assert.ok("status" in download && download.status === 409);
  assert.throws(() => markPackApplied(pack, job, shown), /has changed/);
  assert.equal(getApplication(job), null);
});

test("replacing a pack CV at the same timestamp cannot record a different submission", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const job = addJob("Records");
  const pack = createBulkBatch([job]);
  await runBulkQueue();
  const shown = getBulkPack(pack)!.items[0]!.document!;
  const next = await tailorCv(job);
  followRevision(shown.id, next);
  const replacement = getBulkPack(pack)!.items[0]!.document!;
  assert.equal(replacement.version, shown.version);
  assert.notEqual(replacement.id, shown.id);
  assert.throws(() => markPackApplied(pack, job, shown), /has changed/);
  assert.equal(getApplication(job), null);
  assert.equal(reviewBulkBatch([job]).items[0]!.cv!.id, next);
  markPackApplied(pack, job, replacement);
  assert.equal(getApplication(job)?.status, "applied");
});

test("marking as applied freezes the CV shown and refuses stale, flagged or repeated requests", async () => {
  const [a, b, c] = [addJob("Role A"), addJob("Role B"), addJob("Role C")];
  const id = createBulkBatch([a, b, c]);
  assert.throws(() => markPackApplied(id, a, { id: "missing", version: "x" }), /no longer in the pack/);
  await runBulkQueue();
  const [first, second, third] = getBulkPack(id)!.items.map(i => i.document!);
  setStatus(a, "preparing");
  // Your approved draft would normally be suggested, but the pack records what it showed.
  await new Promise(resolve => setTimeout(resolve, 5));
  const other = await tailorCv(a);
  updateDocument(other, getDocument(other)!.content, "final");

  assert.throws(() => markPackApplied(id, a, { id: first!.id, version: "2020-01-01T00:00:00.000Z" }), /has changed/);
  assert.equal(getApplication(a)!.status, "preparing");
  markPackApplied(id, a, first!);
  const app = getApplication(a)!;
  assert.equal(app.status, "applied");
  assert.ok(app.appliedAt && app.nextActionAt);
  const [copy] = submittedDocuments(a);
  assert.ok(copy?.source === "document" && copy.id === first!.id);
  updateJobDetails(a, { title: "Renamed role" });
  assert.equal(getBulkPack(id)!.items[0]!.applicationStatus, "applied");
  assert.equal(recentBulkPacks()[0]!.applied, 1);

  setStatus(a, "interviewing");
  assert.throws(() => markPackApplied(id, a, first!), /Already tracked as interviewing/i);
  assert.equal(getApplication(a)!.status, "interviewing", "a stale tab can't move an application backwards");

  flag(second!.id);
  assert.throws(() => markPackApplied(id, b, getBulkPack(id)!.items[1]!.document!), /Fix the statements/);
  assert.equal(getApplication(b), null);
  assert.throws(() => markPackApplied("missing", c, third!), /no longer in the pack/);
  assert.equal(all("SELECT 1 FROM applications").length, 1);
});

test("marking as applied never replaces a submission that is already recorded", async () => {
  const sent = { cv: { choice: "paste", text: "The CV I actually sent" } };
  const undated = { appliedAt: null, method: null, nextAction: null, nextActionAt: null };
  const history: Record<string, (job: string) => void> = {
    "applied with a pasted CV, then moved back": job => { setStatus(job, "applied", { submissions: sent }); setStatus(job, "preparing"); },
    "applied with nothing recorded, then moved back": job => { setStatus(job, "applied", { submissions: {} }); setStatus(job, "preparing"); },
    "moved back and the applied date cleared": job => { setStatus(job, "applied"); updateApplicationDetails(job, undated); setStatus(job, "preparing"); },
    "preparing with a CV already recorded": job => setStatus(job, "preparing", { submissions: sent }),
    "preparing with the CV deliberately left out": job => setStatus(job, "preparing", { submissions: { cv: { choice: "remove" } } }),
  };
  const jobs = Object.values(history).map((record, i) => { const job = addJob(`Role ${i}`); record(job); return job; });
  const id = createBulkBatch(jobs);
  await runBulkQueue();
  for (const [i, name] of Object.keys(history).entries()) {
    const item = getBulkPack(id)!.items[i]!;
    const before = [submissionRecords(item.jobId), getApplication(item.jobId)];
    assert.equal(item.submissionRecorded, true, name);
    assert.equal(item.applied, false, name);
    assert.throws(() => markPackApplied(id, item.jobId, item.document!), /already recorded\. Update it in the job’s application details/, name);
    assert.deepEqual([submissionRecords(item.jobId), getApplication(item.jobId)], before, name);
  }

  // A cover letter recorded early doesn't get in the way, and is kept.
  const letter = addJob("Role L");
  setStatus(letter, "preparing", { submissions: { cover_letter: { choice: "paste", text: "Dear Hiring Manager" } } });
  const pack = createBulkBatch([letter]);
  await runBulkQueue();
  const [item] = getBulkPack(pack)!.items;
  assert.equal(item!.submissionRecorded, false);
  markPackApplied(pack, letter, item!.document!);
  const records = submittedDocuments(letter);
  assert.deepEqual(records.map(d => [d.kind, d.source]), [["cover_letter", "pasted"], ["cv", "document"]]);
});

test("only real applications count as applied, but every later stage is protected", async () => {
  const stages: Record<string, [(job: string) => void, applied: boolean]> = {
    agency: [job => setStatus(job, "agency_contact", { conversation: "agency" }), false],
    screening: [job => setStatus(job, "screening", { conversation: "agency" }), false],
    interviewing: [job => setStatus(job, "interviewing"), true],
    applied: [job => setStatus(job, "applied"), true],
    undated: [job => { setStatus(job, "applied"); updateApplicationDetails(job, { appliedAt: null, method: null, nextAction: null, nextActionAt: null }); }, true],
    rejected: [job => { setStatus(job, "applied"); setStatus(job, "rejected"); }, true],
  };
  const jobs = Object.values(stages).map(([record], i) => { const job = addJob(`Role ${i}`); record(job); return job; });
  const id = createBulkBatch([...jobs, addJob("Role U")]);
  await runBulkQueue();
  const { items } = getBulkPack(id)!;
  assert.deepEqual(items.map(i => i.applied), [...Object.values(stages).map(([, applied]) => applied), false]);
  assert.equal(packCounts(items).applied, 4);
  assert.equal(recentBulkPacks()[0]!.applied, 4);
  for (const item of items.slice(0, -1)) assert.throws(() => markPackApplied(id, item.jobId, item.document!), /Already tracked as/);
});

test("quick downloads check the CV itself, not the page that linked to it", async () => {
  const [a, b] = [addJob("Role A", "Acme"), addJob("Role B")];
  const id = createBulkBatch([a]);
  const other = createBulkBatch([b]);
  assert.deepEqual(packCv(id, "missing", null), { status: 404, message: "This CV isn’t in the pack. Reload the pack for the latest version." });
  await runBulkQueue();
  const doc = getBulkPack(id)!.items[0]!.document!;
  const refusal = (batch: string, document: string, version: string | null) => {
    const result = packCv(batch, document, version);
    return "status" in result ? [result.status, result.message] as const : null;
  };
  const served = packCv(id, doc.id, doc.version);
  assert.ok("content" in served && served.company === "Acme" && served.content.kind === "cv");
  assert.equal(refusal(id, doc.id, null), null);

  // CVs from another pack, another draft of this job or no pack at all.
  assert.equal(refusal(id, getBulkPack(other)!.items[0]!.document!.id, null)?.[0], 404);
  assert.equal(refusal(other, doc.id, null)?.[0], 404);
  assert.equal(refusal("missing", doc.id, null)?.[0], 404);
  assert.equal(refusal(id, await tailorCv(a), null)?.[0], 404);

  await new Promise(resolve => setTimeout(resolve, 5));
  flag(doc.id);
  assert.match(refusal(id, doc.id, doc.version)![1], /has changed/);
  const flagged = getBulkPack(id)!.items[0]!.document!;
  for (const version of [flagged.version, null]) {
    const [status, message] = refusal(id, doc.id, version)!;
    assert.equal(status, 409);
    assert.match(message, /Fix or confirm the statements/);
  }

  const next = await reviseCv(doc.id, [{ about: "Events", text: "I ran the annual book sale." }]);
  followRevision(doc.id, next);
  assert.equal(refusal(id, doc.id, null)?.[0], 404, "a link to a superseded draft doesn't serve the old CV");
  assert.equal(refusal(id, next, null), null);
  deleteDocument(next);
  assert.equal(refusal(id, next, null)?.[0], 404);
});

test("a pack warns about automatic applications the employer may already have", () => {
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const attempt = (listing: string, state: string, jobId: string | null, updatedAt = minutesAgo(0)) => run(
    `INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, started_at, updated_at) VALUES (?, ?, ?, 'browser', '{}', 'basis', ?, ?, ?)`,
    listing, jobId, listing, state, updatedAt, updatedAt,
  );
  const cases: [state: string, expected: string | null, message?: RegExp][] = [
    ["sending", "Awaiting confirmation", /sending an application now/],
    ["unknown", "Check NIJobs", /NIJobs may have received this application/],
    ["sent", "Applied", /already sent/],
    ["checked", null], ["review", null], ["archived", null],
  ];
  const jobs = cases.map(([state], i) => { const job = addJob(`Role ${i}`); attempt(String(900_000_100 + i), state, job); return job; });
  // No confirmation for two minutes means it may have gone through.
  const stale = addJob("Role S");
  attempt("nijobfinder:900000200", "sending", stale, minutesAgo(3));
  // The attempt outlives a job that was deleted and saved again.
  const again = addJob("Role R");
  updateJobDetails(again, { url: "https://www.nijobs.com/job/900000300" });
  attempt("900000300", "sent", null);
  const tracked = addJob("Role T");
  attempt("900000400", "sent", tracked);
  setStatus(tracked, "applied");

  const { items } = getBulkPack(createBulkBatch([...jobs, stale, again, tracked]))!;
  for (const [i, [state, label, message]] of cases.entries()) {
    assert.equal(items[i]!.autoApply?.label ?? null, label, state);
    if (message) assert.match(items[i]!.autoApply!.message, message);
  }
  const [expired, reimported, confirmed] = items.slice(cases.length);
  assert.deepEqual([expired!.autoApply?.site, expired!.autoApply?.label], ["NIJobFinder", "Check NIJobFinder"]);
  assert.match(expired!.autoApply!.message, /may have received this application/);
  assert.equal(reimported!.autoApply?.label, "Applied");
  assert.equal(confirmed!.autoApply, null, "already shown as applied");
});

test("an unresolved receipt follows the application link after reimport and invalidates an open review", () => {
  const advert = "https://www.nijobs.com/job/913456789";
  const applyUrl = "https://www.nijobfinder.co.uk/job/913456789/office-manager/";
  const job = addJob("Reimported");
  updateJobDetails(job, { url: advert, applyUrl });
  const pack = createBulkBatch([job]);
  const warning = () => getBulkPack(pack)!.items[0]!.autoApply;
  const before = reviewBulkBatch([job]);
  const original = addJob("Original");
  updateJobDetails(original, { url: applyUrl });
  run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, started_at, updated_at)
    VALUES ('lost', ?, 'nijobfinder:913456789', '', '{}', '', 'unknown', '', '')`, original);
  deleteJob(original);
  assert.equal(warning()?.label, "Check NIJobFinder");
  assert.match(warning()!.message, /confirmation email/);
  assert.throws(() => confirmBatch(before.token, ["new"]), /changed/);
  assert.deepEqual(reviewBulkBatch([job]).items[0]!.autoApply, warning());
  updateJobDetails(job, { applyUrl: applyUrl + "?id=913456788" });
  assert.equal(warning(), null, "conflicting identifiers and a different board with the same number do not match");
  run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, started_at, updated_at)
    VALUES ('confirmed', NULL, '913456789', '', '{}', '', 'sent', '', '')`);
  assert.equal(warning()?.label, "Applied");
  updateJobDetails(job, { applyUrl });
  assert.equal(warning()?.label, "Check NIJobFinder", "an uncertain receipt takes priority over a confirmed send");
  assert.equal(getApplication(job), null, "a receipt is not a tracker entry");
  assert.equal(get<{ job_id: string | null }>("SELECT job_id FROM auto_apply_attempts WHERE id = 'lost'")!.job_id, null);
  assert.equal(calls("cv_tailor"), 0);
});

test("status checks slow down while Jobs can't be reached", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 500].map(pollDelay), [1200, 2400, 4800, 9600, 19200, 30000, 30000]);
});

test("the vacancy and bulk pack follow edits and correct stale letter hints", () => {
  const job = addJob("Adviser");
  const batch = createBulkBatch([job]);
  const check = (expected: boolean) => {
    assert.equal(!!getJob(job)?.coverLetterRequested, expected);
    assert.equal(getBulkPack(batch)?.items[0]?.coverLetterRequested, expected);
  };
  run("UPDATE jobs SET cover_letter_requested = 1 WHERE id = ?", job);
  check(true);
  assert.equal(getBulkPack(batch)?.items[0]?.documentCheck, "instructions");
  updateJobDetails(job, { description: "Do not send a covering letter." });
  run("UPDATE jobs SET cover_letter_requested = 1 WHERE id = ?", job);
  check(false);
  assert.equal(getJob(job)?.documentWarning, null);
  const finder = "https://www.nijobfinder.co.uk/job/2500001/adviser/";
  const company = "https://example.invalid/apply";
  updateJobDetails(job, { url: finder });
  assert.match(getJob(job)!.documentWarning!, /NIJobFinder requires a message/);
  assert.equal(getBulkPack(batch)?.items[0]?.documentCheck, "instructions");
  // A listing and the actual application form can be on different sites.
  for (const [url, applyUrl] of [[finder, company], [company, finder]]) {
    updateJobDetails(job, { url, applyUrl });
    const item = getBulkPack(batch)!.items[0]!;
    assert.equal(item.link, applyUrl);
    assert.equal(!!getJob(job)!.documentWarning, applyUrl === finder);
    assert.equal(item.documentCheck, applyUrl === finder ? "instructions" : null);
  }
  updateJobDetails(job, { description: "Please send a covering letter." });
  check(true);
  assert.equal(getBulkPack(batch)?.items[0]?.documentCheck, null);
  run("UPDATE jobs SET cover_letter_requested = 1 WHERE id = ?", job);
  updateJobDetails(job, { description: "Apply online." });
  check(false);
  run("UPDATE jobs SET description_truncated = 1 WHERE id = ?", job);
  assert.equal(getJob(job)?.documentPolicy.packets, "review");
  assert.equal(getBulkPack(batch)?.items[0]?.documentCheck, "incomplete");
});

test("employer screening and ordinary duties leave bulk writing available", async () => {
  const jobs = ["AI is not used to make hiring decisions.", "Applications are reviewed by people, not AI.",
    "You must be able to work without assistance.", "You will help other people write CVs.",
    "We may use artificial intelligence (AI) tools to support parts of the hiring process, such as reviewing applications…",
  ].map((description, i) => {
    const id = addJob("Assistant " + i);
    updateJobDetails(id, { description });
    return id;
  });
  const batch = createBulkBatch(jobs);
  await runBulkQueue();
  assert.deepEqual(statuses(batch), jobs.map(() => "ready"));
});

test("bulk writing and quick exports check current authorship rules, including on a retry", async () => {
  const normal = addJob("General assistant");
  const restricted = addJob("Editorial assistant");
  updateJobDetails(normal, { description: "We develop AI tools and do not expect you to know everything on day one." });
  const batch = createBulkBatch([normal, restricted]);
  // The advert changed after selection. A document conflict must not mask the writing rule.
  const description = "Do not use AI to write your application. No cover letter. Attach a cover letter.";
  updateJobDetails(restricted, { description });
  await runBulkQueue();
  const snapshot = getBulkPack(batch)!;
  assert.deepEqual(statuses(batch), ["ready", "held"]);
  assert.equal(calls("cv_tailor"), 1);
  assert.deepEqual(packCounts(snapshot.items), { total: 2, ready: 1, sendable: 1, toCheck: 1, retryable: 0, finished: 2, applied: 0 });
  assert.equal((await bulkPackFiles(snapshot, "docx")).length, 1);

  const doc = snapshot.items[0]!.document!;
  updateJobDetails(normal, { description: "You may use AI for research but must do the writing yourself." });
  assert.deepEqual(await bulkPackFiles(snapshot, "docx"), []);
  assert.throws(() => markPackApplied(batch, normal, doc), /outside help/);
  updateJobDetails(normal, { description });
  run("UPDATE jobs SET description_truncated = 1 WHERE id = ?", normal);
  assert.deepEqual(statuses(batch), ["held", "held"]);
  assert.deepEqual(await bulkPackFiles(snapshot, "docx"), []);
  const download = packCv(batch, doc.id, doc.version);
  assert.ok("status" in download && download.status === 409);
  assert.throws(() => markPackApplied(batch, normal, doc), /outside help/);
  assert.throws(() => createBulkBatch([normal], true), /outside help/);
  assert.throws(() => confirmBatch(reviewBulkBatch([restricted], batch).token, ["new"]), /outside help/);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 1);

  updateJobDetails(restricted, { description: "Please attach a CV." });
  assert.equal(retryBulkBatch(batch), 1);
  await runBulkQueue();
  assert.deepEqual(statuses(batch), ["held", "ready"]);
  assert.equal(calls("cv_tailor"), 2);
});

test("an incomplete advert can hide a writing restriction from bulk actions", async () => {
  const job = addJob("Assistant");
  const batch = createBulkBatch([job]);
  await runBulkQueue();
  const snapshot = getBulkPack(batch)!;
  const doc = snapshot.items[0]!.document!;
  const fresh = createBulkBatch([job]);
  run("UPDATE jobs SET description_truncated = 1 WHERE id = ?", job);
  assert.throws(() => createBulkBatch([job], true), /full advert/);
  await runBulkQueue();
  assert.equal(calls("cv_tailor"), 1);
  for (const id of [batch, fresh]) {
    assert.deepEqual(statuses(id), ["held"]);
    assert.equal(getBulkPack(id)!.items[0]!.document, null);
  }
  assert.deepEqual(await bulkPackFiles(snapshot, "docx"), []);
  assert.ok("status" in packCv(batch, doc.id, doc.version));
  assert.throws(() => markPackApplied(batch, job, doc), /full advert/);
  assert.equal(getApplication(job), null);

  updateJobDetails(job, { description: "The full advert. Please attach a CV.", descriptionTruncated: false });
  assert.equal(retryBulkBatch(fresh), 1);
  await runBulkQueue();
  assert.deepEqual(statuses(fresh), ["ready"]);
});

test("a new restriction while rendering a ZIP cannot release the wrong CV under another name", async () => {
  const first = addJob("Analyst", "Harbour");
  const batch = createBulkBatch([first, addJob("Adviser", "Orchard")]);
  await runBulkQueue();
  const second = getBulkPack(batch)!.items[1]!.document!;
  const cv = getDocument(second.id)!.content as TailoredCv;
  cv.summary.text = "Prepared for Orchard";
  updateDocument(second.id, cv);
  const rendering = bulkPackFiles(getBulkPack(batch)!, "docx");
  updateJobDetails(first, { description: "Do not use AI to write your application." });
  const files = await rendering;
  assert.deepEqual(files.map(f => f.name), ["Test-Candidate-CV-Orchard.docx"]);
  const xml = unzip(files[0]!.data).find(f => f.name === "word/document.xml")!;
  assert.match(xml.data.toString(), /Prepared for Orchard/);
});

test("upgrading a version 13 pack preserves ready CVs and requires a deliberate retry for legacy queued work", async () => {
  const ready = addJob("Completed before upgrade");
  const queued = addJob("Pending before upgrade");
  const document = await tailorCv(ready);
  const pack = createBulkBatch([ready, queued], true);
  assert.deepEqual(statuses(pack), ["ready", "queued"]);
  const reopen = (sql: string) => {
    db().exec(sql);
    db().close();
    (globalThis as { __jobsDb?: unknown }).__jobsDb = undefined;
  };
  reopen("ALTER TABLE bulk_apply_items DROP COLUMN review_basis; ALTER TABLE bulk_apply_batches DROP COLUMN retry_revision; UPDATE schema_version SET version = 13");
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_apply_items WHERE review_basis IS NULL")!.n, 2);
  reopen("UPDATE schema_version SET version = 13");
  cleanupStaleRuns();
  await runBulkQueue();
  assert.deepEqual(statuses(pack), ["ready", "interrupted"]);
  assert.equal(calls("cv_tailor"), 1);
  assert.ok("content" in packCv(pack, document, getDocument(document)!.updatedAt));
  assert.equal(retryBulkBatch(pack), 1);
  await runBulkQueue();
  assert.deepEqual(statuses(pack), ["ready", "ready"]);
  assert.equal(calls("cv_tailor"), 2);
});
