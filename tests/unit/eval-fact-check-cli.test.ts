import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { promisify } from "node:util";
import { isolatedData } from "../fixtures/unit";
import { DEFAULT_MODEL, modelInfo, TASKS } from "../../src/lib/ai/models";
import { monthRangeUtc, monthStartUtc } from "../../src/lib/text";

const dir = isolatedData("jobs-eval-checker-");
const source = join(dir, "settings");
const key = join(source, "master.key");
const calls = join(dir, "calls");
process.env.JOBS_DATA_DIR = source;
process.env.JOBS_AI_PROVIDER = "mock";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
const { db, run } = await import("../../src/lib/db");
const { setSecret } = await import("../../src/lib/settings");
after(() => { db().close(); fs.rmSync(dir, { recursive: true, force: true }); });

beforeEach(() => {
  fs.rmSync(calls, { force: true });
  db().exec("DELETE FROM settings; DELETE FROM ai_usage");
  setSecret("openai_api_key", "synthetic-openai-credential");
});

function config(verify: object, monthlyBudgetUsd = 20) {
  run("INSERT OR REPLACE INTO settings VALUES ('config', ?, 'x')", JSON.stringify({ ai: { routes: { verify }, monthlyBudgetUsd } }));
}

function invocation(fixture: string, live = true) {
  const out = join(dir, "evidence", fixture);
  const args = ["--conditions=react-server", "--import", "tsx", "--import", "./tests/fixtures/eval-provider.ts",
    "scripts/eval-fact-check.ts", "--from", source, "--key", key, "--out", out];
  if (live) args.push("--live");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", HOME: dir, TMPDIR: dir, JOBS_DATA_DIR: dir, JOBS_KEY_FILE: "", JOBS_SCHEDULER: "off",
    EVAL_FIXTURE: fixture, JOBS_AI_PROVIDER: fixture === "mock" ? "mock" : "" };
  return { out, args, env };
}

function evaluate(fixture: string, live = true) {
  const { out, args, env } = invocation(fixture, live);
  const { stdout, stderr, status } = spawnSync(process.execPath, args, { encoding: "utf8", env });
  assert.doesNotMatch(stdout + stderr, /synthetic-\w+-credential|private provider diagnostic/);
  assert.ok(!fs.readdirSync(dir).some(name => name.startsWith("jobs-eval-fact-check-")));
  return { stdout, stderr, status, out };
}

function report(out: string) {
  const file = join(out, "results.json");
  const json = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(json, /synthetic-\w+-credential|private provider diagnostic/);
  assert.ok(!json.includes(dir));
  assert.equal(fs.statSync(out).mode & 0o777, 0o700);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  return JSON.parse(json);
}

test("free preflight reads one route, honours older settings and counts only this UTC month's spend", () => {
  assert.equal(monthStartUtc(new Date("2026-02-01T00:30:00+01:00")), "2026-01-01T00:00:00.000Z");
  const [start, reset] = monthRangeUtc();
  for (const time of [start, new Date(Date.parse(start) - 1).toISOString(), reset]) {
    run("INSERT INTO ai_usage (created_at, task, provider, model, cost_usd, ok) VALUES (?, 'verify', 'openai', ?, 3, 1)", time, DEFAULT_MODEL);
  }
  const preflight = () => {
    const { status, stderr, out, stdout } = evaluate("free", false);
    assert.equal(status, 0, stderr);
    assert.equal(fs.existsSync(out), false);
    assert.equal(fs.existsSync(calls), false);
    return JSON.parse(stdout);
  };
  const first = preflight();
  assert.equal(first.estimateOnly, true);
  assert.deepEqual(first.route, { model: DEFAULT_MODEL, effort: TASKS.verify.defaultEffort });
  assert.equal(first.remainingBudget, 17);
  assert.equal(first.requests, 9);
  assert.equal(first.judgements, 180);
  const outputAllowance = 9 * 8000 * modelInfo(DEFAULT_MODEL).outputPerM / 1e6 * 1.25;
  assert.ok(first.estimatedUsd > outputAllowance, "the estimate also includes inputs and per-request overhead");
  assert.equal(first.estimateWithRetries, first.estimatedUsd * 2);
  config({ model: "claude-haiku-5-5", effort: "medium" }, 0);
  const other = preflight();
  assert.deepEqual(other.route, { model: "claude-haiku-5-5", effort: "medium" });
  assert.equal(other.remainingBudget, null);
  assert.ok(Math.abs(other.estimatedUsd * 10 - first.estimatedUsd) < 1e-8);
});

test("live opt-in still refuses mock AI, missing credentials, expensive routes and insufficient budget before dispatch", () => {
  const refused = (fixture: string, error: RegExp) => {
    const { status, stderr, out } = evaluate(fixture);
    assert.equal(status, 1);
    assert.match(stderr, error);
    assert.equal(fs.existsSync(out), false);
    assert.equal(fs.existsSync(calls), false);
  };
  refused("mock", /mock AI enabled/);
  config({ model: "claude-haiku-5-5", effort: "medium" });
  refused("no-key", /No stored credential/);
  config({ model: "claude-opus-5-5", effort: "medium" });
  refused("expensive", /evaluation allowance/);
  config({ model: DEFAULT_MODEL, effort: "medium" }, 0.01);
  refused("budget", /Insufficient remaining/);
});

for (const provider of ["openai", "anthropic"]) {
  test(`${provider}: a non-JSON 403 reaches the SDK once and yields no accuracy observations`, () => {
    if (provider === "anthropic") {
      config({ model: "claude-haiku-5-5", effort: "medium" });
      setSecret("anthropic_api_key", "synthetic-anthropic-credential");
    }
    const { out, status } = evaluate("403-" + provider);
    assert.equal(status, 1);
    assert.equal(fs.readFileSync(calls, "utf8").trim(), `https://api.${provider}.com/v1/${provider === "openai" ? "responses" : "messages"}`);
    const { totals, requests, complete, usage, error } = report(out);
    assert.equal(complete, false);
    assert.match(error, /rejected the API key \(403\)/);
    assert.equal(requests[0].attempts[0].status, 403);
    assert.match(requests[0].attempts[0].parseError, /response/i);
    assert.equal(totals.providerAttempts, 1);
    assert.equal(totals.missingUsage, 0);
    assert.equal(totals.judgements, 0);
    assert.equal(totals.missingVerdicts, 20);
    assert.deepEqual([totals.falseRejections, totals.missedUnsupportedClaims, totals.labelDisagreements], [[], [], []]);
    assert.equal(usage.length, 1);
    assert.equal(usage[0].ok, 0);
    assert.equal("error" in usage[0], false);
  });
}

test("only unambiguous, valid verdicts for issued IDs enter incomplete accuracy totals", () => {
  const { out, status } = evaluate("partial");
  assert.equal(status, 1);
  const { totals, requests, complete } = report(out);
  assert.equal(complete, false);
  assert.equal(totals.judgements, 17);
  assert.equal(totals.missingUsage, 0);
  assert.deepEqual([totals.inputTokens, totals.outputTokens], [1000, 2000]);
  assert.equal(totals.costUsdAtStandardRates, 0.011);
  assert.equal(totals.missingVerdicts, 1);
  assert.equal(totals.duplicateVerdicts, 1);
  assert.equal(totals.invalidVerdicts, 1);
  assert.equal(totals.unexpectedResults, 1);
  assert.equal(totals.exactMatches + totals.labelDisagreements.length, 17);
  assert.equal(requests[0].attempts[0].results.length, 21);
  assert.equal(requests[0].rows.length, 20);
  assert.equal(requests[0].rows[0].actual, null);
  assert.equal(requests[0].rows[1].actual, null);
});

test("a truncated Claude answer is charged once and agrees with the provider usage", () => {
  config({ model: "claude-haiku-5-5", effort: "medium" });
  setSecret("anthropic_api_key", "synthetic-anthropic-credential");
  const { out, status } = evaluate("truncated");
  assert.equal(status, 1);
  const { totals, complete } = report(out);
  assert.equal(complete, false);
  assert.equal(totals.judgements, 0);
  assert.deepEqual([totals.inputTokens, totals.outputTokens], [3500, 8000]);
  assert.equal(totals.costUsdAtStandardRates, 0.00435);
  assert.equal(totals.costUsdAsRecorded, totals.costUsdAtStandardRates);
});

test("a valid reply with unknown usage is identified in the totals", () => {
  const { status, out } = evaluate("no-usage");
  assert.equal(status, 0);
  assert.equal(report(out).totals.missingUsage, 9);
});

test("a wrong key does not consume the output directory or dispatch a request", () => {
  const { out, args, env } = invocation("setup");
  const wrong = join(dir, "wrong.key");
  fs.writeFileSync(wrong, Buffer.alloc(32).toString("base64"));
  args[args.indexOf("--key") + 1] = wrong;
  assert.equal(spawnSync(process.execPath, args, { env }).status, 1);
  assert.equal(fs.existsSync(calls), false);
  assert.equal(fs.existsSync(out), false);
  assert.equal(evaluate("setup").status, 0);
});

test("provider diagnostics cannot leak into ordinary CLI output or failed-trial evidence", () => {
  for (const [fixture, code] of [["error", 400], ["redirect", 302]] as const) {
    const { out, status } = evaluate(fixture);
    assert.equal(status, 1);
    const { error, totals } = report(out);
    assert.equal(error, `Provider request failed (HTTP ${code}).`);
    assert.equal(totals.judgements, 0);
    assert.equal(totals.providerAttempts, 1);
  }
});

test("a selected Anthropic verifier uses its credential, effort and standard catalogue rates", () => {
  config({ model: "claude-haiku-5-5", effort: "low" });
  setSecret("openai_api_key", null);
  setSecret("anthropic_api_key", "synthetic-anthropic-credential");
  const { out, status, stderr } = evaluate("claude");
  assert.equal(status, 0, stderr);
  const { model, effort, totals, complete, usage } = report(out);
  assert.equal(model, "claude-haiku-5-5");
  assert.equal(effort, "low");
  assert.equal(complete, true);
  assert.equal(usage[0].provider, "anthropic");
  assert.equal(totals.judgements, 180);
  assert.equal(totals.costUsdAtStandardRates, 0.0054);
  assert.ok(Math.abs(totals.costUsdAsRecorded - totals.costUsdAtStandardRates) < 1e-8);
});

test("retried trials export restricted usage, standard and served-tier costs and two evidence configurations", () => {
  const { out, status, stderr } = evaluate("retry");
  assert.equal(status, 0, stderr);
  const { requests, totals, complete, usage, scope, model, sourceCodeSha256 } = report(out);
  assert.equal(complete, true);
  assert.equal(model, DEFAULT_MODEL);
  assert.match(sourceCodeSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(scope, /deployed|production/i);
  assert.match(scope, /two evidence/i);
  assert.equal(totals.requests, 9);
  assert.equal(totals.providerAttempts, 10);
  assert.equal(totals.judgements, 180);
  assert.equal(totals.exactMatches, 54);
  assert.equal(totals.missedUnsupportedClaims.length, 126);
  assert.equal(totals.inputTokens, 9000);
  assert.equal(totals.costUsdAtStandardRates, 0.009);
  assert.ok(Math.abs(totals.costUsdAsRecorded - 0.01) < 1e-8);
  assert.equal(usage.length, 9);
  assert.deepEqual(usage.map((r: { cost_usd: number }) => r.cost_usd), [0.002, ...Array(8).fill(0.001)]);
  assert.equal(usage[0].fast, 1);
  assert.equal(usage[1].fast, 0);
  assert.deepEqual(requests[0].attempts.map((r: { status: number }) => r.status), [503, 200]);
  for (const { flow, input } of requests) {
    assert.equal(input.includes("<job_advert>"), flow !== "cv");
    assert.doesNotMatch(input, /completed-degree|wrong-institution|Form question:/);
  }
  assert.equal(db().prepare("SELECT 1 FROM ai_usage").get(), undefined);
});

test("competing checker runs cannot dispatch twice or overwrite earlier evidence", async () => {
  const { out, args, env } = invocation("race");
  const start = () => promisify(execFile)(process.execPath, args, { env });
  const runs = await Promise.allSettled([start(), start()]);
  assert.equal(runs.filter(r => r.status === "fulfilled").length, 1);
  const other = runs.find(r => r.status === "rejected")!;
  assert.match(other.reason.stderr, /Choose a new output directory/);
  assert.equal(report(out).complete, true);
  const first = fs.readFileSync(join(out, "results.json"));
  assert.equal(evaluate("race").status, 1);
  assert.deepEqual(fs.readFileSync(join(out, "results.json")), first);
  assert.equal(fs.readFileSync(calls, "utf8").trim().split("\n").length, 9);
});
