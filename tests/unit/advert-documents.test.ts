import assert from "node:assert/strict";
import { test } from "node:test";
import { advertDocuments, chooseDocuments, documentPassages } from "../../src/lib/matching/documents";
import { advertWords } from "../../src/lib/text";

test("repeated reads use the current assessment, exact text and fresh results", () => {
  const text = "Work in Belfast.";
  const first = advertDocuments(text);
  assert.equal(first.packets, "either");
  assert.notStrictEqual(advertDocuments(text), first);
  assert.equal(advertDocuments(text).requested, false);
  assert.equal(advertDocuments(text, true).packets, "review");
  assert.equal(advertDocuments(text, false).packets, "either");

  const refusal = "Do not upload a cover letter.";
  for (const gap of [" ", "\n  ", " "]) {
    const description = text + gap + refusal;
    const plan = advertDocuments(description);
    assert.equal(plan.packets, "cv");
    assert.deepEqual(documentPassages(description, plan), [{ start: text.length + gap.length, end: description.length }]);
  }
  assert.equal(advertDocuments(text + " Please upload a cover letter.").packets, "both");
});

test("rejection turns on whether the missing or the included document disqualifies the applicant", () => {
  for (const frame of [
    "Any application % a covering letter will be rejected.",
    "Applications submitted % a covering letter are automatically rejected.",
    "We will reject CVs received % a covering letter.",
  ]) {
    assert.equal(advertDocuments(frame.replace("%", "with")).packets, "cv", frame);
    assert.equal(advertDocuments(frame.replace("%", "without")).packets, "both", frame);
    assert.equal(advertDocuments(frame.replace("%", "with").replace("letter", "letter over one page")).packets, "review", frame);
  }
  for (const request of ["A CV and cover letter are both essential.", "We cannot accept a CV unless a cover letter is included.",
    "Applications are incomplete without a covering letter.", "We will not shortlist applicants who fail to include a covering letter with their CV."]) {
    assert.equal(advertDocuments(request).packets, "both", request);
  }
  assert.equal(advertDocuments("We will not shortlist applicants who include a covering letter with their CV.").packets, "cv");
});

test("the advert and the inspected field must agree on every attachment", () => {
  const fields = ["absent", "optional", "required"] as const;
  for (const [text, hint, choices] of [
    ["Apply with a CV.", false, ["cv", "cv", "both"]],
    ["Please submit your CV only.", false, ["cv", "cv", "review"]],
    ["No covering letter required.", false, ["cv", "cv", "both"]],
    ["Applicants who do not supply a covering letter will be rejected.", true, ["review", "both", "both"]],
    ["Applications with a cover letter will be rejected.", false, ["cv", "cv", "review"]],
    ["Applications without a covering letter won't go forward for interview.", true, ["review", "both", "both"]],
    ["Applications with a covering letter won't go forward for interview.", false, ["cv", "cv", "review"]],
    ["A cover letter is required.", true, ["review", "both", "both"]],
    ["Send a supporting statement. No cover letters.", true, ["review", "review", "review"]],
  ] as const) {
    const plan = advertDocuments(text);
    assert.equal(plan.requested, hint, text);
    assert.deepEqual(fields.map(field => chooseDocuments(plan, field)), choices, text);
  }
  assert.deepEqual(advertDocuments("Do not attach a cover letter.", true), { requested: false, letterRefused: true, packets: "cv" });
  const staged = advertDocuments("Please do not attach a cover letter at this stage.", true);
  assert.ok(staged.letterRefused && !staged.requested && staged.packets === "review");
  assert.equal(advertDocuments("Applicants must upload a CV so cannot attach a cover letter.").packets, "review");
  assert.deepEqual(advertDocuments("See instructions.", true), { requested: true, letterRefused: false, packets: "review", reason: "assessment" });
  for (const notice of [
    "You must be able to draft letters and emails to clients.",
    "Please attach two reference letters.",
    "We require a letter from your referee.",
    "You must supply a letter of recommendation.",
    "New applicants should write a letter of reference explaining why they support the applicant.",
    "You may send a CV and letter.",
    "We will send a letter if your application is successful.",
    "Do not attach a letter.",
    "A letter is not required.",
    "You will send a letter to the client.",
    "You may submit a letter.",
  ]) {
    assert.equal(advertDocuments("A cover letter is optional. " + notice, true).requested, false, notice);
  }
  for (const heading of ["Location: Belfast", "Job title: Data Analyst"]) {
    const text = heading + "\nPlease send your CV only.";
    const plan = advertDocuments(text, true);
    assert.equal(plan.requested, false, text);
    assert.equal(plan.packets, "review", text);
    assert.equal(advertDocuments(text + " A supporting statement is required.", true).requested, true, text);
  }
  for (const text of ["Do not send a CV only.", "Please send your CV only to the address given."]) {
    assert.equal(advertDocuments(text, true).requested, true, text);
  }
  for (const text of ["We only accept CVs.", "We accept only CVs."]) {
    assert.deepEqual(advertDocuments(text, true),
      { requested: false, letterRefused: true, packets: "review", reason: "unclear" }, text);
  }
  for (const text of [
    "Internal candidates, please send your CV only. External candidates should also send a one-page letter saying why they want the job.",
    "If you already work for us, please send your CV only. Everyone else must also send a letter saying why they want the job.",
    "If you have applied before, please send your CV only. New applicants should also send a letter to the manager.",
    "Job title: Analyst\nReturning applicants, please send your CV only.",
    "Job title: Analyst\nGraduates please send your CV only. Others should also send a letter to the manager.",
    "Internal candidates should not send a cover letter. External candidates should also send a one-page letter saying why they want the job.",
    "If you already work for us, please do not send a cover letter. Everyone else must also send a letter saying why they want the job.",
    "Existing staff do not need a cover letter. New applicants should also send a letter to the manager.",
    "Existing staff do not need a cover letter. New applicants should send a CV and letter.",
    "Internal candidates should not send a cover letter. External candidates should also send a letter of no more than one page.",
    "Existing staff do not need a cover letter. External candidates should write a letter saying why they want the job.",
    "Existing staff do not need a cover letter. External applicants are required to write a letter saying why they should be appointed.",
    "Existing staff do not need a cover letter. Others should send a letter of no longer than one A4 page.",
    "Existing staff do not need a cover letter. External applicants should supply a brief personal letter.",
    "Internal applicants do not need a cover letter. Others must attach a signed letter.",
    "Existing staff do not need a cover letter. Others should submit an introductory letter.",
    "Internal applicants do not need a cover letter. New applicants must provide a supporting letter.",
    "Please submit a tailored letter, not a generic cover letter.",
  ]) {
    const plan = advertDocuments(text, true);
    assert.equal(plan.requested, true, text);
    assert.equal(plan.packets, "review", text);
    assert.equal(plan.letterRefused, false, text);
  }
});

test("a separate upload changes the scope of a CV content rule but cannot cancel a general ban", () => {
  const cv = "Your CV should not include a cover letter.";
  assert.equal(advertDocuments(cv).letterRefused, true);
  for (const upload of [
    "Upload the cover letter separately.",
    "Your cover letter should be uploaded separately.",
    "Attach a cover letter as a separate PDF.",
  ]) {
    for (const text of [cv + " " + upload, upload + " " + cv]) {
      const plan = advertDocuments(text);
      assert.equal(plan.packets, "review", text);
      assert.equal(plan.requested, true, text);
      assert.equal(plan.letterRefused, false, text);
      assert.equal(advertDocuments(text + " Do not send a cover letter.").letterRefused, true, text);
    }
  }
});

test("a separate instruction can rule out an otherwise valid application", () => {
  for (const [rule, other] of [
    ["A cover letter is required.", "Limit it to 250 words."],
    ["Submit a CV and covering letter.", "Maximum length: one page."],
    ["Upload a CV.", "Email it to recruitment@example.invalid by Friday."],
    ["Apply online.", "Your application must include a fundraising plan."],
    ["Complete your application.", "Applications must be submitted through Workday."],
    ["Please submit a CV.", "Apply through the employer’s careers site."],
    ["A cover letter is required.", "Please use the link below."],
    ["Cover letters are optional.", "External candidates must submit one."],
    ["We require a cover letter.", "Do not submit a covering letter."],
    ["No cover letter.", "A video is required."],
    ["A covering letter is optional.", "We request one from all external candidates."],
    ["Do not send a letter of application.", "Other candidates must."],
    ["CV only.", "Use the QR code to apply."],
    ["A cover letter is required.", "Except for internal candidates."],
    ["No cover letter needed.", "Mandatory for external applicants."],
    ["Send your CV.", "Nothing else will be accepted unless we request it."],
    ["Apply online.", "All responses must be your own."],
    ["Send your CV.", "Please share a link to your work."],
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

test("authorship controls also apply without naming a particular technology", () => {
  for (const rule of [
    "No outside assistance is permitted.", "Applicants must complete this form unaided.",
    "Do not ask someone else to complete the form.", "You must confirm that you wrote this yourself.",
    "Other people must not write your application for you.",
    "The application must be entirely your own.", "Help from a third party is prohibited.",
    "Use of a tool to generate your answers is forbidden.", "Generated answers are not accepted.",
    "We prohibit AI.", "We ban the use of chatbots.", "Auto-generated applications will be binned.",
  ]) {
    for (const text of [rule, "Only a CV is required. " + rule]) {
      const plan = advertDocuments(text);
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    }
  }
  assert.equal(advertDocuments("No prior AI experience is necessary.").packets, "either");
});

test("a restriction can refer back to tools in a permission or a screening notice", () => {
  for (const first of ["We don't use AI to screen applicants.", "You may use AI to polish your CV.",
    "You may use AI to help prepare your application."]) {
    assert.equal(advertDocuments(first).packets, "either", first);
    for (const next of [
      "You must not use it either.", "You must declare it.", "Any use must be disclosed.",
      "Please tell us whether you have used it.", "If you do so, say how.",
      "Only for spelling.", "For grammar only.", "But not to write it for you.", "But the actual text must be your own.",
    ]) {
      const plan = advertDocuments(first + " " + next);
      assert.equal(plan.packets === "review" && plan.reason, "authorship", next);
    }
  }
  for (const text of [
    "We allow applicants to use AI tools to edit their applications and there's no need to tell us if you do.",
    "You may use AI to improve your CV. There is no need to tell us whether you've done so.",
  ]) assert.equal(advertDocuments(text).packets, "either", text);
  const only = advertDocuments("You may use AI to polish your CV only.");
  assert.equal(only.packets === "review" && only.reason, "authorship");
  for (const next of ["However, the content must be your own.", "It should not be used to write it.", "But only to check grammar."]) {
    const plan = advertDocuments("You may use AI to help prepare your application. " + next, false);
    assert.equal(plan.packets === "review" && plan.reason, "authorship", next);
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
    ["We are a place where people thrive\nDo not send a cover letter", "review"],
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

test("a task with an implied document is binding even on a page without a file list", () => {
  for (const task of [
    "Your address must be left off.", "Personal information must be redacted.",
    "Save as a Microsoft Word document.", "Please sign and date both documents.",
    "Begin your message with the vacancy number.", "In your email, quote the role number.",
    "Give the reason you are applying.", "We need to know your availability.",
    "Address each essential criterion.", "Address the person specification.",
    "We require a link to your work.", "Use the registration link first.",
    "A written reply is mandatory.", "Respond to the following.",
    "We need a response from internal applicants.",
  ]) {
    for (const framing of ["", "Send a CV only. ", "Please attach your CV and covering letter. "]) {
      assert.equal(advertDocuments(framing + task).packets, "review", framing + task);
    }
  }
});

test("an explicit application heading retains evidence on a flattened page without granting a submission", () => {
  for (const [text, request, refusal] of [
    ["Kitchen porter | Full time HOW TO APPLY CV and covering letter Closing date Monday No calls please", true, false],
    ["Kitchen porter | Full time APPLICATIONS CV only Please do not send a covering letter No calls please", false, true],
    ["Temporary driver £14.60 an hour Send your CV but please don’t include a cover note or cover letter", false, true],
    ["A note for applicants – we cannot accept a CV or covering letter in place of the application form", false, true],
    ["Internal applications: CV only, please do not send a covering letter", false, false],
    ["A note for agencies – we cannot accept a CV or covering letter", false, false],
    ["How to apply: CV and cover letter only if you are a returning employee", false, false],
  ] as const) {
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "review", text);
    assert.equal(plan.requested, request, text);
    assert.equal(plan.letterRefused, refusal, text);
  }
});

test("a statement and a letter retain separate evidence when the board loses punctuation", () => {
  for (const separator of [". ", ", but ", " and ", "\n• ", " "]) {
    for (const ban of ["Do not attach a cover letter", "We do not accept covering letters"]) {
      const request = "You must write a supporting statement";
      for (const text of [ban + separator + request, request + separator + ban]) {
        const policy = advertDocuments(text);
        assert.equal(policy.packets, "review", text);
        assert.ok(policy.letterRefused && policy.requested, text);
      }
    }
  }
  const both = advertDocuments("How to apply\nNo covering letters\nA supporting statement is mandatory.");
  assert.ok(both.packets === "review" && both.requested && both.letterRefused);
  const neither = advertDocuments("Do not attach a cover letter or write a supporting statement.");
  assert.ok(neither.letterRefused && !neither.requested);
  assert.equal(advertDocuments("Do not send a cover letter. A supporting statement is optional.").requested, false);
  assert.equal(advertDocuments("Do not send a cover letter if you submitted a supporting statement.").letterRefused, false);
  assert.equal(advertDocuments("A cover letter is not required, but a supporting statement is.").requested, true);
  for (const clause of ["instead submit a supporting statement", "submit a personal statement instead"]) {
    const plan = advertDocuments("Do not send a cover letter, " + clause + ". Please send it by Friday.");
    assert.ok(plan.packets === "review" && plan.requested && plan.letterRefused, clause);
  }
});

test("an exclusive list needs a known object before it can rule out a letter", () => {
  for (const extra of ["Do not include anything else.", "Nothing else is permitted.",
    "We cannot accept anything else.", "Leave the message box empty."]) {
    const text = "Please submit your CV. " + extra;
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "cv", extra);
    assert.equal(chooseDocuments(plan, "required"), "review");
    assert.ok(!advertDocuments("Attach your CV and cover letter. " + extra).letterRefused, extra);
    assert.equal(advertDocuments(text + " You must write a supporting statement.").packets, "review");
  }
  for (const text of ["Do not send us anything apart from your CV.", "Your CV is the only document we will accept.",
    "A covering letter will result in automatic rejection.", "Send your CV but leave the message box blank."]) {
    assert.equal(advertDocuments(text).packets, "cv", text);
  }
  assert.equal(advertDocuments("Please submit your CV. Do not include anything else unless asked.").packets, "review");
});

test("an exclusive follow-up closes the preceding list for the specified applicants", () => {
  for (const extra of ["Nothing else.", "Nothing else will be accepted.", "Please include nothing else.",
    "No other documents.", "No additional documents or messages are permitted."]) {
    for (const hint of [null, false, true]) {
      const cv = advertDocuments(("Send your CV. " + extra).replaceAll(" ", "\r\n"), hint);
      assert.deepEqual(cv, { requested: false, letterRefused: true, packets: "cv" }, extra);
      assert.deepEqual(advertDocuments("Send your CV only. " + extra, hint), cv, extra);
      assert.equal(chooseDocuments(cv, "required"), "review");
      for (const text of [extra + " Send your CV.", "Send your CV and a cover letter. " + extra,
        "Send your CV. " + extra + " This applies to internal candidates only.",
        "Send your CV. " + extra + " This only applies to internal candidates.",
        "Send your CV. " + extra + " Except for internal applicants."]) {
        const policy = advertDocuments(text, hint);
        assert.equal(policy.packets, "review", text);
        assert.equal(policy.letterRefused, false, text);
      }
    }
  }
  assert.equal(advertDocuments("Send your CV. Nothing else is required.").letterRefused, false);
});

test("a lost break after a complete employer description is distinct from an unfinished subject", () => {
  for (const [lead, ban] of [
    ["We are a place where people thrive", true],
    ["We are a charity that helps children", true],
    ["We are a charity that helps children who", false],
    ["We find that many people", false],
    ["We welcome applications from all backgrounds\nHow to apply:", true],
    ["You will help jobseekers write cover letters\nHow to apply:", true],
    ["Our staff who", false],
  ] as const) {
    assert.equal(advertDocuments(lead + "\nDo not send a covering letter.").letterRefused, ban, lead);
  }
});

test("a later qualification can limit a refusal to a group without losing another group's request", () => {
  for (const prefix of [
    "Do not send a cover letter. This instruction is for internal applicants only.",
    "Do not send a cover letter. For internal applicants only.",
    "Internal applicants should not send a cover letter.", "A covering letter is optional.",
  ]) {
    for (const object of ["one", "a cover letter"]) {
      const plan = advertDocuments(prefix + " External applicants must supply " + object + ".");
      assert.ok(plan.packets === "review" && plan.requested && !plan.letterRefused, prefix + " / " + object);
    }
  }
  assert.equal(advertDocuments("Internal applicants should not attach a covering letter. Others may send one.").requested, false);
  assert.equal(advertDocuments("Do not send a cover letter. This rule applies to everyone.").letterRefused, true);
});

test("job duties and notices cannot hide a second instruction when the board joins lines", () => {
  for (const notice of [
    "We will not accept CVs from recruitment agencies",
    "CVs will be kept on file for six months",
    "Process customer invoices and chase overdue accounts",
    "At interview you will be asked to bring proof of identity",
    "If you are invited to interview bring proof of your right to work",
    "You will prepare monthly reports for the team",
  ]) {
    assert.equal(advertDocuments(notice).packets, "either", notice);
    for (const rule of [
      "No AI assistance", "No CVs accepted", "Please provide a portfolio", "Quote reference AB123",
      "Include copies of your certificates", "Complete the application form", "Remove your name from your CV",
      "Email applications to hr@example.test",
    ]) {
      for (const gap of [". ", "\n", " • ", " "]) {
        for (const text of [notice + gap + rule, rule + gap + notice]) {
          const policy = advertDocuments(text);
          assert.equal(policy.packets, "review", text);
          if (rule === "No AI assistance") assert.equal(policy.reason, "authorship", text);
        }
      }
    }
    for (const ban of ["Please send your CV only", "Do not attach a letter of application"]) {
      for (const text of [notice + "\n" + ban, ban + "\n" + notice]) {
        const policy = advertDocuments(text);
        assert.equal(policy.letterRefused, true, text);
        assert.equal(policy.packets, "review", text);
      }
    }
  }
});

test("rejecting incomplete applications or a file arrangement does not reject the letter", () => {
  for (const pair of ["a cover letter and CV", "a CV and cover letter"]) {
    const ban = advertDocuments(`Do not send ${pair}.`);
    assert.equal(ban.letterRefused, true, pair);
    assert.equal(ban.packets, "review", pair);
    for (const subject of ["Applications that", "Applications which", "Applicants who"]) {
      const text = `${subject} do not include ${pair} will not be considered.`;
      const plan = advertDocuments(text);
      assert.equal(plan.letterRefused, false, text);
      assert.equal(plan.requested, true, text);
      assert.equal(plan.packets, "review", text);
    }
    for (const limit of ["as separate files", "in one file", "by post"]) {
      const text = `Do not send ${pair} ${limit}.`;
      const plan = advertDocuments(text);
      assert.equal(plan.letterRefused, false, text);
      assert.equal(plan.packets, "review", text);
    }
  }
});

test("a request to address a topic or write a statement is visible without authorising a generic letter", () => {
  for (const [text, requested] of [
    ["Applications with no supporting statement will be rejected.", true],
    ["We require a supporting statement, not a cover letter.", true],
    ["Please attach a cover letter explaining your interest.", true],
    ["Please write us a letter as part of your application explaining why you want this role.", true],
    ["What to submit\n• A CV\n• A covering letter (maximum 250 words).", true],
    ["Please upload a CV and a statement showing how you meet the criteria.", true],
    ["Use the form to write a statement in support of your application.", true],
    ["Attach a CV and write a short letter to the selection panel.", true],
    ["No covering letters will be accepted. Complete a supporting statement in the box instead.", true],
    ["Please send either a cover letter or a video introduction.", false],
    ["You’re welcome to include a cover note if there’s anything else you’d like us to know.", false],
    ["We’d like your CV and a few lines about your availability.", true],
    ["Instead attach a separate statement of no more than 200 words.", true],
    ["What to upload • A CV • Cover letter\nClosing date Friday.", true],
    ["Alongside your covering letter and CV please submit two writing samples.", true],
    ["We want a cover letter instead of a CV.", true],
    ["Your application must contain a CV and a supporting statement.", true],
    ["Please combine your CV and cover letter into one PDF.", true],
    ["Do not combine a cover letter with your CV.", false],
    ["Please answer the following in the space provided. Why this role? Write your answer in your own words.", true],
    ["If you wish, write your answer in your own words.", false],
    ["CVs, cover letters and portfolios will not be considered.", false],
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

test("an enumerated application list needs an explicit instruction covering both items", () => {
  for (const items of ["a current CV\n• a covering letter", "a cover letter\n– your CV"]) {
    for (const text of [
      "Application requirements\n– " + items + "\nBoth documents are mandatory.",
      "Please provide both of the following documents\n• " + items,
    ]) {
      assert.equal(advertDocuments(text).packets, "both", text);
      for (const extra of [" and a portfolio", " in one upload", " if you are new to the organisation"]) {
        assert.equal(advertDocuments(text.replace(items, items + extra)).packets, "review", extra);
      }
    }
  }
  assert.equal(advertDocuments("Please send both documents.").packets, "review");
  assert.equal(advertDocuments("Your CV and covering letter are essential. Click Apply to send both.").packets, "both");
  assert.equal(advertDocuments("A CV is required and a letter is optional. Upload both.").packets, "review");
  for (const items of ["1. Covering letter\n2. CV", "1. CV\n2. Covering letter"]) {
    const plan = advertDocuments("We require the following documents:\n" + items + "\n3. Portfolio");
    assert.ok(plan.requested && plan.packets === "review");
    assert.equal(advertDocuments("Do not attach the following:\n" + items).requested, false);
  }
  assert.equal(advertDocuments("Please attach the following:\n1. Covering letter (optional)\n2. CV").requested, false);
});

test("screening, deadlines and onboarding notices are separate from demands made now", () => {
  for (const notice of [
    "The selection panel will assess CVs against the published criteria.",
    "Original certificates will be required before taking up post.",
    "Late applications cannot be considered.",
    "We won't take applications over the phone.",
    "We can provide the job description in an accessible format on request.",
  ]) {
    const base = "Attach a CV and cover letter. ";
    assert.equal(advertDocuments(base + notice).packets, "both", notice);
    const extra = notice.slice(0, -1) + "\nUpload proof of your qualifications.";
    assert.equal(advertDocuments(base + extra).packets, "review", extra);
  }
});

test("a direct request for a written answer cannot be satisfied by standard attachments", () => {
  for (const text of [
    "Write a short account of how you meet our selection criteria.",
    "Applicants must answer the two screening questions in the space provided.",
    "Candidates are asked to explain why they want the post.",
    "A written response is mandatory.",
    "A short note on why you want this post is mandatory.",
    "We provide training and require a portfolio.",
    "You will provide two references.",
    "We provide a good salary and ask you to give your current salary.",
    "You will write letters of application for clients and must include a short statement.",
    "Answer the following questions.",
    "Answer the questions below.",
    "Tell us why you want to work here.",
    "In the space below, say what interests you about this role.",
    "Please list the days you can work.",
    "Please state preferred hours.",
    "Give an example of handling competing deadlines.",
    "List two referees.",
    "In your application describe a difficult situation.",
    "State the earliest date you could start.",
    "What attracted you to this position? Answer in the box provided.",
    "At interview we will discuss the job. Please specify the shifts you prefer.",
    "At interview we will discuss the job\nPlease specify the shifts you prefer.",
    "If invited to interview, be ready to discuss the post. In the space below, list the hours you can work.",
    "If invited to interview we will show you around\nWe require two references.",
    "Two references are required\nBring evidence of your qualifications to the interview.",
    "If we make you an offer we will ask for two references, and give an example of working under pressure.",
  ]) {
    for (const prefix of ["", "Send a CV. ", "A covering letter is required. "]) {
      assert.equal(advertDocuments(prefix + text).packets, "review", text);
    }
  }
  for (const duty of [
    "Write SQL and use Power BI, Excel and Python to automate reports.",
    "Write code that runs on our production servers.",
    "You’ll also provide support to our customers.",
    "Answer customer questions and write reports.",
    "You will write reports and answer calls.",
  ]) assert.equal(advertDocuments(duty + " Submit a CV.").packets, "either", duty);
  assert.equal(advertDocuments("Candidates must be able to explain figures. Send a cover letter.").packets, "both");
});

test("a letter sent in the role must not change the applicant's writing or tracker defaults", () => {
  for (const task of [
    "You will send a CV and letter of introduction on behalf of each jobseeker.",
    "Please include a covering letter with each pack you send to a publisher.",
    "Include a cover letter when sending a bid to a client.",
    "Do not include a cover letter with the CV you send to a college on a learner’s behalf.",
    "We ask performers to send just a CV when joining the casting list.",
  ]) {
    const plan = advertDocuments(task);
    assert.equal(plan.requested, false, task);
    assert.equal(plan.letterRefused, false, task);
    assert.equal(advertDocuments(task + " Attach a cover letter.").requested, true);
    assert.equal(advertDocuments("Do not attach a cover letter. " + task).letterRefused, true);
  }
  assert.equal(advertDocuments("Do not include a cover letter with the CV you send to us.").letterRefused, true);
  assert.equal(advertDocuments("Include a cover letter when sending an application to us.").requested, true);
  assert.equal(advertDocuments("You will send a CV and letter of introduction to us.").requested, true);
  assert.equal(advertDocuments("Please send just your CV.").packets, "cv");
});

test("staff processing an application does not put that task on the applicant", () => {
  for (const task of [
    "remove your name from your CV before shortlisting",
    "anonymise CVs",
    "convert both documents to PDF",
    "add the job reference to each file name",
  ]) {
    const staff = "Our recruitment team will " + task;
    const cv = "Upload a CV only. ";
    assert.equal(advertDocuments(cv + staff + ".").packets, "cv", task);
    assert.equal(advertDocuments(cv + "You must " + task + ".").packets, "review", task);
    for (const join of [". ", " ", "\n• "]) {
      for (const extra of ["Please send two references", "State your availability", "Do not use AI"]) {
        assert.equal(advertDocuments(cv + staff + join + extra).packets, "review", extra);
      }
    }
  }
});

test("ordinary work and recruitment information do not change the document choice", () => {
  for (const background of [
    "The team handles customer letters and maintains the document management system.",
    "You must be available one Saturday a month. You will send out application packs by post.",
    "We provide video training. Experience of document control is essential.",
    "We welcome applications from people who do not have a degree.",
    "References will only be requested after an offer is made.",
    "Bring two references to the interview.",
    "You will provide client references for audits.",
  ]) {
    for (const request of ["Send your CV.", "CV only.", "Include a covering letter."]) {
      assert.deepEqual(advertDocuments(background + " " + request), advertDocuments(request), background);
    }
  }
});

test("recognises the scope of direct instructions across ordinary advert layouts", () => {
  for (const [text, packets] of [
    ["How to apply\nSend a copy of your latest CV and a cover letter using the Apply button.", "both"],
    ["We ask for a short covering letter. One Saturday shift a month is required.", "both"],
    ["A covering letter is mandatory for all applicants.", "both"],
    ["Applications should comprise a CV and covering letter.", "both"],
    ["A covering letter is not permitted.", "cv"],
    ["Apply using the button below and upload your CV.", "either"],
    ["Submit a CV and cover letter with your application.", "both"],
    ["Send a CV only for the initial sift. We'll request a letter of application at interview.", "cv"],
    ["A cover letter is entirely optional. You don't need to include one.", "either"],
    ["There is no requirement for a covering letter. Please upload your CV.", "either"],
    ["Please attach your CV but leave the cover message blank.", "cv"],
    ["Applications containing a cover letter will be rejected.", "cv"],
    ["Cover letters should not be submitted with this application.", "cv"],
    ["We ask that you enclose a covering letter with your CV.", "both"],
  ] as const) {
    assert.equal(advertDocuments(text).packets, packets, text);
  }
});

test("a request that needs a particular response stays visible for manual preparation", () => {
  for (const text of [
    "How to apply\nEmail us your CV, cover letter and completed monitoring form.",
    "Return the application form with a formal letter of application.",
    "Please upload a CV and a covering letter of no more than two sides.",
    "Submit your CV with a covering email saying which shift you prefer.",
    "Application is by CV and supporting statement.",
    "Forward your current CV and covering letter quoting the reference number.",
  ]) {
    const result = advertDocuments(text);
    assert.equal(result.packets, "review", text);
    assert.ok(result.requested, text);
  }
});

test("separate instructions can require a person even without a document name", () => {
  for (const extra of [
    "Quote the vacancy number in the subject line.",
    "Write the code B17 on each attachment.",
    "For consideration, attach your qualifications.",
    "Give us the names and addresses of two referees.",
    "All materials must be your own work.",
    "Only handwritten submissions are considered.",
    "Use of generative AI will lead to disqualification.",
    "A single combined file is essential.",
    "Include a paragraph about your availability.",
    "To be considered, tell us which office you prefer.",
    "Apply on our recruitment platform.",
    "You will be redirected to the employer's website.",
    "Salary expectations must be supplied.",
  ]) {
    for (const base of ["Apply online.", "A cover letter is optional.", "Send a CV and cover letter."]) {
      assert.equal(advertDocuments(base + " " + extra).packets, "review", extra);
    }
  }
});

test("a question or follow-up can change the meaning of an apparent refusal", () => {
  assert.equal(advertDocuments("No cover letter? No interview.").packets, "both");
  for (const time of ["today", "tomorrow", "by Friday"]) {
    assert.equal(advertDocuments("No cover letter. We require one " + time + ".").packets, "review");
  }
});

test("a bullet can introduce a new restriction but cannot remove a qualification", () => {
  for (const restriction of [
    "Return a signed monitoring form.",
    "Quote job reference K12 on all correspondence.",
    "Applicants must disclose any use of AI.",
    "Do not give your name or contact details.",
    "Indicate whether you want the early or late shift.",
    "Apply online at example.org/jobs.",
    "All others have to submit one.",
  ]) {
    assert.equal(advertDocuments("Cover letter optional. We provide training\n• " + restriction).packets, "review", restriction);
  }
  assert.equal(advertDocuments("Do not send\n• a CV and covering letter.").packets, "review");
  for (const divider of [": ", "\n", "\n\n", " — ", "\n• ", " "]) {
    for (const demand of ["A portfolio is compulsory.", "State your notice period.", "Return the signed form.", "Describe how you fit this role."]) {
      const text = "A cover letter is optional. We provide training" + divider + demand;
      assert.equal(advertDocuments(text).packets, "review", text);
      assert.deepEqual(advertDocuments(advertWords(text)), advertDocuments(text), text);
    }
  }
  assert.equal(advertDocuments("Send a CV and cover letter\n• only if you are external.").packets, "review");
  assert.equal(advertDocuments("Experience using email is essential. No cover letters.").packets, "cv");
});

test("a writing rule applies even in a separate sentence with no document name", () => {
  for (const rule of [
    "You must write it unaided.", "All wording must be your own.", "No help from third parties is permitted.",
    "Only original work by the applicant is permitted.", "Machine-generated applications will be rejected.",
    "If you use A.I. in your application you must tell us.", "Do not use LLMs.", "Do not use Chat GPT.",
  ]) {
    const text = "Upload your CV. " + rule;
    const plan = advertDocuments(text);
    assert.equal(plan.packets === "review" && plan.reason, "authorship", rule);
    assert.ok(documentPassages(text, plan).some(({ start, end }) => text.slice(start, end) === rule), rule);
  }
  for (const tool of ["GenAI", "ChatGPT", "large language models", "automated tools"]) {
    const notice = "We do not use " + tool + " to shortlist applicants.";
    assert.equal(advertDocuments(notice).packets, "either", notice);
    const plan = advertDocuments(notice + " Do not use " + tool + " when applying.");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", tool);
  }
});

test("wrapped abbreviations retain their object and original evidence", () => {
  for (const name of ["C. V.", "C V", "c.v", "c.\nv."]) {
    const text = "Open to all. A " + name + " will not be accepted.";
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "review", name);
    assert.deepEqual(documentPassages(text, plan), [{ start: 13, end: text.length }]);
  }
});

test("a disclosure or penalty for using a writing tool stops drafting, including a follow-up about it", () => {
  for (const rule of [
    "Tell us if you have used a writing assistant.",
    "Applications generated by a language model will be withdrawn.",
    "Using Copilot or Gemini to draft your letter is against our policy.",
    "If you used AI, say which tool and what for.",
    "We use AI to assess applications. You must not use it to prepare yours.",
    "Please acknowledge any use of artificial intelligence.",
    "We reject CVs written on your behalf.",
    "Please resist the temptation to get a bot to draft the latter.",
    "We ask you to steer clear of generative tools when applying.",
    "If you used an LLM when drafting either document, include your prompts.",
    "I confirm I wrote this application myself and received no help.",
    "We accept AI assistance with formatting alone. The application text must be yours.",
    "Confirm none of the material submitted was produced on your behalf.",
  ]) {
    const policy = advertDocuments("Apply with a CV. " + rule);
    assert.equal(policy.packets === "review" && policy.reason, "authorship", rule);
  }
  for (const context of [
    "We do not use AI to sift CVs or covering letters.",
    "Our recruitment team uses artificial intelligence to assess applications.",
    "You won't be allowed to use AI during the practical assessment.",
    "We don't use generative AI when shortlisting.",
    "We use an automated tool to remove contact details before the panel see your CV.",
    "Our editorial policy prohibits the use of AI to write news stories.",
    "You'll help adults write CVs in their own words.",
    "If invited to interview, you'll prepare a short presentation without the aid of AI.",
    "You are welcome to use a writing assistant when preparing your application.",
  ]) {
    assert.equal(advertDocuments(context + " Please send your CV.").packets, "either", context);
    const plan = advertDocuments(context.slice(0, -1) + " and do not use AI to prepare your CV.");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", context);
  }
});

test("an authorship restriction takes priority even beside a qualification or an interview rule", () => {
  for (const sentence of [
    "No prior experience required but AI-generated answers are not permitted.",
    "Use of AI will invalidate your application.",
    "AI can introduce errors so cannot be used to prepare a CV.",
    "Do not use AI when applying or during the interview.",
    "Do not use AI during the interview or when drafting your message.",
    "Do not use AI during the test or for any written materials.",
    "During the interview you will meet the team\nNo AI assistance.",
    "AI-generated answers are prohibited\nDuring the interview we'll ask about your work.",
    "I confirm that this response is my own work.",
    "Work must be your own.",
    "No third-party assistance with your application is permitted.",
    "All answers must be the applicant’s own work.",
    "Your cover letter must be drafted entirely by you.",
    "You must write your application yourself.",
    "Candidates may use AI for research but must do the writing themselves.",
    "Do not have a friend or relative rewrite any of your answers.",
    "We won't accept applications prepared by an agency on your behalf.",
    "Nobody else may compose your covering letter for you.",
    "The application must be completed by the applicants themselves.",
    "You must be the person who writes the application.",
    "I confirm that the text is entirely my own.",
    "We do not accept material created on your behalf.",
    "Any use of generative AI needs to be flagged.",
    "If a tool was used to generate your answers, tell us.",
  ]) {
    const plan = advertDocuments("Send a CV. " + sentence);
    assert.equal(plan.packets === "review" && plan.reason, "authorship", sentence);
  }
  for (const sentence of [
    "Experience with AI is not essential.", "No prior experience in AI required.",
    "Do not use AI during the interview.", "During the interview, do not use AI.",
    "The interview will include a written exercise which must be completed without outside help.",
  ]) {
    assert.equal(advertDocuments("Send a CV. " + sentence).packets, "either", sentence);
  }
});

test("employer screening and work requirements do not say who may draft a CV", () => {
  for (const notice of [
    "We do not use AI to screen candidates",
    "Our editors do not use AI to assess submissions",
    "We use AI to help sort incoming applications by department",
    "AI is not used to make hiring decisions",
    "Applications are reviewed by people, not AI",
    "You must be able to work without assistance",
    "We may use artificial intelligence (AI) tools to support parts of the hiring process, such as reviewing applications",
    "We may use artificial intelligence (AI) tools to support parts of the hiring process, such as reviewing applications, analyzing resumes, or assessing responses",
    "No decisions about you will be made solely through automated processing",
  ]) {
    assert.equal(advertDocuments(notice).packets, "either", notice);
    for (const separator of [". ", ", but ", "\n• "]) {
      const plan = advertDocuments(notice + separator + "do not use AI to apply.");
      assert.equal(plan.packets === "review" && plan.reason, "authorship");
    }
  }
});

test("a qualification, an access enquiry or a date can accompany an ordinary request", () => {
  const request = "Please upload your CV and a covering letter by 15 August.";
  for (const context of [
    "Experience converting Word files to PDF is essential.",
    "Availability: You must be available every other Friday.",
    "You will also explain how to use our booking system.",
    "You should be able to debug automated tests without relying on an AI assistant.",
    "If you need this advert in large print, email access@example.test.",
    "At interview we will ask you to explain how you handled a complaint.",
    "After a conditional offer we will ask for contact details for two referees.",
    "We will contact your referees only after an offer.",
    "Enhanced rates apply on bank holidays.",
    "You will manage the messages we send to our customers.",
    "If invited to interview, be ready to explain how you meet our criteria.",
    "If we make you an offer, we will ask for two referees.",
  ]) {
    assert.equal(advertDocuments(context + " " + request).packets, "both", context);
    for (const extra of ["AI-generated applications will be rejected", "Attach your qualifications", "Your CV must be in PDF format"]) {
      const held = advertDocuments(context.slice(0, -1) + "\n" + extra + ". " + request);
      assert.equal(held.packets, "review", extra);
      if (extra.startsWith("AI")) assert.equal(held.reason, "authorship");
    }
  }
  assert.equal(advertDocuments("Applying for this post\nThe documents we require are a CV and cover letter.").packets, "both");
  for (const extra of ["via our website", "in a single file", "unless you are internal", "to hr@example.test"]) {
    assert.equal(advertDocuments(request.slice(0, -1) + " " + extra).packets, "review", extra);
  }
});

test("a qualification cannot waive an instruction after a flattened heading", () => {
  for (const separator of ["\n", " "]) {
    for (const [description, reason] of [
      ["Experience in Node", "authorship"],
      ["Ability to test software", "authorship"],
      ["Experience with databases", "format"],
    ]) {
      const rule = reason === "authorship" ? "Write without using AI." : "PDF format.";
      const plan = advertDocuments(description + separator + rule);
      assert.equal(plan.packets, "review");
      assert.equal(plan.reason, reason);
    }
  }
});

test("privacy and careers advice carry no authority over a separate request", () => {
  const footer = "Your personal data may include information contained in your CV and covering letter.";
  assert.equal(advertDocuments(footer).packets, "either");
  assert.equal(advertDocuments(footer, true).packets, "review");
  assert.equal(advertDocuments(footer + " Please attach a covering letter.").packets, "both");
  assert.equal(advertDocuments("We offer CV advice. No cover letters.").packets, "cv");
  assert.equal(advertDocuments("We offer CV advice but require a writing sample.").packets, "review");
});

test("conditions on the application survive separate sentences and either order", () => {
  for (const instruction of [
    "Before applying, you must telephone the scheme manager.", "Tick the shifts you can cover before applying.",
    "Written applications to The Manager.", "Text 'JOB' to 12345.",
    "To apply, text JOB to 12345.", "Please send written applications to The Manager.",
    "Only hard copies will be accepted.", "You must use our template.", "Do not identify yourself in your answers.",
    "Leave your home address off it.", "All personal information must be removed.", "You must sign it.",
    "Start with your salary expectations.", "Quote ADM/34.", "Provide a written example against each criterion.",
  ]) {
    for (const text of [instruction + " Send a CV.", "Attach a cover letter. " + instruction]) {
      assert.equal(advertDocuments(text).packets, "review", text);
    }
  }
  for (const extra of ["We will ask for your salary expectations at interview.", "Please bring two references to your interview.",
    "You will send text messages to 500 customers a week.", "Respond to written applications to the council.",
    "We anonymise all CVs before sending them to our selection panel.", "The selection panel will print your CV on A4 paper."]) {
    assert.equal(advertDocuments("Please send your CV. " + extra).packets, "either", extra);
    assert.equal(advertDocuments(extra.slice(0, -1) + "\nPlease attach a photograph.").packets, "review", extra);
  }
});

test("a writing request can acquire mandatory content in the next sentence", () => {
  for (const detail of [
    "In the letter, give us your salary expectations.",
    "In the letter put your earliest start date.",
    "It needs to explain why you want this role.",
    "Mention the team you would prefer in it.",
    "Your notice period must be stated.",
    "Address each of the essential criteria.",
  ]) {
    const plan = advertDocuments("Forward a CV and cover letter. " + detail);
    assert.equal(plan.packets, "review", detail);
    assert.equal(plan.requested, true, detail);
  }
});

test("applicant declarations and extra questions require a person", () => {
  for (const detail of [
    "Please disclose any conflicts of interest.",
    "Applicants must contact us to apply.",
    "We help customers with their records. Use the application form on our system.",
    "By applying you agree to our terms and confirm you have read our privacy policy.",
    "Stage one is a set of application questions.",
    "When you submit, you confirm that you understand the attendance requirements.",
  ]) assert.equal(advertDocuments(detail).packets, "review", detail);
});

test("a document list cannot complete a separate declaration for the applicant", () => {
  for (const detail of [
    "Please sign the declaration.", "Initial each page.", "Date and sign our consent form.",
    "Please tick the consent box.", "I certify that these details are true.",
    "Applicants must agree to our terms.", "Your signature is required.",
    "You will sign a declaration.", "The form has to be signed.",
    "Applications will be excluded if unsigned.",
  ]) {
    const plan = advertDocuments("Send a CV. Nothing else. " + detail);
    assert.equal(plan.packets, "review", detail);
    assert.equal(plan.letterRefused, true, detail);
  }
  for (const text of [
    "You will sign for deliveries.", "Your duties include obtaining consent from patients.",
    "At interview, you will be asked to sign the declaration.",
    "Successful candidates will sign a declaration when they start work.",
    "We'll arrange an initial telephone conversation to discuss your salary expectations.",
    "The job involves opening files and arranging appointments for clients to sign.",
  ]) {
    assert.equal(advertDocuments(text + " Please send your CV.").packets, "either", text);
    assert.equal(advertDocuments(text + " Please sign the declaration.").packets, "review", text);
  }
});

test("a proposal is a separate response even without a length limit", () => {
  for (const request of ["We need a short proposal.", "Upload your CV and include a workshop proposal."]) {
    const limit = "Keep the proposal to one side of A4.";
    assert.equal(advertDocuments(request).packets, "review");
    const advert = request + " " + limit;
    const plan = advertDocuments(advert);
    assert.equal(plan.requested, false);
    assert.deepEqual(documentPassages(advert, plan).map(p => advert.slice(p.start, p.end)), [request, limit]);
  }
  assert.equal(advertDocuments("You will prepare proposals for clients. Send your CV.").packets, "either");
});

test("limited editing permission and third-party authorship restrictions block bulk writing", () => {
  for (const detail of [
    "We allow applicants to use AI tools for spelling and grammar checks only.",
    "No one else may check or edit your letter before you send it.",
    "We won't consider CVs put together by a professional CV writing service.",
    "We do not accept material written by third parties.",
  ]) {
    const plan = advertDocuments("Attach a CV and a cover letter. " + detail);
    assert.deepEqual(plan, { requested: true, letterRefused: false, packets: "review", reason: "authorship" }, detail);
  }
});

test("blank lines inside a document name or under a heading cannot erase an instruction", () => {
  for (const text of [
    "No cover message.",
    "Cover note required.",
    "How to apply: Send your CV and covering letter.",
    "How to apply: CV only.",
    "Send a statement of interest.",
    "No letter of application.",
    "Do not attach a covering letter.",
    "Upload your C.V. and cover letter using the button below.",
  ]) {
    for (const sep of ["\n\n", "\r\n\r\n", "\n • "]) {
      for (const match of text.matchAll(/ /g)) {
        assert.deepEqual(advertDocuments(text.slice(0, match.index) + sep + text.slice(match.index + 1)),
          advertDocuments(text), text + " at " + match.index);
      }
    }
  }
});

test("directions to the current form can frame a request but cannot change its object", () => {
  for (const [object, expected] of [
    ["a CV", "either"], ["a CV only", "cv"], ["a CV and a covering letter", "both"],
    ["a CV or a covering letter", "review"], ["a CV and a portfolio", "review"],
    ["a CV and letter explaining your interest", "review"], ["a CV if shortlisted", "review"],
  ]) {
    for (const text of [
      "To apply, click Apply now and send " + object + ".",
      "When you apply, please upload " + object + ".",
      "Use the Apply button below to submit " + object + ".",
      "To be considered for this role, provide " + object + " via this site by noon on Monday.",
      "Please attach " + object + " through this advert.",
      "For consideration, upload " + object + " by clicking Apply.",
    ]) assert.equal(advertDocuments(text).packets, expected, text);
  }
  for (const route of ["via the employer’s website", "to our HR team", "through the portal", "using the form in the pack",
    "via our careers site", "via this site and post a copy", "through this page if you work here", "via Apply as a single file"]) {
    assert.equal(advertDocuments("Please upload a CV and cover letter " + route).packets, "review", route);
  }
});

test("the same pair can follow an instruction to apply, upload or enclose", () => {
  for (const phrase of [
    "Click apply with your CV and covering letter.",
    "Please apply online, enclosing a CV and a covering letter.",
    "Use this job board to share your CV and covering letter.",
    "Send your CV and a covering letter through this site to be considered.",
    "Please submit both of the following when you apply online – your CV and covering letter.",
  ]) {
    assert.equal(advertDocuments(phrase).packets, "both", phrase);
    for (const tail of ["if shortlisted", "to head office", "as a single file", "and proof of address"]) {
      assert.equal(advertDocuments(phrase.slice(0, -1) + " " + tail).packets, "review", phrase + " / " + tail);
    }
  }
  for (const text of [
    "You can apply online with your CV.", "Click the apply button to share your CV with us.",
    "If you're interested, submit a CV.", "All applications through this site please.",
  ]) assert.equal(advertDocuments(text).packets, "either", text);
  assert.equal(advertDocuments("Use the employer's job board to send your CV.").packets, "review");
});

test("exclusive wording can constrain the number of files or specify which one is wanted", () => {
  for (const text of [
    "Applications are by CV only.", "Send in your CV, please, and nothing else.",
    "Please submit one document only, your CV.", "Applications with a covering letter will be declined.",
  ]) assert.equal(advertDocuments(text).packets, "cv", text);
  for (const text of [
    "Please submit one document only.", "Please upload one document only, your CV and covering letter.",
    "Applications are by CV only for internal applicants.",
  ]) assert.equal(advertDocuments(text).packets, "review", text);
  const declined = advertDocuments("Applications without a cover letter will be declined.");
  assert.equal(declined.packets, "both");
});

test("the tracker distinguishes explicit bans for this role from a restriction on other roles", () => {
  for (const [text, refused] of [
    ["Our client has asked that we forward CVs without covering letters.", true],
    ["We do not accept cover letters for temporary roles, including this one.", true],
    ["We do not accept cover letters for temporary roles.", false],
    ["No cover note please, at the client's request.", true],
    ["Please send yours here and leave the covering letter box empty.", true],
    ["Please don't send a covering letter or any other attachments.", true],
    ["Send a CV for the evening vacancy and leave out the covering letter.", true],
    ["Use the statement section of the form and don't send a separate covering letter.", true],
    ["Don't send a separate covering letter. Combine it with the CV.", false],
  ] as const) {
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "review", text);
    assert.equal(plan.letterRefused, refused, text);
    if (refused) assert.equal(plan.requested, false, text);
  }
});

test("the subject can be the team, the applicant or the application", () => {
  const personal = advertDocuments("Nobody else may compose your covering letter. Please attach that letter with your CV.");
  assert.deepEqual(personal, { requested: true, letterRefused: false, packets: "review", reason: "authorship" });
  for (const [s, expected] of [
    ["Apply here with a CV and add a covering letter if you like.", "either"],
    ["We also require a covering letter for this post.", "both"],
    ["Applications need to include a CV.", "either"],
    ["We ask all applicants to send us a letter of application and a CV.", "both"],
    ["We ask returning applicants to send a CV and a letter of application.", "review"],
    ["We ask you not to send a covering letter with your CV.", "cv"],
    ["To keep shortlisting consistent, we do not accept cover letters.", "cv"],
    ["You're welcome to include a little covering note if you like.", "either"],
    ["We don't accept covering letters for these vacancies.", "cv"],
    ["We don't accept covering letters for vacancies in our other offices.", "review"],
    ["Submit your CV to apply and please do not send a cover letter.", "cv"],
    ["Upload your CV to apply for the post.", "either"],
    ["It's fine to submit a covering letter if the site asks for one.", "either"],
    ["The covering letter field is optional.", "either"],
    ["You're welcome to include a cover letter if you like.", "either"],
    ["You're welcome to include a cover letter if you like, provided it's handwritten.", "review"],
    ["We're happy to receive a covering letter with it if you wish.", "either"],
  ]) {
    const plan = advertDocuments(s);
    assert.equal(plan.packets, expected, s);
    if (expected !== "review") assert.equal(plan.requested, expected === "both", s);
  }
});

test("voluntary correspondence and callback offers do not hide mandatory work", () => {
  for (const text of [
    "There’s no obligation to send a covering letter.",
    "If you’d like to include a cover note, there’s space for one.",
    "A CV is all we need, though you’re welcome to send a cover letter if you wish.",
    "Send your CV over, with or without a covering letter.",
    "A letter of application isn’t essential, but we’re happy to read one.",
    "Apply here with a CV to arrange a chat with our team.",
    "Interested? Hit Apply and send over your CV.",
    "We need a CV from everyone who applies.",
    "Send us your CV if you're interested.",
    "Apply via the link below with a CV and one of our consultants will be in touch.",
    "There's no need for a cover letter, though we're happy to read one.",
    "Apply today with your CV for a call back from the transport manager.",
    "A CV is enough to get the conversation started.",
    "Upload your CV and we'll call you.",
    "Duties include typing referral letters and organising appointments.",
    "No speculative CVs from recruitment agencies, please.",
  ]) {
    assert.equal(advertDocuments(text).packets, "either", text);
    const extended = text.slice(0, -1) + " and please attach two references.";
    assert.equal(advertDocuments(extended).packets, "review", extended);
  }
  for (const task of [
    "To arrange a chat call our team before applying.",
    "A cover letter isn't essential, but you must explain why in the box below.",
    "A CV is all we need for the interview. Complete the separate form first.",
    "Send us your CV so we can check your references and also give your salary expectations.",
  ]) assert.equal(advertDocuments(task).packets, "review", task);
});

test("an invitation, a refusal and a reminder have different effects on a named letter", () => {
  for (const [text, expected] of [
    ["If you wish, you can include a cover letter.", "either"],
    ["A covering letter is welcome.", "either"],
    ["You may leave the covering letter blank.", "either"],
    ["Cover letter not needed.", "either"],
    ["Submit a CV and leave the covering letter section empty.", "cv"],
    ["Please omit the covering letter.", "cv"],
    ["Only a CV will be accepted.", "cv"],
    ["Only CVs are accepted.", "cv"],
    ["Leave the cover letter field blank.", "cv"],
    ["The only document we accept is your CV.", "cv"],
    ["Cover letters must be omitted from all applications.", "cv"],
    ["No covering letters will be accepted.", "cv"],
    ["Please send a CV but do not attach a cover letter or covering note.", "cv"],
    ["We need your CV and ask that you don’t send us a covering letter.", "cv"],
    ["CV only, please omit the covering letter.", "cv"],
    ["We would like your CV and a covering letter.", "both"],
    ["A cover letter is essential and must accompany your CV.", "both"],
    ["CVs that are accompanied by a covering letter will be rejected.", "cv"],
    ["You’re welcome to attach a cover letter if you wish.", "either"],
    ["You’re welcome to attach a cover letter if you meet the criteria.", "review"],
    ["Leave the cover letter box empty, even if the website suggests adding a letter.", "cv"],
    ["Leave the cover letter box empty if you are returning to work.", "review"],
    ["There is no need for a cover letter.", "either"],
    ["CVs with or without a covering letter are accepted.", "either"],
    ["No covering letters will be accepted by email.", "review"],
    ["Cover letters must be omitted from internal applications.", "review"],
    ["Don't forget to attach your covering letter.", "both"],
    ["A CV accompanied by a covering letter is required.", "both"],
    ["You may include a covering letter unless you are returning to work.", "review"],
    ["Only a CV will be accepted for internal applicants.", "review"],
    ["Please omit your salary in the cover letter.", "review"],
  ]) {
    const plan = advertDocuments(text);
    assert.equal(plan.packets, expected, text);
    if (expected !== "review") assert.equal(plan.requested, expected === "both", text);
  }
});

test("later checks and acknowledgements end before any separate task", () => {
  for (const text of [
    "If shortlisted, you will be asked to bring proof of ID at interview.",
    "We may ask successful candidates to complete a medical questionnaire before starting work.",
    "Successful applicants must bring proof of identity to their appointment with HR.",
    "Submit your CV through this site and you'll receive an acknowledgement by email.",
  ]) {
    assert.equal(advertDocuments(text).packets, "either", text);
    for (const join of [". ", "\n", " and "]) {
      const combined = text.slice(0, -1) + join + "please send two references when applying.";
      assert.equal(advertDocuments(combined).packets, "review", combined);
    }
  }
});

test("an ordinary first instruction cannot mask a second task or a different delivery route", () => {
  for (const demand of [
    "We need two examples of work you have done.",
    "When you apply, say how you will get to both locations.",
    "Your written permission to pass on your details must come with it.",
    "Contact details of two referees must accompany these.",
    "Use the attached template.",
    "Put CS4 next to your name.",
    "Start yours with a description of your last project.",
    "Both need to go straight to jobs@office.example.",
    "Drop it into our shop by Friday.",
    "To put yourself forward, go to careers.office.example and select vacancy 012.",
    "You must also register on our recruitment app.",
    "We need written confirmation of your right to work at the point of applying.",
    "A copy of your licence must come in with it.",
  ]) {
    for (const base of ["Send your CV.", "CV only.", "A cover letter is optional.", "Apply with your CV and cover letter."]) {
      assert.equal(advertDocuments(base + " " + demand).packets, "review", demand);
    }
  }
  for (const enquiry of [
    "Email the team if you have any questions.",
    "For an informal discussion contact jobs@office.example.",
    "Call the shop for more information.",
    "You will be asked to show your driving licence at interview.",
  ]) assert.equal(advertDocuments("Please attach a CV. " + enquiry).packets, "either", enquiry);
});

test("a benefits list cannot transfer or hide conditions on application documents", () => {
  const heading = "About the role\n• Full training\n• Flexible hours\n• ";
  for (const instruction of ["Send your CV.", "A cover letter is optional.", "Applications without a cover letter will be rejected."]) {
    assert.deepEqual(advertDocuments(heading + instruction), advertDocuments(instruction));
  }
  for (const restriction of ["For new starters only", "To apply, include a sample", "Only if requested", "Do not send", "For a guaranteed interview"]) {
    assert.equal(advertDocuments(heading + restriction + "\n• Submit your CV and a cover letter.").packets, "review", restriction);
  }
});

test("a prompt to write in the form stays visible without authorising a standard letter", () => {
  for (const text of [
    "Use your personal statement (in no more than 300 words) to outline your experience.",
    "Please fill in the supporting statement section of the application.",
    "In your covering letter please detail your work with customers.",
    "If you want to join us, please attach and submit a CV and covering letter explaining why.",
    "Extra pension payments are optional\nHow to apply: please send us a CV and letter of application detailing your skills.",
  ]) {
    const plan = advertDocuments(text);
    assert.ok(plan.requested && plan.packets === "review", text);
  }
  for (const text of [
    "If you choose to include a cover letter, please explain your interest.",
    "You may use the supporting statement section if you wish.",
    "Please do not use a personal statement to tell us your availability.",
  ]) assert.equal(advertDocuments(text).requested, false, text);
});

test("warnings point back to the original wording, including both sides of a conflict", () => {
  const request = "Please upload a résumé and a COVERING letter.";
  const restriction = "Don’t send a cover letter!";
  const detail = "In the letter, give us your preferred location.";
  const statement = "Use the supporting statement section on the form to explain how you meet the criteria.";
  const route = "Email your application to the team.";
  const intro = "Pay from £13.50 an hour.  \n\n";
  for (const [text, expected] of [
    [intro + request + "\r\n" + detail, [detail]],
    [intro + restriction + " " + request, [restriction, request]],
    [intro + statement + "\n" + route, [statement, route]],
    [intro + restriction + " " + statement, [restriction, statement]],
    [intro + request, []],
    [intro, []],
  ] as const) {
    const spans = documentPassages(text, advertDocuments(text, true));
    assert.deepEqual(spans.map(({ start, end }) => text.slice(start, end)), expected);
  }
});
