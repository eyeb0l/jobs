import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { candidateCv } from "../fixtures/cv-grounding";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-fast-mode-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[key];

// The real server actions run here. Only the parts of Next.js that need a live request are replaced.
const stubs: Record<string, string> = {
  "next/cache": "export const revalidatePath = () => {};",
  "next/navigation": "export const redirect = (url) => { throw Object.assign(new Error('redirected'), { url }); };",
  "next/headers": "export const cookies = async () => ({ get: () => ({ value: 'unit-session' }) }); export const headers = async () => new Headers();",
};
registerHooks({
  resolve: (specifier, context, next) => stubs[specifier]
    ? { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, format: "module", shortCircuit: true }
    : next(specifier, context),
});

const { DatabaseSync } = await import("node:sqlite");
const { z } = await import("zod");
const { sha256 } = await import("../../src/lib/crypto");
const { all, db, get, run } = await import("../../src/lib/db");
const { DECISIONS_MODEL, DOCUMENT_GENERATION_TASKS, MODELS, TASKS, fastModeCost, modelInfo, supportsFastMode } = await import("../../src/lib/ai/models");
type Task = import("../../src/lib/ai/models").Task;
const { generateStructured } = await import("../../src/lib/ai/client");
const { ConfigSchema, getConfig, saveConfig, setSecret } = await import("../../src/lib/settings");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { ProfileSchema } = await import("../../src/lib/types");
const { insertJob } = await import("../../src/lib/jobs");
const { getDocument } = await import("../../src/lib/documents");
const { reviseCv, tailorCv, writeCoverLetter } = await import("../../src/lib/cv/generate");
const { fastChoice } = await import("../../src/components/fast-mode");
const { saveAiAction } = await import("../../src/app/actions/settings");
const { generateAction } = await import("../../src/app/actions/jobs");
const { reviseCvAction, saveDocumentAction } = await import("../../src/app/actions/documents");

const originalFetch = globalThis.fetch;
const OPENAI = "gpt-6.1-terra";
const CLAUDE = "claude-opus-5-5";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const FAST_BETA = "fast-mode-2026-02-01";

saveCv(candidateCv);
saveProfile(ProfileSchema.parse({ fullName: "Test Candidate" }));
run("INSERT INTO sessions (token_hash, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?)",
  sha256("unit-session"), new Date().toISOString(), "2999-01-01", "2999-01-01");
const jobId = insertJob({
  source: "manual", externalId: null, url: null, title: "Administrative Assistant", company: "Example", location: "Bangor",
  remote: "onsite", description: "Help with administration and events.",
}, { locationOk: true, filterReason: null, prescore: 0, coverLetterRequested: null })!;

after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent { url: string; body: Record<string, any>; betas: string[] }
let sent: Sent[] = [];
/** How the fake provider says it served the call. Undefined leaves the field out of the response. */
let served: string | null | undefined;

const writerOutput: Record<string, unknown> = {
  tailored_cv: { headline: { text: "", sourceIds: [] }, summary: { text: "Volunteer.", sourceIds: ["ymca-admin"] }, experience: [], projects: [], skillIds: [], extraSkills: [], notes: [], gaps: [] },
  cover_letter: { recipientName: null, paragraphs: [{ text: "Volunteer.", sourceIds: ["ymca-admin"] }], notes: [] },
};

beforeEach(() => {
  sent = [];
  served = undefined;
  process.env.JOBS_AI_PROVIDER = "";
  run("DELETE FROM ai_usage");
  run("DELETE FROM documents");
  run("DELETE FROM settings WHERE key = 'config'");
  setSecret("openai_api_key", "sk-test-not-a-real-key");
  setSecret("anthropic_api_key", "sk-ant-test-not-a-real-key");
  // The fake usage is a million tokens a call, so the default budget would stop most tests.
  saveConfig((c) => { c.ai.autoVerify = false; c.ai.monthlyBudgetUsd = 0; });
  // Nothing in this file can reach a provider: every request is answered here.
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    sent.push({ url, body, betas: (new Headers(init?.headers).get("anthropic-beta") ?? "").split(",").filter(Boolean) });
    const ids = [...JSON.stringify(body).matchAll(/<statement id=\\"([^"\\]+)\\">/g)].map((m) => m[1]);
    const reply = (name?: string) => JSON.stringify((name && writerOutput[name])
      ?? (ids.length ? { results: ids.map((id) => ({ id, verdict: "supported", explanation: "Fixture" })) } : { ok: true }));
    if (url === "https://api.openai.com/v1/responses") {
      return Response.json({
        id: "resp_test", object: "response", status: "completed", model: body.model,
        output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: reply(body.text.format.name), annotations: [] }] }],
        usage: { input_tokens: 1_000_000, output_tokens: 1_000_000, total_tokens: 2_000_000 },
        ...(served === undefined ? {} : { service_tier: served }),
      });
    }
    assert.match(url, /^https:\/\/api\.anthropic\.com\/v1\/messages(\?|$)/);
    const properties = body.output_config.format.schema.properties;
    return Response.json({
      id: "msg_test", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
      content: [{ type: "text", text: reply(properties.headline ? "tailored_cv" : properties.paragraphs ? "cover_letter" : undefined) }],
      usage: { input_tokens: 1_000_000, output_tokens: 1_000_000, ...(served === undefined ? {} : { speed: served }) },
    });
  };
});

function route(task: Task, model: string, fast: boolean) {
  saveConfig((c) => { c.ai.routes[task] = { model, effort: "low", fast }; });
}
const call = (task: Task, fast?: boolean) => generateStructured({
  task, fast, schema: z.object({ ok: z.boolean() }), schemaName: "test", system: "system", input: "input", mock: () => ({ ok: true }),
});
const usage = () => all<{ task: string; model: string; fast: number; cost_usd: number; ok: number }>("SELECT task, model, fast, cost_usd, ok FROM ai_usage ORDER BY rowid");
const askedForFast = ({ body }: Sent) => body.service_tier === "fast" || body.speed === "fast";

test("only models with fast mode on the APIs we call are offered it, at twice the standard price", () => {
  assert.deepEqual(MODELS.filter((m) => m.fastMode).map((m) => m.id), [OPENAI, CLAUDE]);
  assert.deepEqual(modelInfo(OPENAI).fastMode, { inputPerM: 2, outputPerM: 10 });
  assert.deepEqual(modelInfo(CLAUDE).fastMode, { inputPerM: 8, outputPerM: 40 });
  const custom = ["gpt-6.3-astra", "gpt-6.2-astra", "gpt-6-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol",
    "claude-fable-5-2", "claude-mythos-5-2", "claude-opus-5"];
  for (const id of [OPENAI, CLAUDE, ...custom]) {
    const info = modelInfo(id);
    assert.ok(supportsFastMode(id), id);
    assert.equal(info.fastMode!.inputPerM, info.inputPerM * 2, id);
    assert.equal(info.fastMode!.outputPerM, info.outputPerM * 2, id);
    assert.equal(info.fastMode!.beta, id === "claude-opus-5" ? FAST_BETA : undefined, id);
  }
  // Opus 5.6 has fast mode on Google Cloud only, and the Claude API rejects the parameter.
  for (const id of ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1", "claude-opus-5-6", DECISIONS_MODEL.id, `ft:${OPENAI}:me::1`,
    `${OPENAI}-2026-10-01`, "gpt-7-unknown", "claude-unknown", "constructor", ""]) {
    assert.equal(supportsFastMode(id), false, id);
    assert.equal(fastModeCost(id), "", id);
  }
});

test("fast mode is limited to tailored CVs and cover letters", () => {
  assert.deepEqual([...DOCUMENT_GENERATION_TASKS], ["cv_tailor", "cover_letter"]);
  for (const task of Object.keys(TASKS) as Task[]) {
    assert.equal(supportsFastMode(OPENAI, task), task === "cv_tailor" || task === "cover_letter", task);
    assert.equal(supportsFastMode("claude-haiku-5-5", task), false, task);
  }
});

test("the price label is exact for listed models and marked as an estimate for custom ones", () => {
  assert.equal(fastModeCost(OPENAI), "2× cost ($2/$10 per MTok)");
  assert.equal(fastModeCost(CLAUDE), "2× cost ($8/$40 per MTok)");
  assert.equal(fastModeCost("gpt-6.2-sol"), "2× cost (estimated $20/$100 per MTok)");
});

test("saved settings without fast mode still load, and it is dropped where it can't apply", () => {
  const old = ConfigSchema.parse({ ai: { routes: { cv_tailor: { model: CLAUDE, effort: "high" } }, monthlyBudgetUsd: 7 } }).ai;
  assert.deepEqual(old.routes.cv_tailor, { model: CLAUDE, effort: "high", fast: false });
  assert.deepEqual(old.routes.cover_letter, { model: OPENAI, effort: "medium", fast: false });
  assert.equal(old.monthlyBudgetUsd, 7);
  const { routes } = ConfigSchema.parse({ ai: { routes: Object.fromEntries((Object.keys(TASKS) as Task[]).map((t) => [t, { model: OPENAI, effort: "low", fast: true }])) } }).ai;
  assert.deepEqual((Object.keys(TASKS) as Task[]).filter((t) => routes[t].fast), ["cv_tailor", "cover_letter"]);
  for (const model of ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1", "gpt-7-unknown"]) {
    assert.equal(ConfigSchema.parse({ ai: { routes: { cv_tailor: { model, effort: "low", fast: true } } } }).ai.routes.cv_tailor.fast, false, model);
  }
});

test("saving AI settings keeps fast mode only for a document task on a supported model", async () => {
  const form = (values: Record<string, string>) => {
    const fd = new FormData();
    const { routes } = getConfig().ai;
    for (const t of Object.keys(TASKS) as Task[]) {
      fd.set(`model_${t}`, routes[t].model);
      fd.set(`effort_${t}`, "medium");
    }
    for (const [k, v] of Object.entries({ maxAutoScorePerRun: "5", minPrescoreForAI: "20", screenMinScore: "50", monthlyBudgetUsd: "20", ...values })) fd.set(k, v);
    return fd;
  };
  const fastTasks = () => (Object.keys(TASKS) as Task[]).filter((t) => getConfig().ai.routes[t].fast);
  const save = async (values: Record<string, string>) => assert.equal((await saveAiAction(null, form(values)))?.ok, true);

  await save({ fast_cv_tailor: "on" });
  assert.deepEqual(fastTasks(), ["cv_tailor"]);
  await save({ model_cv_tailor: CLAUDE, fast_cv_tailor: "on", fast_cover_letter: "on" });
  assert.deepEqual(fastTasks(), ["cv_tailor", "cover_letter"]);
  await save({ model_cv_tailor: "__custom", custom_cv_tailor: " gpt-6.2-sol ", fast_cv_tailor: "on" });
  assert.deepEqual(getConfig().ai.routes.cv_tailor, { model: "gpt-6.2-sol", effort: "medium", fast: true });
  // Hand-made requests for models or tasks that have no toggle.
  for (const model of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-fable-5-1"]) {
    await save({ model_cv_tailor: model, ...Object.fromEntries(Object.keys(TASKS).map((t) => [`fast_${t}`, "on"])) });
    assert.deepEqual(fastTasks(), ["cover_letter"], model);
  }
  await save({ model_cv_tailor: "__custom", custom_cv_tailor: "ft:gpt-6.1-terra:me::1", fast_cv_tailor: "on" });
  assert.deepEqual(fastTasks(), []);
  await save({ model_cv_tailor: OPENAI, fast_cv_tailor: "yes" });
  assert.deepEqual(fastTasks(), []);
});

test("OpenAI: fast requests use the fast tier and are charged at the rate actually served", async () => {
  route("cv_tailor", OPENAI, true);
  for (const [tier, fast] of [["priority", true], ["fast", true], [undefined, true], [null, true], ["default", false], ["flex", false], ["scale", false]] as const) {
    served = tier;
    const result = await call("cv_tailor");
    assert.equal(result.fast, fast, String(tier));
    assert.equal(sent.at(-1)!.body.service_tier, "fast");
    assert.deepEqual({ ...usage().at(-1)! }, { task: "cv_tailor", model: OPENAI, fast: fast ? 1 : 0, cost_usd: fast ? 12 : 6, ok: 1 }, String(tier));
    run("DELETE FROM ai_usage");
  }
});

test("Anthropic: fast requests set speed, keep the refusal fallback and are charged at the speed served", async () => {
  route("cover_letter", CLAUDE, true);
  for (const [speed, fast] of [["fast", true], [undefined, true], [null, true], ["standard", false]] as const) {
    served = speed;
    const result = await call("cover_letter");
    assert.equal(result.fast, fast, String(speed));
    const { body, betas } = sent.at(-1)!;
    assert.equal(body.speed, "fast");
    assert.equal(body.fallbacks, "default");
    assert.equal(betas.filter((b) => b === FALLBACK_BETA).length, 1);
    assert.ok(!betas.includes(FAST_BETA), "Opus 5.5 needs no fast mode header");
    assert.deepEqual({ ...usage().at(-1)! }, { task: "cover_letter", model: CLAUDE, fast: fast ? 1 : 0, cost_usd: fast ? 48 : 24, ok: 1 }, String(speed));
    run("DELETE FROM ai_usage");
  }
});

test("Claude Opus 5 sends the fast mode beta header alongside the fallback, and only when fast", async () => {
  route("cv_tailor", "claude-opus-5", true);
  await call("cv_tailor");
  await call("cv_tailor", false);
  const [fast, standard] = sent;
  for (const beta of [FALLBACK_BETA, FAST_BETA]) assert.equal(fast!.betas.filter((b) => b === beta).length, 1, beta);
  assert.equal(fast!.body.speed, "fast");
  assert.ok(standard!.betas.includes(FALLBACK_BETA) && !standard!.betas.includes(FAST_BETA));
  assert.ok(!("speed" in standard!.body));
  for (const { body } of sent) assert.equal(body.fallbacks, "default");
  // Models outside the fallback list still work without either header.
  route("cv_tailor", "claude-fable-5-2", true);
  await call("cv_tailor");
  assert.equal(sent.at(-1)!.body.speed, "fast");
  assert.ok(!("fallbacks" in sent.at(-1)!.body));
  assert.ok(![FALLBACK_BETA, FAST_BETA].some((b) => sent.at(-1)!.betas.includes(b)));
});

test("a call served in fast mode without being asked is still recorded, charged and labelled as fast", async () => {
  // An OpenAI project can default to Fast. The unknown model has no listed fast price, so it is charged at 2×.
  const cases: [Task, string, string, number][] = [
    ["cv_tailor", OPENAI, "priority", 12],
    ["cover_letter", OPENAI, "fast", 12],
    ["verify", OPENAI, "priority", 12],
    ["cv_tailor", "gpt-7-unknown", "priority", 120],
    ["cv_tailor", "gpt-7-unknown", "default", 60],
    ["cover_letter", CLAUDE, "fast", 48],
    ["job_match", CLAUDE, "fast", 48],
    ["cv_tailor", "claude-unknown", "fast", 120],
    ["cv_tailor", CLAUDE, "standard", 24],
  ];
  for (const [task, model, reported, cost] of cases) {
    const label = `${task} ${model} ${reported}`;
    const fast = reported === "fast" || reported === "priority";
    route(task, model, false);
    served = reported;
    run("DELETE FROM ai_usage");
    assert.equal((await call(task)).fast, fast, label);
    assert.ok(!askedForFast(sent.at(-1)!), label);
    assert.deepEqual({ ...usage()[0]! }, { task, model, fast: fast ? 1 : 0, cost_usd: cost, ok: 1 }, label);
  }
  for (const [model, reported] of [[OPENAI, "priority"], [OPENAI, "fast"], [CLAUDE, "fast"]] as const) {
    route("cv_tailor", model, false);
    route("cover_letter", model, false);
    served = reported;
    const cv = await tailorCv(jobId, { fast: false });
    const next = await reviseCv(cv, [{ about: null, text: "Ran weekly inductions." }], { fast: false });
    const letter = await writeCoverLetter(jobId, { fast: false });
    for (const id of [cv, next, letter]) assert.equal(getDocument(id)!.content.fastMode, true, `${model} ${reported}`);
  }
});

test("no call asks for fast mode when it is off, unsupported or not a document task", async () => {
  const cases: [Task, string, boolean, boolean | undefined][] = [
    ["cv_tailor", OPENAI, false, undefined],
    ["cv_tailor", OPENAI, true, false],
    ["cv_tailor", CLAUDE, false, undefined],
    ["cover_letter", CLAUDE, true, false],
    ...["claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1", "claude-opus-5-6", "gpt-7-unknown"].map((m): [Task, string, boolean, boolean] => ["cv_tailor", m, true, true]),
    ...(Object.keys(TASKS) as Task[]).filter((t) => !DOCUMENT_GENERATION_TASKS.has(t)).flatMap((t): [Task, string, boolean, boolean][] => [[t, OPENAI, true, true], [t, CLAUDE, true, true]]),
  ];
  for (const [task, model, saved, override] of cases) {
    const label = `${task} ${model}`;
    route(task, model, saved);
    run("DELETE FROM ai_usage");
    const result = await call(task, override);
    const { body, betas } = sent.at(-1)!;
    assert.ok(!("speed" in body), label);
    // Fast-capable OpenAI models name the standard tier, so a project that defaults to Fast can't apply it.
    if (model === OPENAI) assert.equal(body.service_tier, "default", label);
    else assert.ok(!("service_tier" in body), label);
    assert.ok(!betas.includes(FAST_BETA), label);
    assert.equal(result.fast, false, label);
    const { inputPerM, outputPerM } = modelInfo(model);
    assert.equal(usage()[0]!.fast, 0, label);
    assert.equal(usage()[0]!.cost_usd, inputPerM + outputPerM, label);
  }
});

test("a busy Claude fast mode explains the way out and records the failed call", async (t) => {
  route("cv_tailor", CLAUDE, true);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ type: "error", error: { type: "rate_limit_error", message: "Fast mode limit" } }, { status: 429, headers: { "retry-after-ms": "1" } }));
  await assert.rejects(call("cv_tailor"), /turn off Fast mode/);
  assert.deepEqual(usage().map(({ fast, cost_usd, ok }) => ({ fast, cost_usd, ok })), [{ fast: 1, cost_usd: 0, ok: 0 }]);
  await assert.rejects(call("cv_tailor", false), /rate limit or quota reached/);
});

for (const model of [OPENAI, CLAUDE]) {
  test(`${model}: CVs, revisions and letters follow Settings unless the run overrides it`, async () => {
    saveConfig((c) => { c.ai.autoVerify = true; });
    for (const saved of [false, true]) {
      route("cv_tailor", model, saved);
      route("cover_letter", model, saved);
      for (const override of [undefined, false, true]) {
        const expected = override ?? saved;
        const label = `saved ${saved}, override ${override}`;
        const cv = await tailorCv(jobId, { fast: override });
        const next = await reviseCv(cv, [{ about: null, text: "Ran weekly inductions." }], { fast: override });
        const letter = await writeCoverLetter(jobId, { fast: override });
        for (const id of [cv, next, letter]) assert.equal(getDocument(id)!.content.fastMode, expected || undefined, label);
        const writers = sent.filter((s) => JSON.stringify(s.body).includes("candidate_fact_base"));
        assert.deepEqual(writers.map(askedForFast), [expected, expected, expected], label);
        const checks = sent.filter((s) => !writers.includes(s));
        assert.deepEqual(checks.map(askedForFast), [false, false, false], "the fact-check always runs at standard speed");
        sent = [];
      }
    }
    // Callers that pass no options at all use the saved setting.
    assert.equal(getDocument(await tailorCv(jobId))!.content.fastMode, true);
    assert.equal(getDocument(await writeCoverLetter(jobId))!.content.fastMode, true);
  });
}

test("a document served at standard speed isn't labelled as fast", async () => {
  route("cv_tailor", OPENAI, true);
  served = "default";
  assert.equal(getDocument(await tailorCv(jobId))!.content.fastMode, undefined);
});

test("unticking a default-on toggle turns fast mode off for that run", async () => {
  process.env.JOBS_AI_PROVIDER = "mock";
  route("cv_tailor", OPENAI, true);
  route("cover_letter", OPENAI, true);
  // Both actions finish by opening the document they wrote.
  const written = async (action: typeof generateAction, fields: [string, string][]) => {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    const url: string = await action(null, fd).then((r) => assert.fail(JSON.stringify(r)), (e) => e.url ?? assert.fail(e));
    return getDocument(/^\/documents\/([\w-]+)/.exec(url)![1]!)!;
  };
  const submit = async (kind: "cv" | "cover_letter", fields: [string, string][]) => {
    const doc = await written(generateAction, [["id", jobId], ["kind", kind], ...fields]);
    assert.equal(doc.kind, kind);
    return !!doc.content.fastMode;
  };
  const shown: [string, string] = ["fast_override", "1"];
  assert.equal(await submit("cv", [shown]), false, "shown and unticked");
  assert.equal(await submit("cover_letter", [shown]), false);
  assert.equal(await submit("cv", [shown, ["fast", "cv cover_letter"]]), true);
  assert.equal(await submit("cover_letter", [shown, ["fast", "cv cover_letter"]]), true);
  assert.equal(await submit("cv", [shown, ["fast", "cover_letter"]]), false, "ticked for the other document");
  assert.equal(await submit("cv", []), true, "no toggle on the form uses the saved setting");

  const cv = getDocument(await tailorCv(jobId))!;
  const revise = async (fields: [string, string][]) =>
    !!(await written(reviseCvAction, [["id", cv.id], ["revision", cv.updatedAt], ["extra", "Ran weekly inductions."], ...fields])).content.fastMode;
  assert.equal(await revise([shown]), false);
  assert.equal(await revise([shown, ["fast", "cv"]]), true);
  assert.equal(await revise([]), true);

  assert.ok(usage().every((u) => u.cost_usd === 0 && u.model === "mock"));
  assert.ok(usage().some((u) => u.fast === 1) && usage().some((u) => u.fast === 0));
  assert.equal(sent.length, 0, "mock mode makes no requests");
});

test("saving a document can't remove or fake how it was written", async () => {
  process.env.JOBS_AI_PROVIDER = "mock";
  for (const write of [tailorCv, writeCoverLetter]) {
    for (const wroteFast of [true, false]) {
      const id = await write(jobId, { fast: wroteFast });
      const before = getDocument(id)!;
      assert.equal(before.content.fastMode, wroteFast || undefined);
      const { fastMode: _, ...stripped } = before.content;
      let revision = before.updatedAt;
      for (const [content, status] of [[stripped, undefined], [{ ...stripped, fastMode: !wroteFast }, undefined], [{ ...stripped, fastMode: !wroteFast }, "final"]] as const) {
        const saved = await saveDocumentAction(id, JSON.stringify({ ...content, notes: ["Edited"] }), revision, status);
        assert.ok(saved.ok, JSON.stringify(saved));
        revision = saved.revision;
        const after = getDocument(id)!;
        assert.equal(after.content.fastMode, wroteFast || undefined, `${before.kind} written ${wroteFast ? "fast" : "at standard speed"}`);
        assert.deepEqual(after.content.notes, ["Edited"], "the edit itself is saved");
      }
      assert.equal(getDocument(id)!.status, "final");
    }
  }
});

test("fastChoice distinguishes an unticked box from a form without one", () => {
  assert.equal(fastChoice(new FormData(), "cv"), undefined);
  const fd = new FormData();
  fd.append("fast_override", "1");
  assert.equal(fastChoice(fd, "cv"), false);
  fd.append("fast", "cv");
  assert.equal(fastChoice(fd, "cv"), true);
  assert.equal(fastChoice(fd, "cover_letter"), false);
});

test("the ledger migration keeps existing rows as standard speed and can run twice", () => {
  const file = path.join(dir, "jobs.db");
  const version = get<{ version: number }>("SELECT version FROM schema_version")!.version;
  const reopen = (sql: string) => {
    db().close();
    const raw = new DatabaseSync(file);
    raw.exec(sql);
    raw.close();
    delete (globalThis as { __jobsDb?: unknown }).__jobsDb;
  };
  reopen(`DELETE FROM ai_usage; ALTER TABLE ai_usage DROP COLUMN fast; UPDATE schema_version SET version = 9;
    INSERT INTO ai_usage (created_at, task, provider, model, input_tokens, output_tokens, cost_usd, ok) VALUES ('2026-12-01', 'cv_tailor', 'openai', '${OPENAI}', 1, 1, 0.5, 1);`);
  assert.deepEqual(usage().map(({ fast, cost_usd }) => ({ fast, cost_usd })), [{ fast: 0, cost_usd: 0.5 }]);
  assert.equal(get<{ version: number }>("SELECT version FROM schema_version")!.version, version);
  reopen("UPDATE schema_version SET version = 9;");
  assert.equal(usage().length, 1);
});
