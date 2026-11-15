import assert from "node:assert/strict";
import { test } from "node:test";
import { factBase, factCheckSystem } from "../../src/lib/ai/prompts";
import { checkStatement, sourceMap } from "../../src/lib/cv/verify";
import { candidateCv, groundingCases, syntheticMixedEmploymentCv } from "../fixtures/cv-grounding";

for (const scenario of groundingCases) {
  test(`CV grounding: ${scenario.id}`, () => {
    for (const allowJobTerms of [false, true]) {
      const flags = checkStatement(scenario, sourceMap(candidateCv), { allowJobTerms });
      if (scenario.flag) assert.ok(flags.some((f) => f.kind === scenario.flag), JSON.stringify(flags));
      else assert.deepEqual(flags, [], scenario.text);
    }
  });
}

test("the writer and checker both receive the actual Leicester award and dates", () => {
  const source = "Law with Criminology LLB | University of Leicester | First Class Honours | 2023 – 2026";
  assert.equal(sourceMap(candidateCv).get("leicester-llb"), source);
  assert.ok(factBase(candidateCv).includes(`[leicester-llb] ${source}`));
  assert.match(sourceMap(candidateCv).get("ymca-admin")!, /Volunteer at YMCA North Down.*May 2023 – Present/);
});

test("negative wording and work experience do not become positive completion or paid claims", () => {
  for (const text of ["I had not completed my degree in 2023.", "I have not yet graduated in 2023."])
    assert.deepEqual(checkStatement({ text, sourceIds: ["leicester-llb"] }, sourceMap(candidateCv), { allowJobTerms: false }), []);
  assert.deepEqual(checkStatement({ text: "My work at YMCA North Down was not paid employment.", sourceIds: ["ymca-admin"] }, sourceMap(candidateCv), { allowJobTerms: true }), []);
  assert.deepEqual(checkStatement({ text: "I completed administrative work at YMCA North Down in 2023 while studying for my degree.", sourceIds: ["ymca-admin", "leicester-llb"] }, sourceMap(candidateCv), { allowJobTerms: false }), []);
  assert.ok(checkStatement({ text: "I graduated in 2023.", sourceIds: ["leicester-llb", "leicester-llb"] }, sourceMap(candidateCv), { allowJobTerms: false }).some((f) => f.kind === "education_date"));
});

test("paid-role aspirations and advert references are not claims of paid volunteering", () => {
  const sources = sourceMap(candidateCv);
  for (const text of [
    "I would welcome a paid role where I can build on my voluntary administrative experience.",
    "I am applying for a salaried position where I can use my voluntary administrative experience.",
    "This paid role would let me build on my voluntary administrative experience.",
    "I hope to have gained paid employment by building on my voluntary administrative experience.",
  ]) {
    for (const allowJobTerms of [false, true])
      assert.deepEqual(checkStatement({ text, sourceIds: ["ymca-admin"] }, sources, { allowJobTerms }), [], text);
  }
  for (const text of [
    "I hold a paid role at YMCA North Down.",
    "My paid employment at YMCA North Down involved administrative work.",
    "I would welcome a paid role. I gained paid employment at YMCA North Down.",
  ]) assert.ok(checkStatement({ text, sourceIds: ["ymca-admin"] }, sources, { allowJobTerms: true }).some((f) => f.kind === "employment_type"), text);
});

test("study start years in other clauses are not completion years", () => {
  for (const text of [
    "I completed my LLB after enrolling in 2023.",
    "I graduated after starting my degree in 2023.",
    "I completed my LLB, having started in 2023.",
  ]) assert.deepEqual(checkStatement({ text, sourceIds: ["leicester-llb"] }, sourceMap(candidateCv), { allowJobTerms: false }), [], text);
});

test("a separate salaried role does not become unpaid because another cited role is voluntary", () => {
  const flags = checkStatement({
    text: "I held a paid role at Acme alongside voluntary work at YMCA.",
    sourceIds: ["synthetic-salary", "ymca-volunteer"],
  }, sourceMap(syntheticMixedEmploymentCv), { allowJobTerms: true });
  assert.deepEqual(flags, []);
});

test("the August cut-off follows London midnight, including British Summer Time", () => {
  const july = factCheckSystem(new Date("2026-07-31T22:59:59Z"));
  assert.match(july, /Today is 31 July 2026/);
  assert.match(july, /may not have passed yet/);
  const august = factCheckSystem(new Date("2026-07-31T23:00:00Z"));
  assert.match(august, /Today is 1 August 2026/);
  assert.match(august, /current year \(2026\) counts as passed/);
  const newYear = factCheckSystem(new Date("2026-12-31T23:59:59Z"));
  assert.match(newYear, /Today is 31 December 2026/);
  assert.match(factCheckSystem(new Date("2027-01-01T00:00:00Z")), /current year \(2027\) may not have passed yet/);
});

test("the model receives explicit classification, precision and voluntary-experience boundaries", () => {
  const prompt = factCheckSystem(new Date("2026-11-15T12:00:00Z"));
  assert.match(prompt, /expected, predicted, ongoing, in progress, incomplete or withdrawn means it wasn't completed/);
  assert.match(prompt, /start date is not a graduation date/);
  assert.match(prompt, /does not establish a particular month, day or graduation ceremony date/);
  assert.match(prompt, /do not substitute 2:1, 2:2 or another award/);
  assert.match(prompt, /Voluntary or unpaid experience.*not a claim of paid employment/);
  assert.match(prompt, /Working towards a professional qualification does not establish already being qualified/);
});
