import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, beforeEach, test } from "node:test";
import { isolatedData } from "../fixtures/unit";
import type { RunSummary, SourceSummary } from "../../src/lib/sources";
import { aiFailures, fetchProblems, sourceState } from "../../src/lib/sources/health";

const dir = isolatedData("jobs-fetch-health-");
process.env.JOBS_AI_PROVIDER = "";
for (const name of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "ADZUNA_APP_KEY", "REED_API_KEY"]) delete process.env[name];
const { db } = await import("../../src/lib/db");
const { saveConfig, setMeta } = await import("../../src/lib/settings");
const { lastRun, runFetch } = await import("../../src/lib/sources");
const originalFetch = globalThis.fetch;
const calls: string[] = [];
beforeEach(() => {
  db().exec("DELETE FROM jobs; DELETE FROM settings; DELETE FROM fetch_runs;");
  calls.length = 0;
  globalThis.fetch = async input => {
    calls.push(String(input));
    throw new Error("private provider diagnostic");
  };
  saveConfig(c => {
    c.search.includeRemote = false;
    c.ai.autoScore = false;
  });
});

after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

test("company feeds distinguish an empty response from a failed board and retain good vacancies", async () => {
  saveConfig(c => {
    c.sources.greenhouse = { enabled: true, boards: ["unavailable", "working"] };
    c.sources.lever = { enabled: true, boards: ["empty", "unavailable"] };
    c.sources.ashby = { enabled: true, boards: ["unavailable"] };
    c.search.keywords = ["Payroll officer"];
    c.search.broadDiscovery = c.search.cvDiscovery = true;
  });
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname.endsWith("/empty")) return Response.json([]);
    if (url.pathname.endsWith("/working/jobs")) return Response.json({ jobs: [
      { id: 22, title: "Payroll officer", absolute_url: "https://test.invalid/payroll", location: { name: "Belfast" } },
    ] });
    throw new Error("private provider diagnostic");
  };
  const summary = await runFetch("schedule");
  assert.equal(calls.length, 5);
  const [greenhouse, lever, ashby] = summary.sources;
  assert.equal(greenhouse.added, 1);
  assert.ok(greenhouse.warning);
  assert.ok(lever.warning);
  assert.equal(lever.error, undefined);
  assert.deepEqual(summary.sources.map(s => s.failedBoards), [1, 1, 1]);
  assert.ok(ashby.error);
  assert.equal(fetchProblems(summary), "1 source failed · 2 partial feeds");
  assert.doesNotMatch(JSON.stringify(lastRun()), /private provider diagnostic/);
});

test("attempted sources record setup gaps, AI keys are only needed for enabled work", async () => {
  saveConfig(c => {
    c.sources.reed.enabled = c.sources.adzuna.enabled = c.sources.jobapplyni.enabled = c.sources.ashby.enabled = true;
    c.ai.screen.enabled = true;
    c.ai.autoScore = true;
  });
  const first = await runFetch("manual");
  assert.equal(first.sources.length, 4);
  assert.ok(first.sources.every(source => source.skipped));
  assert.deepEqual(first.sources.map(sourceState), ["keywords", "credentials", "credentials", "boards"]);
  assert.equal(fetchProblems(first), "2 sources missing a key or app ID · 2 sources skipped · AI key missing");
  assert.ok(first.screenKeyMissing && first.scoreKeyMissing);
  saveConfig(c => {
    c.ai.screen.maxPerRun = c.ai.maxAutoScorePerRun = 0;
  });
  const next = await runFetch("manual");
  assert.ok(!next.screenKeyMissing && !next.scoreKeyMissing);
  assert.deepEqual(calls, []);
});

test("a routine Remotive interval is not a broken feed", async () => {
  saveConfig(c => {
    c.search.includeRemote = true;
    c.sources.himalayas.enabled = false;
  });
  setMeta("remotive_last", new Date().toISOString());
  const summary = await runFetch("manual");
  assert.equal(summary.sources.length, 1);
  assert.match(summary.sources[0].skipped!, /last 6 hours/);
  assert.equal(fetchProblems(summary), "");
  assert.deepEqual(calls, []);
});

test("clean runs stay quiet and legacy errors are counted without exposing diagnostics", () => {
  const source: SourceSummary = {
    source: "reed", fetched: 13, added: 12, duplicates: 1, outOfArea: 0, irrelevant: 0, excluded: 0, tooOld: 0,
  };
  const summary: RunSummary = { sources: [source], added: 12, scored: 3, scoreFailed: 0, scoreErrors: [], keywords: [] };
  assert.equal(fetchProblems(summary), "");
  assert.equal(fetchProblems({ ...summary, sources: [] }), "No sources to check");
  summary.sources = [
    { ...source, source: "private name", error: "private diagnostic" },
    { ...source, skipped: "private diagnostic" },
    { ...source, warning: "private diagnostic" },
  ];
  summary.screenErrors = ["private diagnostic"];
  summary.scoreErrors = ["private diagnostic"];
  summary.scoreFailed = 4;
  assert.deepEqual(aiFailures(summary), { screens: 1, assessments: 4 });
  assert.equal(fetchProblems(summary), "1 source skipped · 1 source failed · 1 partial feed · 5 AI failures");
});
