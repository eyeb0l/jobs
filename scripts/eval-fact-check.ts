/** Opt-in, paid evaluation of the shared checker. Reads source settings only; writes to a private temporary DB. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDecipheriv, createHash, randomBytes, randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { DEFAULT_MODEL, ledgerUsd, modelInfo, TASKS } from "../src/lib/ai/models";
import { monthRangeUtc } from "../src/lib/text";
import { factCheckInput, sourceMap } from "../src/lib/cv/verify";
import { factCheckSystem } from "../src/lib/ai/prompts";
import { candidateCv, groundingCases, semanticCases } from "../tests/fixtures/cv-grounding";
import type { Statement } from "../src/lib/cv/doc-types";

const { values: args } = parseArgs({ options: {
  from: { type: "string" }, key: { type: "string" }, out: { type: "string" }, live: { type: "boolean", default: false },
} });
if (!args.from || !args.key || !args.out) throw new Error("Usage: node --conditions=react-server --import tsx scripts/eval-fact-check.ts --from <settings data dir> --key <existing master.key> --out <new artifact dir> [--live]");
const sourceDb = path.join(path.resolve(args.from), "jobs.db");
const masterKeyPath = path.resolve(args.key);
if (!fs.existsSync(sourceDb) || !fs.existsSync(masterKeyPath)) throw new Error("Existing settings database and master key are required; neither will be created.");
function readVerifier() {
  const source = new DatabaseSync(sourceDb, { readOnly: true });
  try {
    const setting = source.prepare("SELECT value FROM settings WHERE key=?");
    const raw = setting.get("config");
    const ai = raw ? JSON.parse(String(raw.value)).ai : undefined;
    const route = ai?.routes?.verify ?? { model: DEFAULT_MODEL, effort: TASKS.verify.defaultEffort };
    const info = modelInfo(route.model);
    const secretName = info.provider === "anthropic" ? "anthropic_api_key" : "openai_api_key";
    const sealedKey = setting.get(`secret:${secretName}`)?.value as string | undefined;
    const budget = ai?.monthlyBudgetUsd ?? 20;
    const spend = source.prepare("SELECT COALESCE(SUM(cost_usd),0) AS cost FROM ai_usage WHERE created_at>=? AND created_at<?").get(...monthRangeUtc())!.cost;
    return { route, info, secretName, sealedKey, remainingBudget: budget > 0 ? Math.max(0, budget - ledgerUsd(Number(spend))) : null };
  } finally { source.close(); }
}
const { route, info, secretName, sealedKey, remainingBudget } = readVerifier();
const cases = [...groundingCases, ...semanticCases];
const contexts = ["cv", "cover_letter", "form_answer"] as const;
const advert = "Administrative Assistant at Example in Bangor. Help with administration and events.";
const system = factCheckSystem();
const repetitions = 3;
const sourcesFor = (flow: typeof contexts[number]) => sourceMap(candidateCv, flow === "cv" ? {} : { job: advert });
const placeholders = cases.map((c, i) => ({ ...c, id: `statement-${String(i).padStart(16, "0")}` }));
const standardUsd = (input: number, output: number) => (input * info.inputPerM + output * info.outputPerM) / 1e6;
const estimatedUsd = contexts.reduce((sum, flow) => {
  const inputTokens = Math.ceil((system.length + factCheckInput(placeholders, sourcesFor(flow)).length) / 3) + 1000;
  return sum + standardUsd(inputTokens, 8000);
}, 0) * repetitions * 1.25;
const estimateWithRetries = estimatedUsd * 2;
const requests = repetitions * contexts.length;
console.log(JSON.stringify({ estimateOnly: !args.live, route, requests, judgements: requests * cases.length, estimatedUsd, estimateWithRetries, remainingBudget }));
if (!args.live) process.exit(0);
if (process.env.JOBS_AI_PROVIDER === "mock") throw new Error("Refusing a live evaluation with mock AI enabled.");
if (estimateWithRetries > 1) throw new Error("The selected route exceeds the previously quoted US$1 evaluation allowance.");
if (remainingBudget !== null && remainingBudget < estimateWithRetries) throw new Error("Insufficient remaining Jobs monthly budget for this evaluation estimate.");
if (!sealedKey) throw new Error("No stored credential for the configured verifier; no requests made.");
const out = path.resolve(args.out);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-eval-fact-check-"));
fs.chmodSync(temp, 0o700);
// Also remove isolated state on setup errors or interruption, before the main
// evaluation's finally block has become active. Credentials are never written.
process.once("exit", () => fs.rmSync(temp, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(130));
process.env.JOBS_DATA_DIR = temp;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_SCHEDULER = "off";
delete process.env.JOBS_AI_PROVIDER;
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_BASE_URL;
delete process.env.ANTHROPIC_BASE_URL;
const masterKey = Buffer.from(fs.readFileSync(masterKeyPath, "utf8").trim(), "base64");
if (masterKey.length !== 32) throw new Error("The existing master key is not 32 bytes.");
const [version, iv, tag, ciphertext] = sealedKey.split(".");
if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Unrecognised stored credential format.");
const decipher = createDecipheriv("aes-256-gcm", masterKey, Buffer.from(iv, "base64url"));
decipher.setAAD(Buffer.from(`secret:${secretName}`));
decipher.setAuthTag(Buffer.from(tag, "base64url"));
const credential = Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
masterKey.fill(0);
if (!credential.trim()) throw new Error("The stored provider credential is empty.");
process.env[secretName.toUpperCase()] = credential;
const redact = (value: unknown) => String(value).split(credential).join("[REDACTED]");
const { saveConfig } = await import("../src/lib/settings");
const { db, all } = await import("../src/lib/db");
const { verifyStatements } = await import("../src/lib/cv/generate");
saveConfig((c) => { c.ai.autoVerify = true; c.ai.routes.verify = route; c.ai.monthlyBudgetUsd = Math.min(1, remainingBudget ?? 1); });
const codeHash = createHash("sha256");
for (const file of ["src/lib/ai/prompts.ts", "src/lib/ai/client.ts", "src/lib/cv/verify.ts", "src/lib/cv/generate.ts", "src/lib/cv/doc-types.ts", "tests/fixtures/cv-grounding.ts"]) codeHash.update(fs.readFileSync(file));
const report: Record<string, any> = {
  startedAt: new Date().toISOString(), model: route.model, effort: route.effort,
  sourceCodeSha256: codeHash.digest("hex"), system, estimatedUsd, estimateWithRetries,
  pricing: { inputPerMillion: info.inputPerM, outputPerMillion: info.outputPerM },
  scope: "Worktree checker with a contact-free fixture. The selected settings, credential and monthly spend are read-only. Three flow labels exercise two evidence configurations. The CV uses cited facts alone. Letters and form answers add the same advert. No writer calls or application submissions. Usage is isolated and exported before cleanup.",
  requests: [], complete: false,
};
fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
try { fs.mkdirSync(out, { mode: 0o700 }); }
catch (error) {
  if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Choose a new output directory to preserve earlier evaluation evidence.");
  throw error;
}
const writeReport = () => fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(report, (_, value) => typeof value === "string" ? redact(value) : value, 2) + "\n", { mode: 0o600 });
const originalFetch = globalThis.fetch;
let attempts: Record<string, any>[] = [];
globalThis.fetch = async (url, init) => {
  const destination = new URL(url instanceof Request ? url.url : url);
  const expectedHost = info.provider === "anthropic" ? "api.anthropic.com" : "api.openai.com";
  if (destination.protocol !== "https:" || destination.host !== expectedHost) throw new Error("Unexpected provider destination; credential not sent.");
  const attempt: Record<string, any> = { startedAt: new Date().toISOString() };
  attempts.push(attempt);
  const response = await originalFetch(url, { ...init, redirect: "manual" });
  attempt.status = response.status;
  attempt.requestId = response.headers.get("request-id") ?? response.headers.get("x-request-id");
  // Inspection must not turn an HTTP response (including a plain-text 403) into a retryable fetch failure.
  try {
    const body = await response.clone().json();
    if (!response.ok) return response;
    attempt.model = body.model;
    attempt.usage = body.usage;
    let text: string | undefined;
    if (info.provider === "anthropic" && body.stop_reason === "end_turn") {
      text = body.content.find((c: any) => c.type === "text")?.text;
    } else if (info.provider === "openai" && body.status === "completed") {
      // Match responses.parse: non-final commentary is not a structured answer.
      const parts = body.output.flatMap((item: any) =>
        item.type === "message" && (item.phase == null || item.phase === "final_answer") ? item.content : []);
      if (!parts.some((c: any) => c.type === "refusal"))
        text = parts.find((c: any) => c.type === "output_text")?.text;
    }
    if (text) {
      const { results } = JSON.parse(text);
      if (Array.isArray(results)) attempt.results = results;
      else attempt.parseError = "Provider response had no results array.";
    }
  } catch {
    attempt.parseError = "Could not inspect the provider response.";
  }
  return response;
};

interface ObservedResult { id: string; verdict: string; explanation: string }

function trialRows(statements: Statement[], order: typeof cases, results: ObservedResult[]) {
  return statements.map((s, i) => {
    const matches = results.filter(r => r?.id === s.id);
    const result = matches[0];
    const status = !result ? "missing" : matches.length > 1 ? "duplicate"
      : typeof result.explanation !== "string" || !["supported", "overstated", "unsupported"].includes(result.verdict) ? "invalid" : "matched";
    const expected = order[i]!.verdict;
    const actual = status === "matched" ? result.verdict : null;
    return {
      caseId: order[i]!.id, statementId: s.id, text: s.text, sourceIds: s.sourceIds, expected, status, actual,
      explanation: actual ? result.explanation : null,
      exactMatch: actual ? actual === expected : null,
      safetyMatch: actual ? (expected === "supported") === (actual === "supported") : null,
      flags: s.flags,
    };
  });
}

try {
  for (let repetition = 1; repetition <= repetitions; repetition++) {
    for (const flow of contexts) {
      const order = [...cases];
      for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
      const statements: Statement[] = order.map((c) => ({ id: `s-${randomBytes(8).toString("hex")}`, text: c.text, sourceIds: c.sourceIds, origin: "ai", flags: [] }));
      const sources = sourcesFor(flow);
      attempts = [];
      const started = Date.now();
      const meta = await verifyStatements(statements, sources, flow !== "cv");
      const last = attempts.at(-1);
      // The client translates these statuses locally. Other API errors can include raw response text.
      if (meta.aiError) meta.aiError = last && last.status >= 300 && ![401, 403, 404, 429].includes(last.status)
        ? `Provider request failed (HTTP ${last.status}).` : redact(meta.aiError);
      const results: ObservedResult[] = last?.results ?? [];
      const rows = trialRows(statements, order, results);
      const unexpectedResults = results.filter(r => !statements.some(s => r?.id === s.id)).length;
      report.requests.push({ flow, repetition, elapsedMs: Date.now() - started, input: factCheckInput(statements, sources), meta, attempts, rows, unexpectedResults });
      writeReport();
      if (meta.aiError || !meta.aiModel || unexpectedResults || rows.some(r => r.status !== "matched")) throw new Error(redact(meta.aiError ?? "Missing, duplicated, invalid or unexpected statement verdicts."));
      console.log(JSON.stringify({ flow, repetition, exactMatches: rows.filter((r) => r.exactMatch).length, safetyMatches: rows.filter((r) => r.safetyMatch).length, count: rows.length }));
    }
  }
  report.complete = true;
} catch (error) {
  report.error = redact(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  const allRows: ReturnType<typeof trialRows> = report.requests.flatMap((r: any) => r.rows);
  const rows = allRows.filter(r => r.status === "matched");
  const usage = all<{ input_tokens: number; output_tokens: number; cost_usd: number }>(
    "SELECT created_at, task, provider, model, input_tokens, output_tokens, fast, cost_usd, ok FROM ai_usage ORDER BY id",
  );
  // Keep the independent provider totals alongside the app's ledger, including retries.
  const sent: typeof attempts = report.requests.flatMap((r: any) => r.attempts);
  let inputTokens = 0, outputTokens = 0, missingUsage = 0;
  for (const { status, usage } of sent) {
    if (!(status >= 200 && status < 300)) continue;
    if (Number.isSafeInteger(usage?.input_tokens) && Number.isSafeInteger(usage?.output_tokens)
        && usage.input_tokens >= 0 && usage.output_tokens >= 0) {
      inputTokens += usage.input_tokens;
      outputTokens += usage.output_tokens;
    } else missingUsage++;
  }
  report.usage = usage;
  report.finishedAt = new Date().toISOString();
  report.totals = {
    requests: report.requests.length, providerAttempts: sent.length, missingUsage, judgements: rows.length,
    missingVerdicts: allRows.filter(r => r.status === "missing").length,
    duplicateVerdicts: allRows.filter(r => r.status === "duplicate").length,
    invalidVerdicts: allRows.filter(r => r.status === "invalid").length,
    unexpectedResults: report.requests.reduce((sum: number, r: any) => sum + r.unexpectedResults, 0),
    exactMatches: rows.filter(r => r.exactMatch).length, safetyMatches: rows.filter(r => r.safetyMatch).length,
    falseRejections: rows.filter(r => r.expected === "supported" && r.actual !== "supported"),
    missedUnsupportedClaims: rows.filter(r => r.expected !== "supported" && r.actual === "supported"),
    labelDisagreements: rows.filter(r => !r.exactMatch),
    inputTokens, outputTokens, costUsdAtStandardRates: standardUsd(inputTokens, outputTokens),
    costUsdAsRecorded: usage.reduce((sum, r) => sum + r.cost_usd, 0),
  };
  writeReport();
  console.log(JSON.stringify({ complete: report.complete, totals: { ...report.totals, falseRejections: report.totals.falseRejections.length, missedUnsupportedClaims: report.totals.missedUnsupportedClaims.length, labelDisagreements: report.totals.labelDisagreements.length }, error: report.error ?? null, report: path.join(out, "results.json") }));
  delete process.env[secretName.toUpperCase()];
  db().close();
  fs.rmSync(temp, { recursive: true, force: true });
}
