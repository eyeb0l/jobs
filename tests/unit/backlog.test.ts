import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-backlog-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = path.join(dir, "master.key");
process.env.JOBS_AI_PROVIDER = "mock";
for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];

const { db, get, run } = await import("../../src/lib/db");
const { quoteBacklog, confirmBacklog, getBacklogBatch, skippedJobs, backlogBatchJobs, MAX_BACKLOG_BATCH } = await import("../../src/lib/matching/backlog");
const { insertJob, getJob, saveScreen, setTriage, unscoredCandidates, unscreenedCandidates } = await import("../../src/lib/jobs");
const { saveConfig, getConfig, setSecret } = await import("../../src/lib/settings");
const { getCv, getProfile, saveCv, saveProfile } = await import("../../src/lib/profile");
const { screenInput } = await import("../../src/lib/matching/screen");
const { emptyCv } = await import("../../src/lib/types");
const { cleanupStaleRuns } = await import("../../src/lib/sources");
after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

const options = { limit: 10, q: "", includeClosed: false };
let sequence = 0;
function add(overrides: Partial<Parameters<typeof insertJob>[0]> = {}, meta: Partial<Parameters<typeof insertJob>[1]> = {}) {
  return insertJob({ source: "reed", externalId: String(++sequence), url: "https://example.com/advert", title: "Data Analyst", company: "Example", location: "Bangor", remote: "onsite", description: "Data Analyst SQL Power BI", ...overrides }, { prescore: 5, locationOk: true, filterReason: null, coverLetterRequested: null, ...meta });
}
function reset() {
  run("DELETE FROM skipped_screen_batches");
  run("DELETE FROM jobs");
  run("DELETE FROM ai_usage");
  saveProfile({ ...getProfile(), excludeTitles: [] });
  process.env.JOBS_AI_PROVIDER = "mock";
  saveConfig((c) => { c.ai.minPrescoreForAI = 20; c.ai.monthlyBudgetUsd = 20; });
}
const calls = () => get<{ n: number }>("SELECT count(*) n FROM ai_usage")!.n;

test("backlog selection respects stored gate, location and previous decisions, with closed adverts opt-in", () => {
  reset();
  const eligible = add();
  const closed = add({ closingDate: "2001-01-01" });
  add({ source: "manual", externalId: null });
  add({}, { prescore: 20 });
  add({}, { prescore: null });
  add({}, { locationOk: false });
  add({}, { triage: "saved" });
  add({}, { triage: "dismissed" });
  for (const [column, value] of [["match_score", 60], ["matched_at", "2026-01-01"], ["match_error", "failed"], ["screened_at", "2026-01-01"], ["screen_score", 60]] as const) {
    run(`UPDATE jobs SET ${column} = ? WHERE id = ?`, value, add());
  }
  const applied = add();
  run("INSERT INTO applications (id, job_id, status, created_at, updated_at) VALUES ('a', ?, 'applied', 'x', 'x')", applied);
  assert.deepEqual(skippedJobs(options).map((j) => j.id), [eligible]);
  assert.equal(skippedJobs({ ...options, includeClosed: true }).length, 2);
  assert.ok(skippedJobs({ ...options, includeClosed: true }).some((j) => j.id === closed));
  assert.equal(skippedJobs({ ...options, q: "Bangor" }).length, 1);
  assert.equal(skippedJobs({ ...options, q: "Belfast" }).length, 0);
});

test("estimates are free, bounded and include questions; real-price estimates need no key", () => {
  reset();
  add(); add();
  for (const limit of [0, -1, MAX_BACKLOG_BATCH + 1, 1.5, NaN, Infinity]) assert.throws(() => quoteBacklog({ ...options, limit }), /Choose between/);
  const mock = quoteBacklog({ ...options, limit: 1 });
  assert.equal(backlogBatchJobs(mock).length, 1);
  assert.equal(mock.estimated_usd, 0);
  assert.ok(mock.estimated_tokens > 1000);
  delete process.env.JOBS_AI_PROVIDER;
  const quote = quoteBacklog(options);
  assert.ok(quote.estimated_usd > 0);
  assert.equal(quote.estimated_usd, quote.estimated_tokens * 0.1 / 1e6);
  assert.equal(calls(), 0);
  assert.equal(getJob(backlogBatchJobs(quote)[0]!.id)!.screenedAt, null);
});

test("confirmation is required and missing credentials fail without consuming quote or making calls", async () => {
  reset(); add();
  delete process.env.JOBS_AI_PROVIDER;
  const quote = quoteBacklog(options);
  await assert.rejects(confirmBacklog(quote.id, false), /Confirm/);
  await assert.rejects(confirmBacklog(quote.id, true), /API key/);
  assert.equal(getBacklogBatch(quote.id)!.status, "quoted");
  assert.equal(calls(), 0);
});

test("confirmation persists results and usage, prevents replay and leaves assessment and applications untouched", async () => {
  reset(); const id = add();
  const quote = quoteBacklog(options);
  assert.deepEqual(await confirmBacklog(quote.id, true), { screened: 1, failed: 0, errors: [], unattempted: 0 });
  const job = getJob(id)!;
  assert.ok(job.screen && job.screenedAt && job.screenReviewOnly);
  assert.equal(job.matchScore, null);
  assert.equal(job.triage, "new");
  assert.equal(job.applicationStatus, null);
  assert.equal(calls(), 1);
  assert.equal(getBacklogBatch(quote.id)!.status, "done");
  await assert.rejects(confirmBacklog(quote.id, true), /already been used/);
  assert.equal(calls(), 1);
  assert.ok(unscoredCandidates(0, 50).some((j) => j.id === id), "manual assessment remains available");
  assert.ok(!unscoredCandidates(0, 50, 0, true).some((j) => j.id === id));
  assert.ok(!unscoredCandidates(0, 50, null, true).some((j) => j.id === id));
});

test("concurrent confirmations and overlapping quotes cannot double-charge", async () => {
  reset(); add();
  const quote = quoteBacklog(options);
  const overlap = quoteBacklog(options);
  const outcomes = await Promise.allSettled([confirmBacklog(quote.id, true), confirmBacklog(quote.id, true), confirmBacklog(overlap.id, true)]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(calls(), 1);
});

test("stale, expired and altered candidate data cannot authorise paid work", async () => {
  for (const mutate of [
    (id: string) => setTriage(id, "saved"),
    (id: string) => run("UPDATE jobs SET description = 'Changed requirements' WHERE id = ?", id),
    () => saveConfig((c) => { c.ai.minPrescoreForAI = 30; }),
    () => saveCv({ ...emptyCv(), summary: "A changed CV" }),
    () => saveProfile({ ...getProfile(), excludeTitles: ["analyst"] }),
    (id: string) => run("DELETE FROM jobs WHERE id = ?", id),
  ]) {
    reset(); const id = add(); const quote = quoteBacklog(options); mutate(id);
    await assert.rejects(confirmBacklog(quote.id, true), /changed/);
    assert.equal(calls(), 0);
  }
  reset(); add(); const quote = quoteBacklog(options);
  run("UPDATE skipped_screen_batches SET created_at = '2000-01-01' WHERE id = ?", quote.id);
  await assert.rejects(confirmBacklog(quote.id, true), /expired/);
  assert.equal(calls(), 0);
});

test("remaining budget is checked against estimate before dispatch", async () => {
  reset(); add();
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "not-a-real-key");
  saveConfig((c) => { c.ai.monthlyBudgetUsd = 0.000001; });
  const quote = quoteBacklog(options);
  await assert.rejects(confirmBacklog(quote.id, true), /remaining monthly/);
  assert.equal(calls(), 0);
  setSecret("openai_api_key", null);
});

test("interrupted batches retain results and permit explicit retries without automatic screening", () => {
  reset(); const id = add(); const quote = quoteBacklog(options);
  run("UPDATE skipped_screen_batches SET status = 'running' WHERE id = ?", quote.id);
  run("UPDATE jobs SET screen_review_only = 1, screen_error = 'provider failed' WHERE id = ?", id);
  cleanupStaleRuns();
  assert.equal(getBacklogBatch(quote.id)!.status, "interrupted");
  assert.ok(!unscreenedCandidates(50).some((j) => j.id === id));
  assert.equal(backlogBatchJobs(quoteBacklog(options))[0]!.id, id, "a new quote can explicitly retry a failed job");
  assert.equal(getConfig().ai.screen.enabled, false, "the new flow doesn't enable automatic screening");
  // A saved result is retained on the normal job record.
  saveScreen(getJob(id)!, { score: 60, hardBlocker: null, fit: [] }, "test");
  assert.equal(getJob(id)!.screenScore, 60);
});

test("provider refusal is retained as a failure and the rest of the batch can finish", async () => {
  reset(); add(); add();
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "not-a-real-key");
  const quote = quoteBacklog(options);
  const originalFetch = globalThis.fetch;
  let dispatched = 0;
  globalThis.fetch = async () => {
    dispatched++;
    return Response.json({ model: "gpt-6-luna", answers: dispatched === 1
      ? [{ type: "refusal", name: "fit" }, { type: "predicate", name: "hard_blocker", probability: 0.1 }]
      : [{ type: "score", name: "fit", score: 3, confidence: 1, probabilities: [{ value: 3, label: "strong", probability: 1 }] }, { type: "predicate", name: "hard_blocker", probability: 0.1 }], usage: { input_tokens: 1000, output_tokens: 0 } });
  };
  try {
    const result = await confirmBacklog(quote.id, true);
    assert.equal(result.screened, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.unattempted, 0);
    assert.equal(dispatched, 2);
    const jobs = backlogBatchJobs(getBacklogBatch(quote.id)!);
    assert.ok(jobs.some((j) => j.screenError?.includes("declined")));
    assert.ok(jobs.some((j) => j.screenScore === 77));
    assert.equal(calls(), 2);
    assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM ai_usage WHERE ok = 0 AND input_tokens = 1000")!.n, 1);
  } finally {
    globalThis.fetch = originalFetch;
    setSecret("openai_api_key", null);
  }
});

test("serial dispatch stops at the monthly budget and reports unattempted jobs", async () => {
  reset(); add(); add(); add();
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "not-a-real-key");
  saveConfig((c) => { c.ai.monthlyBudgetUsd = 0.01; });
  const quote = quoteBacklog(options);
  const originalFetch = globalThis.fetch;
  let dispatched = 0;
  globalThis.fetch = async () => {
    dispatched++;
    return Response.json({ model: "gpt-6-luna", answers: [{ type: "score", name: "fit", score: 3, confidence: 1, probabilities: [{ value: 3, label: "strong", probability: 1 }] }, { type: "predicate", name: "hard_blocker", probability: 0.1 }], usage: { input_tokens: 200_000, output_tokens: 0 } });
  };
  try {
    const result = await confirmBacklog(quote.id, true);
    assert.equal(result.screened, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.unattempted, 1);
    assert.match(result.errors[0]!, /budget/);
    assert.equal(dispatched, 1);
    assert.equal(calls(), 1);
    assert.equal(getBacklogBatch(quote.id)!.status, "done");
  } finally {
    globalThis.fetch = originalFetch;
    setSecret("openai_api_key", null);
  }
});

test("every dispatch uses the confirmed CV, preferences and adverts despite edits during screening", async () => {
  reset(); add(); add(); add();
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "not-a-real-key");
  const quote = quoteBacklog(options);
  const jobs = backlogBatchJobs(quote);
  const profile = getProfile();
  const { cv } = getCv();
  const expected = jobs.map((job) => screenInput(profile, cv, job));
  const inputs: unknown[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    inputs.push(JSON.parse(String(init?.body)).input);
    if (inputs.length === 1) {
      // Simulate another tab saving edits while the first provider request is in flight.
      saveProfile({ ...profile, goals: "Changed goals after confirmation" });
      saveCv({ ...cv, summary: "Changed CV after confirmation" });
      run("UPDATE jobs SET description = ? WHERE id = ?", "Changed advert after confirmation".repeat(1000), jobs[1]!.id);
    }
    return Response.json({ model: "gpt-6-luna", answers: [{ type: "score", name: "fit", score: 3, confidence: 1, probabilities: [{ value: 3, label: "strong", probability: 1 }] }, { type: "predicate", name: "hard_blocker", probability: 0.1 }], usage: { input_tokens: 1000, output_tokens: 0 } });
  };
  try {
    const result = await confirmBacklog(quote.id, true);
    assert.equal(result.screened, 2);
    assert.equal(result.failed, 1);
    assert.match(result.errors[0]!, /advert changed/);
    assert.equal(getJob(jobs[1]!.id)?.screenScore, null, "the changed advert must not inherit the old result");
    assert.deepEqual(inputs, expected, "all paid requests must match the confirmed inputs");
    assert.equal(calls(), 3);
    assert.equal(getBacklogBatch(quote.id)!.status, "done");
  } finally {
    globalThis.fetch = originalFetch;
    setSecret("openai_api_key", null);
    saveProfile(profile);
    saveCv(cv);
  }
});
