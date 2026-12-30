import assert from "node:assert/strict";
import { ADVERT_CHECKS } from "../../extension/advert.js";
import { execFileSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { guest, url as finderUrl } from "../e2e/fixtures/nijobfinder";

process.env.JOBS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-"));
process.env.JOBS_AI_PROVIDER = "";
for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];

const { advertBoard, canonicalJobUrl, directListing } = await import("../../src/lib/job-url");
const { dedupeKeyOf } = await import("../../src/lib/jobs");
const { CaptureSchema, jobFromCapture, saveImportedJob } = await import("../../src/lib/capture");
const { importFromUrl } = await import("../../src/lib/import");
const { createApiToken, listApiTokens, revokeApiToken, tokenFromRequest } = await import("../../src/lib/api-tokens");
const { zip } = await import("../../src/lib/zip");
const { db, run } = await import("../../src/lib/db");
const { writingHold } = await import("../../src/lib/bulk-review");
const { findByUrl, insertJob, getJob, updateJobDetails, DESCRIPTION_LIMIT } = await import("../../src/lib/jobs");

const ADVERT = "We are hiring a Data Analyst in Belfast. You will build Power BI dashboards, write SQL and work with stakeholders across the business. Salary £35,000.";

test("canonicalJobUrl drops tracking and maps LinkedIn/Indeed search views to the advert", () => {
  assert.equal(canonicalJobUrl("https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=analyst&trk=public"), "https://www.linkedin.com/jobs/view/4012345678/");
  assert.equal(canonicalJobUrl("https://uk.linkedin.com/jobs/view/data-analyst-at-acme-4012345678?refId=abc&trackingId=x"), "https://www.linkedin.com/jobs/view/4012345678/");
  assert.equal(canonicalJobUrl("https://uk.indeed.com/jobs?q=analyst&l=Belfast&vjk=0a1b2c3d4e5f"), "https://uk.indeed.com/viewjob?jk=0a1b2c3d4e5f");
  assert.equal(canonicalJobUrl("https://acme.example/careers/42?utm_source=x&gh_jid=99#apply"), "https://acme.example/careers/42?gh_jid=99");
  assert.equal(canonicalJobUrl("not a url"), "not a url");
});

test("dedupe key keeps query parameters that identify the job", () => {
  const key = (url: string) => dedupeKeyOf({ source: "manual", externalId: null, url, title: "", company: null });
  assert.notEqual(key("https://uk.indeed.com/viewjob?jk=aaa"), key("https://uk.indeed.com/viewjob?jk=bbb"));
  assert.equal(key("https://Acme.example/Jobs/42/?utm_campaign=x"), key("https://acme.example/jobs/42"));
});

test("capture prefers structured data, and fields typed in the extension win", async () => {
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Senior Data Analyst",
    description: `<p>${ADVERT} ${ADVERT}</p>`,
    hiringOrganization: { name: "Acme Analytics" },
    jobLocation: { address: { addressLocality: "Belfast", addressRegion: "Northern Ireland" } },
  });
  const c = CaptureSchema.parse({ url: "https://acme.example/jobs/1?utm_source=li", jsonLd: [ld], text: "nav junk", fields: { title: "", company: "", location: "Belfast (hybrid)" } });
  const job = await jobFromCapture(c);
  assert.equal(job.title, "Senior Data Analyst");
  assert.equal(job.company, "Acme Analytics");
  assert.equal(job.location, "Belfast (hybrid)");
  assert.equal(job.url, "https://acme.example/jobs/1");
  assert.match(job.description, /Power BI dashboards/);
  assert.equal(job.source, "manual");
});

test("capture without AI or structured data keeps the text as-is and needs a title", async () => {
  const base = { url: "https://boards.example/job/7", text: ADVERT, selection: true };
  await assert.rejects(jobFromCapture(CaptureSchema.parse(base)), /job title/);
  const job = await jobFromCapture(CaptureSchema.parse({ ...base, fields: { title: "Data Analyst", company: "Acme", location: "" } }));
  assert.equal(job.title, "Data Analyst");
  assert.equal(job.company, "Acme");
  assert.equal(job.description, ADVERT);
  await assert.rejects(jobFromCapture(CaptureSchema.parse({ ...base, text: "too short", fields: { title: "X" } })), /Not enough advert text/);
  assert.equal(CaptureSchema.safeParse({ url: "javascript:alert(1)" }).success, false);
});

test("saving the same captured advert twice returns the existing job", async () => {
  const c = CaptureSchema.parse({ url: "https://boards.example/job/8?ref=feed", text: ADVERT, fields: { title: "BI Analyst", company: "Ulster Widgets" } });
  const first = saveImportedJob(await jobFromCapture(c));
  const again = saveImportedJob(await jobFromCapture({ ...c, url: "https://boards.example/job/8" }));
  assert.equal(first.duplicate, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.id, first.id);
});

test("extension tokens are stored hashed, checked from the bearer header and revocable", () => {
  const { id, token } = createApiToken("Test Chrome");
  assert.match(token, /^jobs_ext_[\w-]{43}$/);
  const req = (auth?: string) => new Request("http://x/api/extension/status", { headers: auth ? { authorization: auth } : {} });
  assert.equal(tokenFromRequest(req(`Bearer ${token}`))?.name, "Test Chrome");
  assert.equal(tokenFromRequest(req(`Bearer ${token}x`)), null);
  assert.equal(tokenFromRequest(req()), null);
  assert.ok(listApiTokens().some((t) => t.id === id && t.lastUsedAt));
  revokeApiToken(id);
  assert.equal(tokenFromRequest(req(`Bearer ${token}`)), null);
});

test("zip output is readable by unzip", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-zip-"));
  const file = path.join(dir, "t.zip");
  const big = Buffer.from("hello world\n".repeat(200));
  fs.writeFileSync(file, zip([{ name: "ext/manifest.json", data: Buffer.from('{"a":1}') }, { name: "ext/big.txt", data: big }]));
  const out = execFileSync("unzip", ["-t", file]).toString();
  assert.match(out, /No errors detected/);
  assert.equal(execFileSync("unzip", ["-p", file, "ext/big.txt"]).toString(), big.toString());
});

test("a selection ignores the page's structured data, which may describe another listing", async () => {
  const ld = JSON.stringify({ "@type": "JobPosting", title: "Other Job", description: ADVERT.repeat(3), hiringOrganization: { name: "Other Co" }, baseSalary: { currency: "GBP", value: 99999 } });
  const job = await jobFromCapture(CaptureSchema.parse({ url: "https://boards.example/job/9", jsonLd: [ld], text: ADVERT, selection: true, fields: { title: "Data Analyst" } }));
  assert.equal(job.title, "Data Analyst");
  assert.equal(job.company, null);
  assert.equal(job.salaryMin ?? null, null);
});

test("jobs fetched from a source are found by their advert URL", () => {
  const meta = { locationOk: true, filterReason: null, prescore: null, coverLetterRequested: null };
  const id = insertJob({ source: "greenhouse", externalId: "monzo:123", url: "https://boards.greenhouse.io/monzo/jobs/123", title: "Analyst", company: "Monzo", location: null, remote: "unknown", description: "x" }, meta);
  assert.equal(findByUrl("https://boards.greenhouse.io/monzo/jobs/123?gh_src=abc")?.id, id);
});

test("migration 3 rewrites old URL dedupe keys, keeping the old key on a clash", () => {
  const meta = { locationOk: true, filterReason: null, prescore: null, coverLetterRequested: null };
  const base = { source: "manual", externalId: null, title: "T", company: null, location: null, remote: "unknown" as const, description: "x" };
  const a = insertJob({ ...base, url: "https://uk.indeed.com/viewjob?jk=old1" }, meta);
  const b = insertJob({ ...base, url: "https://www.linkedin.com/jobs/view/555/" }, meta);
  const c = insertJob({ ...base, url: "https://placeholder.example/c" }, meta);
  // Simulate a database written before this change (c now canonicalises to the same advert as b).
  run("UPDATE jobs SET dedupe_key = 'url:https://uk.indeed.com/viewjob' WHERE id = ?", a);
  run("UPDATE jobs SET url = 'https://www.linkedin.com/jobs/search/?currentJobId=555', dedupe_key = 'url:https://www.linkedin.com/jobs/search' WHERE id = ?", c);
  run("UPDATE schema_version SET version = 2");
  db().close();
  (globalThis as { __jobsDb?: unknown }).__jobsDb = undefined;
  const key = (id: string) => db().prepare("SELECT dedupe_key FROM jobs WHERE id = ?").get(id) as { dedupe_key: string };
  assert.equal(key(a).dedupe_key, "url:https://uk.indeed.com/viewjob?jk=old1");
  assert.equal(key(b).dedupe_key, "url:https://www.linkedin.com/jobs/view/555");
  assert.equal(key(c).dedupe_key, "url:https://www.linkedin.com/jobs/search");
  assert.equal(findByUrl("https://uk.indeed.com/viewjob?jk=old1")?.id, a);
});

test("a visible instruction missing from the structured board advert marks the capture incomplete", async () => {
  const description = ADVERT + " " + ADVERT;
  const jsonLd = [JSON.stringify({ "@type": "JobPosting", title: "Data Analyst", description })];
  for (const url of ["https://www.nijobs.com/job/108765432", "https://www.nijobfinder.co.uk/job/2061049/data-analyst/"]) {
    const capture = (text: string) => jobFromCapture(CaptureSchema.parse({ url, jsonLd, text, advertChecks: ADVERT_CHECKS, incomplete: false }));
    assert.equal(!!(await capture(description.replaceAll(" ", "\n"))).descriptionTruncated, false);
    assert.ok((await capture(description + " Include a personal statement.")).descriptionTruncated);
    assert.ok((await capture("")).descriptionTruncated);
    assert.ok((await jobFromCapture(CaptureSchema.parse({ url, jsonLd, text: description, advertChecks: ADVERT_CHECKS, incomplete: true }))).descriptionTruncated);
  }
});

test("a board link excluded from automatic navigation still requires a full advert check", async t => {
  const text = ADVERT + " " + ADVERT;
  const jsonLd = [JSON.stringify({ "@type": "JobPosting", title: "Analyst", description: text })];
  let url = "", extra = "";
  t.mock.method(dns, "lookup", async () => [{ address: "192.0.2.1", family: 4 }]);
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    assert.equal(String(input), url);
    return new Response(`<script type="application/ld+json">${jsonLd[0]}</script>
      <section id="job-description"><div class="mds-prose">${text}</div></section>${extra}`);
  });
  for (url of [finderUrl(0) + "?returnUrl=%2Fjobs%2F", finderUrl(0) + "?utm_source=https%3A%2F%2Fexample.org",
    "https://nijobs.com/job/108765432?jobId=999999999"]) {
    assert.equal(directListing(canonicalJobUrl(url)), null);
    const capture = (fields: object) => jobFromCapture(CaptureSchema.parse({ url, jsonLd, text, ...fields }));
    const legacy = await capture({ incomplete: false });
    assert.ok(legacy.descriptionTruncated && legacy.descriptionUnverified, url);
    const checked = { incomplete: false, advertChecks: ADVERT_CHECKS };
    assert.ok(!(await capture(checked)).descriptionTruncated, url);
    assert.ok((await capture({ ...checked, text: text + " More instructions." })).descriptionTruncated, url);
    extra = "";
    assert.ok(!(await importFromUrl(url)).descriptionTruncated, url);
    extra = '<form><input aria-description="Do not use AI."></form>';
    assert.ok((await importFromUrl(url)).descriptionTruncated, url);
  }
  assert.equal(advertBoard("https://www.nijobs.com.example.org/job/108765432"), null);
  assert.equal(advertBoard("https://example.org/jobs?next=nijobfinder.co.uk"), null);
});

test("a legacy board capture is saveable but cannot authorise writing or a form", async () => {
  for (const url of ["https://www.nijobs.com/job/998877661", "https://www.nijobfinder.co.uk/job/9061049/"]) {
    const text = ADVERT + " " + ADVERT;
    const jsonLd = [JSON.stringify({ "@type": "JobPosting", title: "Analyst " + new URL(url).hostname, description: text })];
    const capture = (details: object) => jobFromCapture(CaptureSchema.parse({ url, jsonLd, text, ...details }));
    for (const advertChecks of [undefined, 1, 2, ADVERT_CHECKS + 1]) {
      assert.ok((await capture({ advertChecks, incomplete: false })).descriptionTruncated);
    }
    assert.ok((await capture({ advertChecks: ADVERT_CHECKS })).descriptionTruncated);
    assert.ok(!(await capture({ advertChecks: ADVERT_CHECKS, incomplete: false })).descriptionTruncated);
    assert.ok(!(await capture({ selection: true, fields: { title: "Selected advert" } })).descriptionTruncated);
    const saved = saveImportedJob(await capture({ incomplete: false }));
    const policy = getJob(saved.id)!.documentPolicy;
    assert.equal(policy.packets === "review" && policy.reason, "incomplete");
    assert.ok(writingHold(policy));
    // Resaving a duplicate never changes the original, including its hold.
    const repeated = saveImportedJob(await capture({ advertChecks: ADVERT_CHECKS, incomplete: false }));
    assert.deepEqual(repeated, { id: saved.id, duplicate: true });
    assert.deepEqual(getJob(saved.id)!.documentPolicy, policy);

    // Confirming a matching capture invalidates the old assessment and
    // its letter hint, even if the text is unchanged.
    const { id } = saved;
    const { advertRevision: revision, descriptionUnverified } = getJob(id)!;
    assert.equal(descriptionUnverified, true);
    const same = { description: text, descriptionTruncated: false };
    updateJobDetails(id, same);
    assert.equal(getJob(id)!.descriptionTruncated, true);
    run("UPDATE jobs SET match_basis = 'checked', cover_letter_requested = 1 WHERE id = ?", id);
    assert.equal(updateJobDetails(id, same, "wrong revision"), "stale");
    assert.equal(getJob(id)!.matchBasis, "checked");
    const savedRevision = updateJobDetails(id, same, revision);
    const verified = getJob(id)!;
    assert.equal(savedRevision, verified.advertRevision);
    assert.equal(updateJobDetails(id, { description: text }, savedRevision), savedRevision);
    assert.equal(verified.descriptionTruncated, false);
    assert.equal(verified.descriptionUnverified, false);
    assert.notEqual(verified.advertRevision, revision);
    assert.equal(verified.matchBasis, null);
    assert.equal(verified.documentPolicy.requested, false);
    assert.equal(updateJobDetails(id, { ...same, description: "Overwrite" }, revision), "stale");
    assert.equal(getJob(id)!.description, text);
    const corrected = text + " Do not use AI.";
    updateJobDetails(id, { description: corrected }, verified.advertRevision);
    for (const old of [revision, verified.advertRevision]) {
      assert.equal(updateJobDetails(id, { salaryText: "Edited salary", description: text }, old), "stale");
      const latest = getJob(id)!;
      assert.notEqual(latest.salaryText, "Edited salary");
      assert.equal(latest.description, corrected);
      assert.equal(latest.documentPolicy.packets === "review" && latest.documentPolicy.reason, "authorship");
    }
    for (const details of [{ incomplete: true }, { text: "" }, { text: text + " No AI." }, { text: text.padEnd(DESCRIPTION_LIMIT) }]) {
      const incomplete = await capture(details);
      assert.ok(incomplete.descriptionTruncated);
      assert.ok(!incomplete.descriptionUnverified);
    }
  }
});

test("URL import separates the guest form's standard terms from additional instructions", async t => {
  const url = finderUrl(0);
  let extra = "";
  t.mock.method(dns, "lookup", async () => [{ address: "192.0.2.1", family: 4 }]);
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    assert.equal(String(input), url);
    return new Response(guest(0).replace("</section>", "</section>" + extra));
  });
  assert.ok(!(await importFromUrl(url)).descriptionTruncated);
  for (extra of ["<span>CVs will not be accepted.</span>", "<strong>How to apply?</strong><p>Call the manager.</p>",
    "<p>Include the</p><dl><dt>Job reference</dt><dd>123456</dd></dl>",
    "<p>Job reference 123456</p><p>must be quoted on your application.</p>",
    "<p>Mark your CV with job reference 123456</p>",
    "<p>Job reference</p><p>123456</p><p>on all correspondence.</p>",
    "<p>Mention the</p><p>job reference 123456</p>",
    "<dl><dt>Email subject</dt><dd>Job reference 123456</dd></dl>", "<p>Always cite</p><p>Job reference 123456</p>",
    "<dl><dt>Cover letter?</dt><dd>Required</dd></dl>", "<dl><dt>CV?</dt><dd>Not accepted.</dd></dl>",
    "<dl><dt>Can I use AI?</dt><dd>No.</dd></dl>",
    "<p>Salary</p><p>Not disclosed</p><p>Please state your salary expectations.</p>",
    "<p>If you have any questions, please contact us before applying.</p>",
    "<p>Auto-generated applications will be binned.</p>", "<p>Written applications to The Manager.</p>", "<p>Text 'JOB' to 12345.</p>",
    "<p>Please attach a portfolio.</p>", "<details><summary>Applicants</summary>Do not use AI.</details>",
    "<p>Use the attached template.</p>", "<p>Disclose any use of Copilot.</p>",
    "<label>I confirm that I wrote this application myself.</label>",
    "<div>Do not use</div><p>AI.</p>", "<p>Disclose the use of<br>any writing assistant.</p>",
    "<p>We cannot accept</p><p>covering letters.</p>", "<p>Attach a<br>portfolio.</p>",
    "<p>Only applications signed by hand will be considered.</p>", "<p>Use a maximum of 900 characters.</p>",
    "<span style='display:block'>Do not use</span><span style='display:block'>AI</span>",
    "<p>Do not use<br><em>AI</em></p>", "<p>Please do not use A.<br>I.</p>",
    "<aside><p>How to</p><p>apply</p><p>Arrange a meeting with HR.</p></aside>",
    "<label for='notice'>Do not use AI.</label>",
    "<p>We do not use AI to shortlist applicants.</p><p>You must not use it either.</p>",
    "<p>Applicants must confirm their answers were written by them alone.</p>",
    "<p>We cannot accept answers prepared by a consultant on your behalf.</p>",
    "<p>No one else may compose your application for you.</p>",
    "<p>Other people must not write your application for you.</p>",
    "<p>Any use of AI needs to be flagged.</p>", "<p>No automated drafting.</p>",
    "<p>You must be the sole author of every answer.</p>",
    "<p>Explain why you want the role.</p>", "<p>Call us before applying.</p>"]) {
    assert.ok((await importFromUrl(url)).descriptionTruncated, extra);
  }
  for (extra of ["<p>We use AI to forecast demand.</p>", "<p>We don't use AI to shortlist applicants.</p>",
    "<dl><dt>Job reference</dt><dd>123456</dd><dt>Salary</dt><dd>Not disclosed</dd></dl>",
    "<p>Job reference: 123456</p>", "<footer>If you have any questions, please contact us.</footer>",
    "<p>You will send text messages to 500 customers a week.</p>", "<p>Respond to written applications to the council.</p>",
    "<h2>How to apply your skills</h2>", "<label for='coverLetter'>Covering letter (required)</label>"]) {
    assert.ok(!(await importFromUrl(url)).descriptionTruncated, extra);
  }
});

test("an employer's structured data cannot hide visible restrictions on writing", async () => {
  const description = ADVERT + " " + ADVERT;
  const jsonLd = [JSON.stringify({ "@type": "JobPosting", title: "Data Analyst", description })];
  const capture = (text: string) => jobFromCapture(CaptureSchema.parse({ url: "https://example.invalid/jobs/1", jsonLd, text }));
  assert.ok((await capture(description + " Do not use AI to write your application.")).descriptionTruncated);
  assert.ok(!(await capture(description + " Employee benefits include free parking.")).descriptionTruncated);
});

test("a selected advert keeps the late instruction outside the metadata extractor's input", async () => {
  const text = ADVERT.padEnd(51_000, " ") + "No covering letters.";
  const before = process.env.JOBS_AI_PROVIDER;
  try {
    process.env.JOBS_AI_PROVIDER = "mock";
    const job = await jobFromCapture(CaptureSchema.parse({
      url: "https://boards.example/job/17", fields: { title: "Analyst" }, text, selection: true,
    }));
    assert.equal(job.description, text);
    assert.equal(!!job.descriptionTruncated, false);
  } finally {
    process.env.JOBS_AI_PROVIDER = before;
  }
});
