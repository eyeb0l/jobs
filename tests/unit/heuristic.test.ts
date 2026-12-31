import assert from "node:assert/strict";
import { test } from "node:test";
import { advertDocuments } from "../../src/lib/matching/documents";
import { prescore, titleExcluded } from "../../src/lib/matching/heuristic";
import { CvSchema, emptyProfile, type NormalisedJob } from "../../src/lib/types";

const cv = CvSchema.parse({ skills: ["SQL", "Power BI", "Excel", "Python"].map((name, i) => ({ id: `s${i}`, name, category: "" })) });
const profile = { ...emptyProfile(), targetTitles: ["Data Analyst"] };
const job = (title: string, description: string): NormalisedJob => ({
  source: "test", externalId: "1", url: null, title, company: "Acme", location: "Belfast", remote: "onsite", description, postedAt: new Date().toISOString(),
});

test("long requirement lists never reduce the score (wishlist, not checklist)", () => {
  const short = prescore(job("Data Analyst", "Use SQL and Power BI."), profile, cv);
  const long = prescore(
    job("Data Analyst", "Use SQL and Power BI. Essential: 10 years Snowflake, dbt, Airflow, Kubernetes, Scala, a PhD, Mandarin, SAS, Looker, Spark."),
    profile,
    cv,
  );
  assert.ok(long.score >= short.score, `${long.score} < ${short.score}`);
});

test("title and skills drive relevance", () => {
  const good = prescore(job("Senior Data Analyst", "SQL, Python and Power BI reporting."), profile, cv);
  const bad = prescore(job("Chef de Partie", "Busy kitchen in Belfast."), profile, cv);
  assert.ok(good.score > 60, String(good.score));
  assert.ok(bad.score < 20, String(bad.score));
});

test("exclude keywords are the user's choice", () => {
  const r = prescore(job("Data Analyst", "Commission only role."), { ...profile, excludeKeywords: ["commission only"] }, cv);
  assert.ok(r.excluded);
});

test("excluded titles match whole words in the title only", () => {
  const titles = { ...profile, excludeTitles: ["Sales  Executive", "manager", "C++", "Head, Finance", "Tier"] };
  const excluded = (title: string) => titleExcluded(title, titles);
  assert.ok(excluded("Senior sales\u00a0executive (Belfast)"));
  assert.ok(excluded("Data Manager/Analyst"));
  assert.ok(excluded("C++ Developer"));
  assert.ok(excluded("Head, Finance and Payroll"));
  assert.ok(excluded("Support analyst (tier 2)"));
  assert.ok(!excluded("Finance Assistant"));
  assert.ok(!excluded("Tierärztin"));
  assert.equal(prescore(job("Data Manager", "SQL"), titles, cv).excluded, null, "the fit estimate is unaffected");
  assert.ok(!excluded("Data Management Analyst"));
  assert.ok(!excluded("Executive Sales Analyst"));
});

test("cover letter detection", () => {
  assert.ok(advertDocuments("Please send your CV and a covering letter to…").requested);
  assert.ok(advertDocuments("Applicants must submit a supporting statement.").requested);
  assert.ok(!advertDocuments("Apply with your CV.").requested);
});
