import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.JOBS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-screen-"));
process.env.JOBS_AI_PROVIDER = "mock";
for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];

const { FIT_BANDS, SCREEN_QUESTIONS, screenInput, screenMany, toScreenResult } = await import("../../src/lib/matching/screen");
const { auc, spearman, thresholdTable } = await import("../../src/lib/matching/screen-eval");
const { getJob, insertJob, saveScreen, unscoredCandidates, unscreenedCandidates, setTriage } = await import("../../src/lib/jobs");
const { DECISIONS_MODEL, MODELS, modelInfo } = await import("../../src/lib/ai/models");
const { decide } = await import("../../src/lib/ai/client");
const { all } = await import("../../src/lib/db");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { emptyProfile, CvSchema } = await import("../../src/lib/types");

const profile = { ...emptyProfile(), fullName: "Aoife McCann", email: "aoife@example.com", phone: "07700 900123", postcode: "BT1 1AA", town: "Belfast", targetTitles: ["Data Analyst"] };
const cv = CvSchema.parse({
  summary: "Data analyst with public-sector reporting experience.",
  experience: [{ id: "r1", employer: "Ulster Widgets", title: "Data Analyst", location: "Belfast", start: "2022", end: "Present", bullets: [{ id: "b1", text: "Built Power BI dashboards used by 40 managers." }] }],
  skills: [{ id: "s1", name: "SQL", category: "" }, { id: "s2", name: "Power BI", category: "" }],
});
saveProfile(profile);
saveCv(cv);

const add = (title: string, description: string, prescore: number) =>
  insertJob(
    { source: "manual", externalId: null, url: null, title, company: "Acme", location: "Belfast", remote: "hybrid", description },
    { locationOk: true, filterReason: null, prescore, coverLetterRequested: null },
  );

const fit = (probabilities: number[], blocker = 0.01) => [
  {
    type: "score" as const,
    name: "fit",
    score: probabilities.reduce((a, p, i) => a + p * i, 0),
    confidence: Math.max(...probabilities),
    probabilities: probabilities.map((p, i) => ({ value: i, label: FIT_BANDS[i]!.label, probability: p })),
  },
  { type: "predicate" as const, name: "hard_blocker", probability: blocker },
];

test("the Decisions model is priced but not offered as a route", () => {
  assert.equal(modelInfo("gpt-6-luna").inputPerM, 0.1);
  assert.equal(modelInfo("gpt-6-luna").outputPerM, 0);
  assert.ok(!MODELS.some((m) => m.id === DECISIONS_MODEL.id));
});

test("screen score is the probability-weighted midpoint of the fit bands", () => {
  const certain = toScreenResult(fit([0, 0, 0, 1, 0]));
  assert.equal(certain.score, 77);
  const split = toScreenResult(fit([0, 0, 0.5, 0.5, 0], 0.9));
  assert.equal(split.score, (60 + 77) / 2);
  assert.equal(split.hardBlocker, 0.9);
  assert.deepEqual(split.fit.map((f) => f.verdict), ["poor", "long_shot", "worth_considering", "strong", "excellent"]);
  // Probabilities that don't quite sum to 1 are normalised.
  assert.equal(toScreenResult(fit([0, 0, 0, 0.5, 0])).score, 77);
});

test("a refused fit question is an error; a refused blocker question is just unknown", () => {
  assert.throws(() => toScreenResult([{ type: "refusal", name: "fit" }, { type: "predicate", name: "hard_blocker", probability: 0.1 }]), /declined/);
  const r = toScreenResult([fit([0, 1, 0, 0, 0])[0]!, { type: "refusal", name: "hard_blocker" }]);
  assert.equal(r.hardBlocker, null);
});

test("the screen prompt never contains contact details, and the candidate block is the cacheable prefix", () => {
  const input = screenInput({ ...profile }, cv, { title: "Analyst", company: "Acme", location: "Belfast", remote: "hybrid", description: "SQL please" });
  const text = JSON.stringify(input);
  for (const secret of ["Aoife McCann", "aoife@example.com", "07700 900123", "BT1 1AA"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes("Built Power BI dashboards"));
  assert.ok(Array.isArray(input));
  const user = (input as { role: string; content: unknown }[])[1]!;
  const parts = user.content as { text: string; prompt_cache_breakpoint?: unknown }[];
  assert.ok(parts[0]!.prompt_cache_breakpoint, "candidate block marks the cache breakpoint");
  assert.ok(parts[0]!.text.includes("<candidate_fact_base>"));
  assert.ok(parts[1]!.text.startsWith("<job_advert>"));
  assert.equal(SCREEN_QUESTIONS.length, 2);
});

test("decide rejects a mock with the wrong number of answers", async () => {
  await assert.rejects(decide({ task: "job_screen", input: "x", questions: SCREEN_QUESTIONS, mock: () => [] }), /wrong number/);
});

test("screenMany saves sealed results and records usage; screened jobs aren't screened again", async () => {
  const a = add("Data Analyst", "Data Analyst using SQL and Power BI for reporting dashboards.", 70);
  const b = add("Head Chef", "Run a busy kitchen.", 0);
  assert.ok(unscreenedCandidates(50).some((j) => j.id === a));
  const res = await screenMany([a, b]);
  assert.deepEqual(res, { screened: 2, failed: 0, errors: [] });
  const ja = getJob(a)!;
  assert.equal(ja.screenModel, "mock");
  assert.ok(ja.screen && ja.screen.fit.length === 5);
  assert.equal(ja.screenScore, Math.round(ja.screen.score));
  assert.ok(ja.screenScore! > getJob(b)!.screenScore!, "the relevant job screens higher");
  const raw = all<{ screen_json: string }>("SELECT screen_json FROM jobs WHERE id = ?", a)[0]!;
  assert.ok(!raw.screen_json.includes("worth_considering") && !raw.screen_json.includes("probability"), "screen_json is encrypted");
  assert.ok(!unscreenedCandidates(50).some((j) => j.id === a || j.id === b));
  assert.ok(all("SELECT 1 FROM ai_usage WHERE task = 'job_screen'").length >= 2);
});

test("with screening on, the screen score gates auto-assessment instead of the prescore", () => {
  for (const j of unscoredCandidates(0, 500)) setTriage(j.id, "dismissed"); // isolate from earlier tests
  const high = add("Strong screen, low keywords", "x", 5);
  const low = add("Weak screen, high keywords", "x", 90);
  const blocked = add("Strong screen, hard blocker", "x", 90);
  const unscreened = add("Not screened, high keywords", "x", 60);
  const unscreenedLow = add("Not screened, low keywords", "x", 5);
  saveScreen(getJob(high)!, toScreenResult(fit([0, 0, 0, 0.2, 0.8])), "test");
  saveScreen(getJob(low)!, toScreenResult(fit([0.7, 0.3, 0, 0, 0])), "test");
  saveScreen(getJob(blocked)!, toScreenResult(fit([0, 0, 0, 0, 1], 0.95)), "test");

  const gated = unscoredCandidates(20, 50, 50).map((j) => j.id);
  assert.deepEqual(gated, [high, unscreened], "screened jobs first by screen score, then unscreened by prescore");

  const old = unscoredCandidates(20, 50).map((j) => j.id);
  assert.deepEqual(new Set(old), new Set([low, blocked, unscreened]), "screening off keeps the prescore gate");
  assert.ok(!old.includes(unscreenedLow));
});

test("auc and threshold table", () => {
  assert.equal(auc([{ positive: true, score: 80 }, { positive: false, score: 20 }]), 1);
  assert.equal(auc([{ positive: true, score: 20 }, { positive: false, score: 80 }]), 0);
  assert.equal(auc([{ positive: true, score: 50 }, { positive: false, score: 50 }]), 0.5);
  assert.equal(auc([{ positive: true, score: 50 }]), null);
  const rows = thresholdTable(
    [
      { positive: true, score: 80 },
      { positive: true, score: 45 },
      { positive: false, score: 60 },
      { positive: false, score: 10 },
    ],
    [50],
  );
  assert.deepEqual(rows, [{ threshold: 50, keptPositives: 0.5, droppedNegatives: 0.5, precision: 0.5 }]);
});

test("spearman rank correlation", () => {
  assert.equal(spearman([[1, 10], [2, 20], [3, 30]]), 1);
  assert.equal(spearman([[1, 30], [2, 20], [3, 10]]), -1);
  assert.equal(spearman([[1, 5], [2, 900], [3, 1000]]), 1, "uses ranks, not values");
  assert.equal(spearman([[1, 1], [2, 1], [3, 1]]), null, "no variation");
  assert.equal(spearman([[1, 1], [2, 2]]), null, "too few pairs");
  const tied = spearman([[1, 1], [1, 2], [2, 3], [3, 3]])!;
  assert.ok(tied > 0.7 && tied < 1);
});
