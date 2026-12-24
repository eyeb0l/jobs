import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { candidateCv, groundingCases, semanticCases, syntheticMixedEmploymentCv } from "../fixtures/cv-grounding";
import type { Statement } from "../../src/lib/cv/doc-types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-fact-check-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[key];

// Imports follow isolation setup: no production database or encryption key is opened.
const { db, get } = await import("../../src/lib/db");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { saveConfig, setSecret } = await import("../../src/lib/settings");
const { ProfileSchema } = await import("../../src/lib/types");
const { insertJob, getJob } = await import("../../src/lib/jobs");
const { getDocument, listDocuments } = await import("../../src/lib/documents");
const { tailorCv, writeCoverLetter, verifyStatements } = await import("../../src/lib/cv/generate");
const { FormFieldSchema, answerForm } = await import("../../src/lib/autofill");
const { statementsOf, unresolvedFlags } = await import("../../src/lib/cv/doc-types");
const { sourceMap } = await import("../../src/lib/cv/verify");

after(() => {
  db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

saveCv(candidateCv);
saveProfile(ProfileSchema.parse({ fullName: "Test Candidate" }));
const jobId = insertJob({
  source: "manual", externalId: null, url: "https://example.invalid/administration",
  title: "Administrative Assistant", company: "Example", location: "Bangor", remote: "onsite",
  description: "Administrative Assistant at Example in Bangor. Help with administration and events.",
}, { locationOk: true, filterReason: null, prescore: 0, coverLetterRequested: null })!;
const job = getJob(jobId)!;

test("automatic errors survive an all-supported mock verdict", async () => {
  const statements: Statement[] = groundingCases.map((s) => ({ ...s, origin: "ai", flags: [] }));
  const meta = await verifyStatements(statements, sourceMap(candidateCv), false);
  assert.equal(meta.aiModel, "mock");
  assert.equal(meta.aiError, null);
  for (const [i, scenario] of groundingCases.entries()) {
    if (scenario.flag) assert.ok(statements[i]!.flags.some((f) => f.kind === scenario.flag), scenario.id);
    else assert.deepEqual(statements[i]!.flags, []);
  }
});

test("a supported paid-role aspiration does not acquire a blocking automatic error", async () => {
  const statements: Statement[] = [{
    id: "aspiration", text: "I would welcome a paid role where I can build on my voluntary administrative experience.",
    sourceIds: ["ymca-admin"], origin: "ai", flags: [],
  }];
  const meta = await verifyStatements(statements, sourceMap(candidateCv, { job: job.description }), true);
  assert.equal(meta.aiModel, "mock");
  assert.equal(meta.aiError, null);
  assert.deepEqual(statements[0]!.flags, []);
});

test("supported completion clauses and mixed paid/voluntary evidence retain no blocking errors", async () => {
  const statements: Statement[] = [
    { id: "enrolment", text: "I completed my LLB after enrolling in 2023.", sourceIds: ["leicester-llb"], origin: "ai", flags: [] },
    { id: "mixed", text: "I held a paid role at Acme alongside voluntary work at YMCA.", sourceIds: ["synthetic-salary", "ymca-volunteer"], origin: "ai", flags: [] },
  ];
  const meta = await verifyStatements(statements, sourceMap(syntheticMixedEmploymentCv), true);
  assert.equal(meta.aiModel, "mock");
  assert.equal(meta.aiError, null);
  for (const statement of statements) assert.deepEqual(statement.flags, [], statement.text);
});

test("a fact-check with no key is reported, but one that's turned off or has nothing to check isn't", async () => {
  const check = (statements: Statement[]) => verifyStatements(statements, sourceMap(candidateCv), false);
  const statement = (): Statement => ({ id: "s", text: "Managed 40 staff.", sourceIds: ["headline"], origin: "ai", flags: [] });
  delete process.env.JOBS_AI_PROVIDER;
  try {
    for (const [model, key] of [["gpt-6.1-terra", /Add an OpenAI API key/], ["claude-haiku-5-5", /Add an Anthropic API key/]] as const) {
      saveConfig(c => { c.ai.routes.verify = { model, effort: "low", fast: false }; });
      const checked = statement();
      const meta = await check([checked]);
      assert.equal(meta.deterministic, true);
      assert.equal(meta.aiModel, null);
      assert.match(meta.aiError!, key);
      assert.ok(checked.flags.some(f => f.severity === "error"), "automatic checks still run");
    }
    assert.equal((await check([{ ...statement(), origin: "user" }])).aiError, null);
    saveConfig(c => { c.ai.autoVerify = false; });
    assert.equal((await check([statement()])).aiError, null);
  } finally {
    saveConfig(c => { c.ai.autoVerify = true; });
    process.env.JOBS_AI_PROVIDER = "mock";
  }
});

// Exercise the real provider adapter, but intercept EVERY fetch before it can
// contact a provider. Fixed verdicts verify transport and propagation only.
for (const flow of ["cv", "cover_letter", "form_answer"] as const) {
  test(`${flow}: realistic statements use the shared prompt and preserve verdicts`, async (t) => {
    delete process.env.JOBS_AI_PROVIDER;
    setSecret("openai_api_key", "sk-test-not-a-real-key");
    saveConfig((config) => {
      for (const task of ["cv_tailor", "cover_letter", "form_answer", "verify"] as const)
        config.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none", fast: false };
    });
    try {
      for (const scenario of [...groundingCases, ...semanticCases]) {
        await t.test(scenario.id, async () => {
          let writes = 0;
          let checks = 0;
          const originalFetch = globalThis.fetch;
          globalThis.fetch = async (url, init) => {
            assert.equal(String(url), "https://api.openai.com/v1/responses");
            const req = JSON.parse(String(init?.body));
            const schema = req.text.format.name;
            const statement = { text: scenario.text, sourceIds: scenario.sourceIds };
            let data: unknown;
            if (schema === "fact_check") {
              checks++;
              const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
              assert.ok(req.instructions.includes(`Today is ${today}.`));
              assert.match(req.instructions, /start date is not a graduation date/);
              assert.match(req.instructions, /not a claim of paid employment/);
              assert.ok(req.input.includes(scenario.text));
              if (flow === "cover_letter") {
                assert.ok(req.input.includes(`<job_advert>\n${job.title}\n${job.company}\n${job.description}\n</job_advert>`));
              }
              for (const id of scenario.sourceIds) assert.ok(req.input.includes(`[${id}] ${sourceMap(candidateCv).get(id)}`));
              const ids = [...String(req.input).matchAll(/<statement id="([^"]+)">/g)].map((m) => m[1]);
              assert.equal(ids.length, 1);
              data = { results: ids.map((id) => ({ id, verdict: scenario.verdict, explanation: `Canned ${scenario.id} verdict; not a live evaluation.` })) };
            } else {
              writes++;
              assert.ok(req.input.includes("Law with Criminology LLB | University of Leicester | First Class Honours | 2023 – 2026"));
              assert.match(req.input, /Volunteer — YMCA North Down/);
              assert.match(req.input, /helped with events/);
              assert.equal(schema, flow === "cv" ? "tailored_cv" : flow === "form_answer" ? "form_answers" : "cover_letter");
              data = flow === "cv"
                ? { headline: { text: "", sourceIds: [] }, summary: statement, experience: [{ experienceId: "ymca-volunteer", bullets: [] }], projects: [], skillIds: [], extraSkills: [], notes: [], gaps: [] }
                : flow === "cover_letter"
                  ? { recipientName: null, paragraphs: [statement], notes: [] }
                  : { answers: [{ key: "q", status: "answered", answer: scenario.text, choice: null, sourceIds: scenario.sourceIds, reason: "" }] };
            }
            return Response.json({
              id: "resp_test", object: "response", status: "completed", model: "gpt-6.1-terra",
              output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }] }],
              usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
            });
          };
          try {
            let flags: { severity: string; message: string }[];
            if (flow === "form_answer") {
              const before = listDocuments(jobId).length;
              const result = await answerForm({ fields: [FormFieldSchema.parse({ key: "q", kind: "textarea", label: "Describe your qualifications and experience" })] }, job);
              assert.equal(result.aiError, null);
              assert.equal(result.fields[0]!.value, scenario.text);
              assert.equal(result.fields[0]!.source, "ai");
              assert.ok(result.fields[0]!.basis.length > 0);
              assert.equal(listDocuments(jobId).length, before, "form answers must not create stored documents");
              flags = result.fields[0]!.flags;
            } else {
              const id = await (flow === "cv" ? tailorCv(jobId) : writeCoverLetter(jobId));
              const doc = getDocument(id)!.content;
              assert.equal(doc.verification.aiError, null);
              assert.equal(doc.verification.aiModel, "gpt-6.1-terra");
              const statements = statementsOf(doc);
              assert.equal(statements.length, 1);
              flags = statements[0]!.flags;
              if (doc.kind === "cv") {
                const { id: _educationId, ...education } = candidateCv.education[0]!;
                assert.deepEqual(doc.education, [education], "education metadata must come from the fact base");
                assert.equal(doc.experience[0]!.title, "Volunteer");
                assert.equal(doc.experience[0]!.employer, "YMCA North Down");
              }
              if (scenario.verdict === "unsupported") {
                assert.equal(unresolvedFlags(doc), 1);
              }
            }
            if (scenario.verdict === "supported") assert.deepEqual(flags, []);
            else assert.ok(flags.some((f) => f.message.startsWith("Fact-check:") && f.severity === (scenario.verdict === "unsupported" ? "error" : "warning")), JSON.stringify(flags));
            assert.equal(writes, 1);
            assert.equal(checks, 1);
            assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM applications")!.n, 0, "no applications are created or submitted");
          } finally {
            globalThis.fetch = originalFetch;
          }
        });
      }
    } finally {
      setSecret("openai_api_key", null);
      process.env.JOBS_AI_PROVIDER = "mock";
    }
  });
}
