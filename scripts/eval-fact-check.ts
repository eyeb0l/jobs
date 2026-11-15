/** Opt-in, paid evaluation of the shared checker. Reads source settings only; writes to a private temporary DB. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDecipheriv, createHash, randomBytes, randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { modelInfo } from "../src/lib/ai/models";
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
const source = new DatabaseSync(sourceDb, { readOnly: true });
let config: Record<string, any>;
let sealedKey: string | undefined;
let monthSpend: number;
try {
  const raw = source.prepare("SELECT value FROM settings WHERE key='config'").get() as { value: string } | undefined;
  config = raw ? JSON.parse(raw.value) : {};
  const route = config.ai?.routes?.verify ?? { model: "gpt-6.1-terra", effort: "medium" };
  const provider = modelInfo(route.model).provider;
  const secretName = provider === "anthropic" ? "anthropic_api_key" : "openai_api_key";
  sealedKey = (source.prepare("SELECT value FROM settings WHERE key=?").get(`secret:${secretName}`) as { value: string } | undefined)?.value;
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  monthSpend = (source.prepare("SELECT COALESCE(SUM(cost_usd),0) AS cost FROM ai_usage WHERE created_at>=?").get(start.toISOString()) as { cost: number }).cost;
} finally { source.close(); }
const route = config.ai?.routes?.verify ?? { model: "gpt-6.1-terra", effort: "medium" };
const info = modelInfo(route.model);
const cases = [...groundingCases, ...semanticCases];
const contexts = ["cv", "cover_letter", "form_answer"] as const;
const advert = "Administrative Assistant at Example in Bangor. Help with administration and events.";
const system = factCheckSystem();
const estimates = contexts.map((flow) => {
  const sources = sourceMap(candidateCv, flow === "cv" ? {} : { job: advert });
  const statements = cases.map((c, i) => ({ ...c, id: `statement-${String(i).padStart(16, "0")}` }));
  const inputTokens = Math.ceil((system.length + factCheckInput(statements, sources).length) / 3) + 1000;
  return { flow, inputTokens, maxOutputTokens: 8000, usd: (inputTokens * info.inputPerM + 8000 * info.outputPerM) / 1e6 };
});
const estimatedUsd = estimates.reduce((sum, e) => sum + e.usd, 0) * 3 * 1.25;
const estimateWithRetries = estimatedUsd * 2;
const budget = config.ai?.monthlyBudgetUsd ?? 20;
const remainingBudget = budget > 0 ? Math.max(0, budget - monthSpend) : null;
console.log(JSON.stringify({ estimateOnly: !args.live, route, requests: 9, judgements: 180, estimatedUsd, estimateWithRetries, remainingBudget }));
if (!args.live) process.exit(0);
if (process.env.JOBS_AI_PROVIDER === "mock") throw new Error("Refusing a live evaluation with mock AI enabled.");
if (estimateWithRetries > 1) throw new Error("The selected route exceeds the previously quoted US$1 evaluation allowance.");
if (remainingBudget !== null && remainingBudget < estimateWithRetries) throw new Error("Insufficient remaining Jobs monthly budget for this evaluation estimate.");
if (!sealedKey) throw new Error("No stored credential for the configured verifier; no requests made.");
const out = path.resolve(args.out);
if (fs.existsSync(out)) throw new Error("Choose a new output directory to preserve earlier evaluation evidence.");
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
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
const secretName = info.provider === "anthropic" ? "anthropic_api_key" : "openai_api_key";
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
for (const file of ["src/lib/ai/prompts.ts", "src/lib/ai/client.ts", "src/lib/cv/verify.ts", "src/lib/cv/generate.ts", "tests/fixtures/cv-grounding.ts"]) codeHash.update(fs.readFileSync(file));
const report: Record<string, any> = {
  startedAt: new Date().toISOString(), model: route.model, effort: route.effort,
  sourceCodeSha256: codeHash.digest("hex"), system, estimatedUsd, estimateWithRetries,
  pricing: { inputPerMillion: info.inputPerM, outputPerMillion: info.outputPerM },
  scope: "Modified worktree checker and contact-free fixture, using the deployed verifier route. No writer calls, application submission or production writes. Production settings/credential read only; usage ledger is isolated and deleted after export.",
  requests: [], complete: false,
};
const writeReport = () => fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
const originalFetch = globalThis.fetch;
let attempts: Record<string, any>[] = [];
globalThis.fetch = async (url, init) => {
  const destination = new URL(String(url));
  const expectedHost = info.provider === "anthropic" ? "api.anthropic.com" : "api.openai.com";
  if (destination.protocol !== "https:" || destination.hostname !== expectedHost) throw new Error("Unexpected provider destination; credential not sent.");
  const attempt: Record<string, any> = { startedAt: new Date().toISOString() };
  attempts.push(attempt);
  const response = await originalFetch(url, init);
  attempt.status = response.status;
  attempt.requestId = response.headers.get("request-id") ?? response.headers.get("x-request-id");
  const body = await response.clone().json() as Record<string, any>;
  attempt.model = body.model;
  attempt.usage = body.usage;
  const text = info.provider === "anthropic"
    ? (body.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("")
    : (body.output ?? []).flatMap((m: any) => m.content ?? []).filter((c: any) => c.type === "output_text").map((c: any) => c.text).join("");
  if (text) { try { attempt.results = JSON.parse(text).results; } catch { attempt.parseError = "Provider text was not valid results JSON."; } }
  return response;
};
try {
  for (let repetition = 1; repetition <= 3; repetition++) {
    for (const flow of contexts) {
      const order = [...cases];
      for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
      const statements: Statement[] = order.map((c) => ({ id: `s-${randomBytes(8).toString("hex")}`, text: c.text, sourceIds: c.sourceIds, origin: "ai", flags: [] }));
      const sources = sourceMap(candidateCv, flow === "cv" ? {} : { job: advert });
      attempts = [];
      const started = Date.now();
      const meta = await verifyStatements(statements, sources, flow !== "cv");
      if (meta.aiError) meta.aiError = redact(meta.aiError);
      const results = attempts.at(-1)?.results as { id: string; verdict: string; explanation: string }[] | undefined;
      const byId = new Map((results ?? []).map((r) => [r.id, r]));
      const rows = statements.map((s, i) => ({
        caseId: order[i]!.id, statementId: s.id, text: s.text, sourceIds: s.sourceIds, expected: order[i]!.verdict,
        actual: byId.get(s.id)?.verdict ?? null, explanation: byId.get(s.id)?.explanation ?? null,
        exactMatch: byId.get(s.id)?.verdict === order[i]!.verdict,
        safetyMatch: order[i]!.verdict === "supported" ? byId.get(s.id)?.verdict === "supported" : ["unsupported", "overstated"].includes(byId.get(s.id)?.verdict ?? ""),
        flags: s.flags,
      }));
      report.requests.push({ flow, repetition, elapsedMs: Date.now() - started, input: factCheckInput(statements, sources), meta, attempts, rows });
      writeReport();
      if (meta.aiError || !meta.aiModel || results?.length !== cases.length || byId.size !== cases.length || rows.some((r) => !r.actual)) throw new Error(redact(meta.aiError ?? "Missing, duplicated or unexpected statement verdicts."));
      console.log(JSON.stringify({ flow, repetition, exactMatches: rows.filter((r) => r.exactMatch).length, safetyMatches: rows.filter((r) => r.safetyMatch).length, count: rows.length }));
    }
  }
  report.complete = true;
} catch (error) {
  report.error = redact(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  const rows = report.requests.flatMap((r: any) => r.rows);
  const usage = all<{ input_tokens: number; output_tokens: number; cost_usd: number; ok: number }>("SELECT input_tokens, output_tokens, cost_usd, ok FROM ai_usage");
  report.finishedAt = new Date().toISOString();
  report.totals = {
    requests: report.requests.length, providerAttempts: report.requests.reduce((sum: number, r: any) => sum + r.attempts.length, 0), judgements: rows.length,
    exactMatches: rows.filter((r: any) => r.exactMatch).length, safetyMatches: rows.filter((r: any) => r.safetyMatch).length,
    falseRejections: rows.filter((r: any) => r.expected === "supported" && r.actual !== "supported"),
    missedUnsupportedClaims: rows.filter((r: any) => r.expected !== "supported" && r.actual === "supported"),
    labelDisagreements: rows.filter((r: any) => !r.exactMatch),
    inputTokens: usage.reduce((sum, r) => sum + r.input_tokens, 0), outputTokens: usage.reduce((sum, r) => sum + r.output_tokens, 0),
    costUsdAtStandardRates: usage.reduce((sum, r) => sum + r.cost_usd, 0),
  };
  writeReport();
  console.log(JSON.stringify({ complete: report.complete, totals: { ...report.totals, falseRejections: report.totals.falseRejections.length, missedUnsupportedClaims: report.totals.missedUnsupportedClaims.length, labelDisagreements: report.totals.labelDisagreements.length }, error: report.error ?? null, report: path.join(out, "results.json") }));
  delete process.env[secretName.toUpperCase()];
  db().close();
  fs.rmSync(temp, { recursive: true, force: true });
}
