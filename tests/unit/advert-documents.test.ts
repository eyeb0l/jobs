import assert from "node:assert/strict";
import { test } from "node:test";
import { advertDocuments, chooseDocuments } from "../../src/lib/matching/documents";

test("the advert and the inspected field must agree on every attachment", () => {
  const fields = ["absent", "optional", "required"] as const;
  for (const [text, hint, choices] of [
    ["Apply with a CV.", false, ["cv", "cv", "both"]],
    ["Please submit your CV only.", false, ["cv", "cv", "review"]],
    ["No covering letter required.", false, ["cv", "cv", "both"]],
    ["Applicants who do not supply a covering letter will be rejected.", true, ["review", "both", "both"]],
    ["Applications with a cover letter will be rejected.", false, ["cv", "cv", "review"]],
    ["A cover letter is required.", true, ["review", "both", "both"]],
    ["Send a supporting statement. No cover letters.", true, ["review", "review", "review"]],
  ] as const) {
    const plan = advertDocuments(text);
    assert.equal(plan.requested, hint, text);
    assert.deepEqual(fields.map(field => chooseDocuments(plan, field)), choices, text);
  }
  assert.deepEqual(advertDocuments("Do not attach a cover letter.", true), { requested: false, packets: "cv" });
  assert.deepEqual(advertDocuments("See instructions.", true), { requested: true, packets: "review", reason: "assessment" });
});

test("a separate instruction can rule out an otherwise valid application", () => {
  for (const [rule, other] of [
    ["A cover letter is required.", "Limit it to 250 words."],
    ["Submit a CV and covering letter.", "Maximum length: one page."],
    ["Upload a CV.", "Email it to recruitment@example.invalid by Friday."],
    ["Apply online.", "Your application must include a fundraising plan."],
    ["Complete your application.", "Applications must be submitted through Workday."],
    ["Please submit a CV.", "Apply through the employer’s careers site."],
    ["Cover letters are optional.", "External candidates must submit one."],
    ["We require a cover letter.", "Do not submit a covering letter."],
    ["No cover letter.", "A video is required."],
    ["A covering letter is optional.", "We request one from all external candidates."],
    ["Do not send a letter of application.", "Other candidates must."],
    ["CV only.", "Use the QR code to apply."],
    ["A cover letter is required.", "Except for internal candidates."],
    ["Please send your CV.", "AI-generated applications are forbidden."],
  ]) {
    for (const text of [rule + " " + other, other + " " + rule]) {
      for (const hint of [null, false, true]) {
        const plan = advertDocuments(text.replaceAll(" ", "\r\n"), hint);
        assert.equal(plan.packets, "review", text);
      }
    }
  }
});

test("the object of a refusal matters as much as the verb", () => {
  for (const [text, expected] of [
    ["We require a CV and a covering letter.", "both"],
    ["Please upload an up-to-date résumé and a short covering letter.", "both"],
    ["Applicants must have one year of IT experience. Include a covering letter.", "both"],
    ["IT skills are essential for this role. No covering letter needed.", "either"],
    ["No applications without a cover letter will be accepted.", "both"],
    ["Applications with no covering letter will not be considered.", "both"],
    ["We will not consider applications that lack a covering letter.", "both"],
    ["A covering letter must accompany your CV.", "both"],
    ["Your CV is required, a covering letter is optional.", "either"],
    ["Applications without a cover letter will be considered.", "either"],
    ["We do not accept CVs from recruitment agencies.", "either"],
    ["We do not accept applications by post.", "either"],
    ["We only accept applications by post.", "review"],
    ["Your application must include a covering letter.", "both"],
    ["Applications must not include a cover letter.", "cv"],
    ["Send a CV instead of a cover letter.", "cv"],
    ["Applications with a covering letter will not be considered.", "cv"],
    ["Only CVs from recruitment agencies are accepted.", "review"],
    ["CVs and covering letters will not be considered.", "review"],
    ["We do not accept CVs or covering letters.", "review"],
    ["We do not accept cover letters from recruitment agencies.", "review"],
    ["A cover letter is required for internal candidates.", "review"],
    ["Applicants without a cover letter will be rejected from the guaranteed interview scheme.", "review"],
  ] as const) {
    assert.equal(advertDocuments(text).packets, expected, text);
  }
});

test("a request to address a topic or write a statement is visible without authorising a generic letter", () => {
  for (const [text, requested] of [
    ["Applications with no supporting statement will be rejected.", true],
    ["We require a supporting statement, not a cover letter.", true],
    ["Please attach a cover letter explaining your interest.", true],
    ["Apply with a covering letter for this post with optional overtime.", true],
    ["Include a covering letter for the optional scheme.", false],
    ["Applications without a cover letter will not be considered for the optional scheme.", false],
    ["No CVs or letters of application will be accepted.", false],
  ] as const) {
    const plan = advertDocuments(text);
    assert.equal(plan.requested, requested, text);
    assert.equal(plan.packets, "review", text);
  }
});

test("both document orders have the same meaning under a shared verb", () => {
  for (const [first, second] of [["a CV", "a covering letter"], ["a covering letter", "a CV"]]) {
    assert.equal(advertDocuments(`Please submit ${first} along with ${second}.`).packets, "both");
    assert.equal(advertDocuments(`${first} and ${second} are required.`).packets, "both");
    assert.equal(advertDocuments(`${first} and ${second} will not be accepted.`).packets, "review");
    assert.equal(advertDocuments(`Send ${first} or ${second}.`).packets, "review");
  }
});

test("a direct request for a written answer cannot be satisfied by standard attachments", () => {
  for (const text of [
    "Write a short account of how you meet our selection criteria.",
    "Applicants must answer the two screening questions in the space provided.",
    "Candidates are asked to explain why they want the post.",
    "A written response is mandatory.",
    "Answer the following questions.",
    "Answer the questions below.",
    "Tell us why you want to work here.",
  ]) {
    for (const prefix of ["", "Send a CV. ", "A covering letter is required. "]) {
      assert.equal(advertDocuments(prefix + text).packets, "review", text);
    }
  }
  for (const duty of [
    "Write SQL and use Power BI, Excel and Python to automate reports.",
    "Answer customer questions and write reports.",
    "You will write reports and answer calls.",
  ]) assert.equal(advertDocuments(duty + " Submit a CV.").packets, "either", duty);
  assert.equal(advertDocuments("Candidates must be able to explain figures. Send a cover letter.").packets, "both");
});
