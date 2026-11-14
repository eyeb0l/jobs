import assert from "node:assert/strict";
import { test } from "node:test";
import { checkStatement, distinctiveTerms, groundedExtraSkills, numbersIn, sourceMap } from "../../src/lib/cv/verify";
import { CvSchema } from "../../src/lib/types";

const cv = CvSchema.parse({
  headline: "Data Analyst",
  summary: "Analyst with experience in reporting and SQL.",
  experience: [
    {
      id: "e1",
      employer: "Ulster Bank",
      title: "Data Analyst",
      location: "Belfast",
      start: "2021",
      end: "Present",
      bullets: [
        { id: "b1", text: "Built weekly Power BI dashboards used by 40 branch managers." },
        { id: "b2", text: "Helped with migration of reporting from Excel to SQL Server." },
      ],
    },
  ],
  skills: [{ id: "s1", name: "SQL", category: "" }, { id: "s2", name: "Power BI", category: "" }],
});
const sources = sourceMap(cv, { job: "We need someone with Tableau and Python who has led a team of 5." });

test("supported rewording passes", () => {
  const flags = checkStatement({ text: "Built weekly Power BI dashboards for 40 branch managers.", sourceIds: ["b1"] }, sources, { allowJobTerms: false });
  assert.deepEqual(flags, []);
});

test("invented number is an error", () => {
  const flags = checkStatement({ text: "Built Power BI dashboards used by 120 managers.", sourceIds: ["b1"] }, sources, { allowJobTerms: false });
  assert.ok(flags.some((f) => f.kind === "number" && f.severity === "error"));
});

test("word numbers are compared too", () => {
  const flags = checkStatement({ text: "Built dashboards used by forty managers and fifteen directors.", sourceIds: ["b1"] }, sources, { allowJobTerms: false });
  assert.ok(flags.some((f) => f.kind === "number"));
});

test("terms from the job advert but not the CV are flagged", () => {
  const flags = checkStatement({ text: "Built dashboards in Tableau and Python.", sourceIds: ["b1"] }, sources, { allowJobTerms: false });
  const f = flags.find((x) => x.kind === "new_term");
  assert.ok(f, "expected new_term flag");
  assert.match(f!.message, /Tableau/);
  assert.match(f!.message, /job advert/);
});

test("scope inflation is flagged", () => {
  const flags = checkStatement({ text: "Led the migration of reporting from Excel to SQL Server.", sourceIds: ["b2"] }, sources, { allowJobTerms: false });
  assert.ok(flags.some((f) => f.kind === "inflation"));
});

test("missing or unknown citations are errors", () => {
  assert.ok(checkStatement({ text: "Did things.", sourceIds: [] }, sources, { allowJobTerms: false }).some((f) => f.kind === "no_source"));
  assert.ok(checkStatement({ text: "Did things.", sourceIds: ["zzz"] }, sources, { allowJobTerms: false }).some((f) => f.kind === "unknown_source"));
});

test("cover letter may mention employer facts from the advert", () => {
  const flags = checkStatement({ text: "The role calls for Tableau and Python.", sourceIds: ["job"] }, sources, { allowJobTerms: true });
  assert.deepEqual(flags.filter((f) => f.kind === "new_term"), []);
});

test("helpers", () => {
  assert.deepEqual(numbersIn("Saved £1,200 (15%) over five months"), ["1200", "15", "5"]);
  assert.ok(distinctiveTerms("Worked with Node.js and C# at Kainos.").includes("Node.js"));
  assert.ok(distinctiveTerms("Worked with Node.js and C# at Kainos.").includes("Kainos"));
});

test("extra skills: a saved profile fact can back a skill for another job", () => {
  const text = new Map([["you-abc", "Tableau (desirable): Used Tableau for client dashboards on a placement."]]);
  assert.deepEqual(groundedExtraSkills([{ name: "Tableau", sourceId: "you-abc" }], text, ["SQL"]), ["Tableau"]);
});

test("extra skills: dropped unless the cited text names them, and never duplicated", () => {
  const text = new Map([
    ["f1", "Ran weekly SQL training for new starters."],
    ["you-1", "Used dbt on a side project."],
  ]);
  const out = groundedExtraSkills(
    [
      { name: "Python", sourceId: "f1" }, // not in the cited fact
      { name: "Looker", sourceId: "missing" }, // cites nothing real
      { name: "sql", sourceId: "f1" }, // already chosen
      { name: "dbt", sourceId: "you-1" },
      { name: "DBT", sourceId: "you-1" }, // repeat
      { name: "  ", sourceId: "you-1" },
    ],
    text,
    ["SQL"],
  );
  assert.deepEqual(out, ["dbt"]);
});

test("the fact-checker is told today's date, so a degree ending this year isn't read as in the future", async () => {
  const { factCheckSystem } = await import("../../src/lib/ai/prompts");
  const system = factCheckSystem(new Date("2026-11-14T12:00:00Z"));
  assert.match(system, /Today is 14 November 2026\./);
  assert.match(system, /end date of just the current year \(2026\) counts as passed\./);
  assert.match(system, /expected, predicted, ongoing, in progress, incomplete or withdrawn means it wasn't completed/);
  // Before the summer, a degree "ending 2026" may still be underway, so completion needs evidence.
  const january = factCheckSystem(new Date("2026-01-01T12:00:00Z"));
  assert.match(january, /Today is 1 January 2026\./);
  assert.match(january, /\(2026\) may not have passed yet, so a claim that it was completed is overstated unless the facts show it finished/);
  assert.doesNotMatch(january, /counts as passed/);
});

test("education facts show their dates as a range the fact-checker can read", () => {
  const withDegree = CvSchema.parse({
    education: [{ id: "ed1", qualification: "LLB Law", institution: "Queen's University Belfast", start: "2023", end: "2026", grade: "2:1" }],
  });
  assert.equal(sourceMap(withDegree).get("ed1"), "LLB Law | Queen's University Belfast | 2:1 | 2023 – 2026");
  const flags = checkStatement({ text: "Completed an LLB Law at Queen's University Belfast (2023 – 2026).", sourceIds: ["ed1"] }, sourceMap(withDegree), { allowJobTerms: false });
  assert.deepEqual(flags, []);
});
