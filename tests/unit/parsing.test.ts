import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.JOBS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-"));

const { htmlToText } = await import("../../src/lib/text");
const { parseJobPosting } = await import("../../src/lib/import");
const { seal, open, hashPassphrase, verifyPassphrase } = await import("../../src/lib/crypto");
const { findLowOverlap } = await import("../../src/lib/cv/parse");
const { CvSchema } = await import("../../src/lib/types");

test("htmlToText keeps structure and decodes entities (incl. escaped HTML)", () => {
  assert.equal(htmlToText("<p>Hello &amp; welcome</p><ul><li>One</li><li>Two</li></ul>"), "Hello & welcome\n\n• One\n• Two");
  assert.equal(htmlToText("&lt;p&gt;Salary &amp;pound;30k&lt;/p&gt;"), "Salary £30k");
});

test("parses schema.org JobPosting JSON-LD", () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Software Engineer",
    description: "<p>Build things in Belfast.</p>",
    hiringOrganization: { "@type": "Organization", name: "Kainos" },
    jobLocation: { "@type": "Place", address: { addressLocality: "Belfast", addressRegion: "Northern Ireland", addressCountry: "GB" } },
    baseSalary: { currency: "GBP", value: { minValue: 40000, maxValue: 50000, unitText: "YEAR" } },
    employmentType: "FULL_TIME",
    validThrough: "2026-12-01",
  })}</script></head></html>`;
  const j = parseJobPosting(html, "https://example.com/job")!;
  assert.equal(j.title, "Software Engineer");
  assert.equal(j.company, "Kainos");
  assert.match(j.location!, /Belfast/);
  assert.equal(j.salaryMin, 40000);
  assert.equal(j.description, "Build things in Belfast.");
  assert.equal(j.contractType, "full time");
});

test("encryption round-trips and binds context", () => {
  const s = seal("secret CV text", "cv.raw_text");
  assert.notEqual(s, "secret CV text");
  assert.equal(open(s, "cv.raw_text"), "secret CV text");
  assert.throws(() => open(s, "profile"));
  const keyFile = path.join(process.env.JOBS_DATA_DIR!, "master.key");
  assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
});

test("passphrase hashing", () => {
  const h = hashPassphrase("correct horse battery");
  assert.ok(verifyPassphrase("correct horse battery", h));
  assert.ok(!verifyPassphrase("wrong", h));
});

test("CV parse review flags reworded items", () => {
  const cv = CvSchema.parse({
    summary: "",
    experience: [{ id: "e", employer: "X", title: "Y", location: "", start: "", end: "", bullets: [
      { id: "1", text: "Managed the payroll for 200 staff" },
      { id: "2", text: "Spearheaded a transformative enterprise-wide initiative" },
    ] }],
  });
  const low = findLowOverlap(cv, "Experience\n• Managed the payroll for 200 staff\n• Answered phones");
  assert.equal(low.length, 1);
  assert.match(low[0]!.text, /Spearheaded/);
});
