import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, afterEach, beforeEach, test } from "node:test";
import { isolatedData, responseFor } from "../fixtures/unit";

const dir = isolatedData("jobs-assessment-");
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
const { get, db, run } = await import("../../src/lib/db");
const { assessJob } = await import("../../src/lib/matching/assess");
const { reviewAssessments, confirmAssessments } = await import("../../src/lib/matching/assessment-batch");
const { getJob, insertJob, saveScreen, saveScreenError, setTriage, updateJobDetails } = await import("../../src/lib/jobs");
const { getMeta, saveConfig, setSecret } = await import("../../src/lib/settings");
const { saveProfile, saveCv } = await import("../../src/lib/profile");
const { emptyProfile, emptyCv } = await import("../../src/lib/types");
const { setStatus } = await import("../../src/lib/applications");
const { runFetch } = await import("../../src/lib/sources");

const realFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
  process.env.JOBS_AI_PROVIDER = "mock";
  run("DELETE FROM jobs");
  run("DELETE FROM ai_usage");
  run("DELETE FROM settings");
  saveProfile(emptyProfile());
  saveCv(emptyCv());
});
afterEach(() => { globalThis.fetch = realFetch; });
after(() => { db().close(); rmSync(dir, { recursive: true, force: true }); });

function add(title = "Operations coordinator", closingDate?: string) {
  return insertJob({ source: "manual", externalId: null, url: null, title, company: "Harbour", location: "Belfast", remote: "hybrid",
    description: "Prepare management reports for the department.", closingDate },
  { locationOk: true, filterReason: null, prescore: 75, coverLetterRequested: null });
}
const calls = () => get<{ n: number }>("SELECT COUNT(*) AS n FROM ai_usage")!.n;

test("a free review respects page order and only the selected jobs can be assessed, once", async () => {
  const a = add("One"), b = add("Two"), offPage = add("Elsewhere");
  const dismissed = add();
  setTriage(dismissed, "dismissed");
  const past = add("Expired", "2009-02-28");
  const first = reviewAssessments([b, a]);
  assert.deepEqual(first.items.map(i => i.id), [b, a]);
  assert.deepEqual(first.items.map(i => i.usd), [0, 0]);
  assert.ok(first.mock && first.page);
  assert.equal(reviewAssessments("all").items.length, 3);
  for (const scope of [[dismissed], [past], ["missing"], [a, a], [], Array(26).fill(a)]) assert.throws(() => reviewAssessments(scope));
  await assert.rejects(confirmAssessments(first.token, [a], false), /Confirm/);
  await assert.rejects(confirmAssessments("altered", [a], true), /invalid/);
  for (const ids of [[a, a], [offPage], [], [a, b, offPage]]) await assert.rejects(confirmAssessments(first.token, ids, true));
  assert.equal(calls(), 0);
  const result = await confirmAssessments(first.token, [a], true);
  assert.deepEqual(result, { scored: 1, failed: 0, errors: [], skipped: 0 });
  assert.ok(getJob(a)!.match);
  assert.equal(getJob(b)!.match, null);
  assert.equal(getJob(offPage)!.match, null);
  await assert.rejects(confirmAssessments(first.token, [b], true), /already/);
  assert.equal(calls(), 1);
  assert.ok(!getMeta("assessment_receipts")?.includes(a));
});

test("unconfirmed changes to evidence, status or pricing prevent the entire batch", async () => {
  for (const change of [
    (id: string) => updateJobDetails(id, { title: "Senior developer" }),
    (id: string) => updateJobDetails(id, { closingDate: "2002-01-02" }),
    (id: string) => setTriage(id, "dismissed"),
    (id: string) => setStatus(id, "applied"),
    () => saveProfile({ ...emptyProfile(), goals: "Work on parks" }),
    () => saveProfile({ ...emptyProfile(), excludeTitles: ["coordinator"] }),
    () => saveCv({ ...emptyCv(), summary: "New experience" }),
    () => saveConfig(c => { c.ai.routes.job_match.effort = "high"; }),
    () => saveConfig(c => { c.ai.monthlyBudgetUsd = 6; }),
  ]) {
    const ids = [add(), add()];
    const { token } = reviewAssessments(ids);
    change(ids[1]);
    await assert.rejects(confirmAssessments(token, ids, true), /changed/);
    assert.equal(calls(), 0);
  }
});

test("review expires after fifteen minutes", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const id = add();
  const { token } = reviewAssessments([id]);
  t.mock.timers.tick(900_000);
  await assert.rejects(confirmAssessments(token, [id], true), /expired/);
  assert.equal(calls(), 0);
});

test("two overlapping reviews cannot cause duplicate charges", async () => {
  const ids = [add(), add()];
  const one = reviewAssessments(ids);
  const two = reviewAssessments(ids);
  const results = await Promise.allSettled([confirmAssessments(one.token, ids, true), confirmAssessments(two.token, ids, true)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  await assert.rejects(confirmAssessments(two.token, ids, true));
  assert.equal(calls(), 2);
});

test("the estimate uses configured prices and the server enforces the remaining budget", async () => {
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "synthetic");
  saveConfig(c => { c.ai.monthlyBudgetUsd = 0.01; });
  const id = add();
  const review = reviewAssessments([id]);
  assert.ok(review.items[0].usd > 0.03);
  assert.equal(review.remaining, 0.01);
  assert.equal(review.mock, false);
  await assert.rejects(confirmAssessments(review.token, [id], true), /budget/);
  assert.equal(calls(), 0);
});

for (const owner of ["review", "fetch"]) test(`a ${owner} started first keeps its own assessment queue and counts`, async () => {
  const reference = add();
  await assessJob(reference);
  const match = getJob(reference)!.match!;
  run("DELETE FROM ai_usage");
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "synthetic");
  saveConfig(c => {
    for (const source of Object.values(c.sources)) source.enabled = false;
    c.ai.screen.enabled = c.search.broadDiscovery = false;
    c.ai.autoScore = true;
    c.ai.minPrescoreForAI = 0;
  });
  const ids = Array.from({ length: 5 }, (_, i) => add(`Coordinator ${i}`));
  const { token } = reviewAssessments(ids);
  const first = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let requests = 0;
  globalThis.fetch = async () => {
    if (++requests === 1) {
      first.resolve();
      await release.promise;
    }
    return responseFor(match, 1000);
  };
  const confirm = () => confirmAssessments(token, ids, true);
  const active = owner === "review" ? confirm() : runFetch("schedule");
  await Promise.race([first.promise, active.then(() => assert.fail("No assessment started"))]);
  try {
    if (owner === "fetch") await assert.rejects(confirm(), /running/);
    else for (const trigger of ["manual", "schedule"] as const) await assert.rejects(runFetch(trigger), /assessment batch/);
  } finally {
    release.resolve();
    await active;
  }
  const result = await active;
  assert.equal(result.scored, 5);
  if ("skipped" in result) assert.deepEqual(result, { scored: 5, failed: 0, skipped: 0, errors: [] });
  else assert.deepEqual([result.scoreFailed, result.scoreErrors], [0, []]);
  assert.equal((await runFetch("manual")).scored, 0);
  assert.equal(requests, 5);
  assert.equal(calls(), 5);
});

test("an edited advert loses a late response, a changed CV stops pending requests, and a second tab cannot double charge", async () => {
  const first = add(), second = add();
  const reference = add();
  await assessJob(reference);
  const match = getJob(reference)!.match!;
  run("DELETE FROM ai_usage");
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "synthetic");
  const { token } = reviewAssessments([first, second]);
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    const other = await assessJob(first);
    assert.equal(other.ok, false);
    updateJobDetails(first, { location: "Changed after dispatch" });
    saveCv({ ...emptyCv(), summary: "Updated between calls" });
    return responseFor(match, 1000);
  };
  const result = await confirmAssessments(token, [first, second], true);
  assert.equal(requests, 1);
  assert.equal(result.scored, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.failed, 1);
  assert.match(result.errors[0], /advert changed/);
  assert.equal(calls(), 1);
  assert.equal(getJob(first)?.matchScore, null);
  assert.equal(getJob(second)?.matchScore, null);
});

test("a quick screen and its error are bound to the advert details, independent of triage", () => {
  const id = add();
  const before = getJob(id)!;
  setTriage(id, "saved");
  assert.equal(saveScreen(before, { score: 55, hardBlocker: null, fit: [] }, "mock"), true);
  updateJobDetails(id, { url: "https://jobs.example/other" });
  assert.equal(saveScreen(before, { score: 95, hardBlocker: null, fit: [] }, "mock"), false);
  assert.equal(saveScreenError(before, "older failure"), false);
  assert.equal(getJob(id)?.screenScore, 55);
  assert.equal(getJob(id)?.screenError, null);
});

test("historical assessments stay visible but are flagged if the advert or CV changes", async () => {
  const { outdatedAssessments } = await import("../../src/lib/matching/assess");
  const { listJobs } = await import("../../src/lib/jobs");
  const id = add(), other = add(), pending = add();
  const stale = () => outdatedAssessments(listJobs({ view: "all" }));
  assert.ok((await assessJob(id)).ok);
  assert.ok((await assessJob(other)).ok);
  assert.equal(stale().size, 0);
  setTriage(id, "saved");
  assert.equal(stale().size, 0);
  updateJobDetails(id, { title: "Updated advert" });
  assert.deepEqual(stale(), new Set([id]));
  saveCv({ ...emptyCv(), summary: "Additional experience" });
  assert.deepEqual(stale(), new Set([id, other]));
  assert.ok(!stale().has(pending));
  assert.ok((await assessJob(id)).ok);
  assert.deepEqual(stale(), new Set([other]));
});
