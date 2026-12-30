import assert from "node:assert/strict";
import { test } from "node:test";
import { advertDocuments, chooseDocuments, documentPassages } from "../../src/lib/matching/documents";
import { advertWords } from "../../src/lib/text";
import { advertPairs } from "../fixtures/advert-pairs";

test("the original paired examples separate employer restrictions from ordinary wording", () => {
  for (const { text, original, expected } of advertPairs()) {
    if (!original) continue;
    const plan = advertDocuments(text);
    if (expected === "authorship") assert.equal(plan.packets === "review" && plan.reason, expected, text);
    else assert.equal(plan.packets, expected, text);
  }
});

function check(text: string, packets: "either" | "both" | "cv" | "review") {
  const plan = advertDocuments(text);
  assert.equal(plan.packets, packets, text);
  if (plan.packets === "review") {
    for (const field of ["absent", "optional", "required"] as const) {
      assert.equal(chooseDocuments(plan, field), "review", text);
    }
    assert.ok(documentPassages(text, plan).length, text);
  } else {
    assert.equal(plan.letterRefused, packets === "cv", text);
    assert.equal(plan.requested, packets === "both", text);
  }
  return plan;
}

test("workplace objects and recipients do not turn a capability into an application response", () => {
  for (const [work, instruction] of [
    ["You must be able to explain how direct debits work to residents", "Show in your application how you would explain direct debits"],
    ["You explain your reasoning and review the alternatives", "You explain your reasoning in a written statement"],
    ["Answer the questions clients ask about invoices", "Answer our questions"],
    ["You will also provide practical advice to visitors", "You will also provide a portfolio"],
    ["You must review evidence of risk and alert colleagues", "You must provide evidence of your qualifications"],
    ["You should have experience building cloud applications", "You must quote the application code"],
    ["Experience managing a portfolio of customer accounts is essential", "We want to see your portfolio"],
    ["Excellent attention to detail • You have a methodical approach", "Detail your experience of customer service"],
  ]) {
    const head = "Please submit your CV and cover letter. ";
    check(head + work, "both");
    check(head + instruction, "review");
    for (const extra of [instruction, "Include an introduction", "Name two referees", "Do not use AI"]) {
      for (const parts of [[work, extra], [extra, work]]) {
        const text = head + parts.join("\n• ");
        const plan = check(text, "review");
        if (extra.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
        assert.deepEqual(plan, advertDocuments(advertWords(text)), text);
      }
    }
  }
});

test("a new instruction can interrupt a work predicate on a flattened page", () => {
  for (const instruction of ["Tick both acknowledgements", "A reference is required", "Submit a short answer"]) {
    const text = "You must be able to • " + instruction + " • debug applications in production.";
    check(text, "review");
  }
});

test("an explicit status belongs to its own row, in either order", () => {
  for (const separator of [" | ", " / "]) {
    for (const cv of ["Upload: CV", "Résumé (required)", "Curriculum vitae: mandatory"]) {
      for (const [letter, packets] of [
        ["Cover letter: optional", "either"],
        ["Leave the covering letter box blank", "cv"],
        ["Covering letters are prohibited", "cv"],
        ["Cover letter (required)", "both"],
      ] as const) {
        for (const rows of [[cv, letter], [letter, cv]]) {
          const form = rows.join(separator);
          check(form, packets);
          check([form, "Deadline: Friday 5pm"].join(separator), packets);
          for (const extra of ["Portfolio", "Deadline: 4pm by email", "If invited", "Include a reference"]) {
            check([form, extra].join(separator), "review");
          }
        }
      }
    }
    for (const cells of [["CV", "Cover letter"], ["CV: optional", "Covering letter: required"],
      ["CV (required)", "CV (required)"], ["Only internal applicants", "CV", "Cover letter: optional"]]) {
      check(cells.join(separator), "review");
    }
  }
});

test("a follow-up can qualify who may write, even after permission or a neutral heading", () => {
  for (const [intro, restrictions] of [
    ["Use of AI.", ["Not permitted.", "Strictly forbidden.", "No.", "Not allowed for drafting."]],
    ["AI tools are fine for research.", ["They must never be used for writing.", "Their use is banned in applications.",
      "Except to write the answers.", "Do not use them for your CV.", "Please declare any use of these tools."]],
    ["You may use AI to draft your application.", ["But only with our approval.", "You must disclose it.", "You must say so."]],
    ["No AI in interviews.", ["Same applies to written applications.", "This restriction applies at all stages."]],
  ] as const) {
    check(intro, "either");
    for (const rule of restrictions) {
      const text = "📋 Details.\r\n" + intro + "\n  " + rule;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [intro, rule], text);
    }
  }
  check("We develop AI tools. No weekend working.", "either");
  check("We develop AI tools. You will build mobile applications and perform testing.", "either");
});

test("a folded permission keeps independent job facts separate from any limits on drafting", () => {
  for (const permission of [
    "You may use AI to draft your CV",
    "We permit the use of AI when writing your application",
    "You may have another person write your application for you",
  ]) {
    for (const fact of ["We offer flexible shifts", "Training is available to all staff", "We will review each application"]) {
      for (const line of [permission + " • " + fact, fact + "\n" + permission]) {
        check(line, "either");
        check("Please send your CV and cover letter. " + line, "both");
        check(line + ". Please send your CV only.", "cv");
        for (const restriction of ["If you do, say so.", "Only with prior approval.", "Provided that you name the model."]) {
          const text = line + ". One condition. " + restriction;
          const plan = check(text, "review");
          assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
          assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [line + ".", restriction], text);
        }
      }
    }
  }
  for (const rule of [
    "We must agree before you use AI.",
    "If you use an AI assistant you will need our consent.",
    "You must seek permission before using AI.",
    "AI-assisted drafting requires permission from the panel.",
    "AI users must tell the panel.",
    "AI use is confined to checking spelling.",
    "You can get help reading the advert but not completing your application.",
  ]) {
    const rest = "The role is permanent. Salary depends on experience. We offer flexible shifts • You may use AI to draft your CV.";
    for (const text of [rule, rule + " " + rest, rest + " " + rule]) {
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.ok(documentPassages(text, plan).some(p => text.slice(p.start, p.end) === rule), text);
    }
  }
});

test("an independent upload, answer or route after a permission pauses the form for the right reason", () => {
  const line = "You may use AI to draft your CV • We offer a competitive salary";
  for (const [request, reason] of [
    ["Please attach your portfolio", "unclear"],
    ["Please provide two references", "unclear"],
    ["Email your application to jobs@example.test", "delivery"],
    ["You must declare any conflicts of interest", "response"],
    ["Upload your CV in PDF format", "format"],
  ]) {
    for (const join of [". ", " • ", "\n"]) {
      const text = line + join + request;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, reason, text);
      assert.ok(documentPassages(text, plan).some(p => text.slice(p.start, p.end).includes(request)), text);
    }
  }
  for (const change of ["Only with written permission", "You must declare it", "Keep a copy of every AI prompt used"]) {
    const plan = check(line + " • " + change, "review");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", change);
  }
});

test("a drafting permission must account for the writer, the purpose and every condition", () => {
  for (const permission of [
    "Applicants may use generative AI to write their applications.",
    "We permit the use of AI for drafting and proofreading a CV.",
    "Your application may be prepared with the aid of a writing assistant.",
    "Cover letters drafted using a language model are welcome.",
    "AI may be used to help you write your application.",
    "You may have someone else draft your CV for you.",
  ]) {
    check(permission, "either");
    for (const suffix of [" You must mention this.", " Please disclose it.", " But only with our approval."]) {
      const text = permission + suffix;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [permission, suffix.trim()], text);
    }
  }
  for (const restriction of [
    "You may use AI if you check each statement yourself.",
    "You may use generative AI to write your application provided that you name the tool.",
    "You may not have someone else draft your application for you.",
    "Only humans may draft the response.", "You must declare all tools used.",
    "Be upfront about any use of AI.", "No AI-generated text.", "The use of AI automatically disqualifies you.",
  ]) {
    // Treat any single wrap in the instruction as whitespace, including
    // when the board renders it as two separate bullet points.
    for (const gap of restriction.matchAll(/ /g)) {
      const text = restriction.slice(0, gap.index) + "\n• " + restriction.slice(gap.index + 1);
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(plan, advertDocuments(advertWords(text)), text);
    }
  }
});

test("the employer's use of a tool and rules for staff do not cover the candidate's submission", () => {
  for (const notice of [
    "We do not use AI to assess candidates’ applications.",
    "We aim to be transparent about how we use AI.",
    "We ask staff not to use AI for client CVs.",
    "AI tools must not be used to generate case notes in this job.",
    "We require all interview exercises to be written without help from other people or AI.",
    "You'll work with AI. We are the missing link between AI tools and the people expected to use them.",
    "We expect consistent application of our writing and editorial standards.",
    "You will run campaigns yourself and write engaging copy.",
    "Daily use of AI tools, with the ability to explain why a process works.",
  ]) {
    check(notice + " Send your CV.", "either");
    const plan = check(notice + " You must not use AI to write your application.", "review");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", notice);
  }
  for (const text of [
    "You can use AI. Missing information on how you use it will disqualify you.",
    "Software applications are part of your job. Write your application yourself.",
    "You must be able to explain why you used AI in your application.",
  ]) {
    const rule = check(text, "review");
    assert.equal(rule.packets === "review" && rule.reason, "authorship", text);
  }
});

test("a fact about the employer can supply the subject of a later restriction", () => {
  for (const background of [
    "Candidates are shortlisted by our team, not by AI.",
    "We will not use an AI algorithm to review CVs.",
    "We will never use AI to decide whether to interview you.",
    "We are not seeking an AI expert.",
    "We’re a software company, not an AI agency.",
    "Prior knowledge of AI isn't required.",
  ]) {
    check(background, "either");
    const rule = "Do not use it.";
    const text = background + " This is a permanent role. " + rule;
    const plan = check(text, "review");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    const excerpts = documentPassages(text, plan).map(({ start, end }) => text.slice(start, end).trim());
    assert.deepEqual(excerpts, [background, rule], text);
  }
});

test("an explicit route or a choice between uploads survives an ordinary document instruction", () => {
  for (const task of [
    "Web applications are not accepted.", "You must quote the application code.",
    "Use the link below.", "Choose one when applying for this role.",
  ]) check("Send your CV and cover letter. " + task, "review");
  check("Click the Apply button. Send your CV and cover letter.", "both");
  check("Please upload a CV / upload a covering letter.", "review");
  check("Upload a CV | Cover letter: optional • Please use the link below.", "review");
  check("Experience of developing web applications is required. Send your CV.", "either");
});

const contrasts = [
  ["We will remove personal details from your CV before shortlisting.", "Remove personal details from your CV before applying."],
  ["We convert your CV to PDF.", "You must convert your CV to PDF."],
  ["Our team does not use AI to screen applications.", "You must not use AI to write your application."],
  ["If you need adjustments, please contact us.", "Contact us to request an application pack."],
  ["As a careers adviser, help students prepare a CV.", "Help us understand your qualifications in your CV."],
  ["Your duties include obtaining references and screening CVs.", "Your application must include references and a CV."],
  ["You will manage a client portfolio.", "Please attach a client portfolio."],
  ["You will work on mobile applications and video conferencing.", "You must supply a video application."],
  ["Your role involves processing loan applications.", "Your application must describe your past work with clients."],
  ["You will need to work with our team to deliver proposals that meet the client's budget.", "You will need to write a proposal for the panel."],
  ["Role description (PDF, 75 KB).", "Please include the role description (PDF, 75 KB)."],
  ["Job description and person specification.docx (99 KB).", "Download the application form.docx (99 KB)."],
  ["When you join, you will sign a confidentiality agreement.", "Please sign a confidentiality agreement before applying."],
  ["Candidates invited to an interview will receive a separate form to complete.", "You must send the separate form to secure an interview."],
  ["Please bring a paper copy of your CV to the interview.", "Please send your CV before the interview."],
  ["The successful applicant must show HR a registration certificate before starting work.", "The application must include a copy of your registration certificate."],
  ["At the practical assessment you'll work through a written scenario without outside help.", "You must complete the written scenario without outside help."],
  ["Do not use AI at the interview.", "Do not use AI during the interview or to write your application."],
  ["Tell us at interview why you would like to join the night team.", "Tell us in your application why you would like to join the night team."],
  ["If shortlisted, please tell us which branch you prefer.", "When applying, please tell us which branch you prefer."],
  ["Please confirm your earliest possible start date at interview.", "Please confirm your earliest possible start date."],
  ["We require a copy of your AccessNI certificate after a conditional offer.", "We require a copy of your AccessNI certificate before applying."],
  ["A portfolio of work must be brought to interview.", "A portfolio of work must be attached to your application."],
  ["We require a signed consent form for a background check at induction.", "We require a signed consent form for a background check with your CV."],
  ["Tell us about your experience when we meet you.", "Tell us about your experience when applying."],
  ["We anonymise applications for shortlisting.", "You must anonymise your application for shortlisting."],
  ["We don't need two references with your CV when you apply.", "We need two references with your CV when you apply."],
  ["A Word version of the job pack is available.", "A Word version of your CV is required."],
  ["The job description is two pages long.", "Your CV must be two pages long."],
  ["There is no word limit for your cover letter.", "There is a word limit for your cover letter."],
  ["We don’t accept applications from recruiters.", "We don’t accept applications from this website."],
  ["The recruitment team will add a covering note after the closing date.", "Add a covering note with your available start date."],
];

test("changing the person, object or stage can turn a job fact into an application task", () => {
  for (const [information, task] of contrasts) {
    check(information, "either");
    check(task, "review");
    for (const [rule, packets] of [
      ["Apply with a CV.", "either"],
      ["Submit a CV and covering letter.", "both"],
      ["No cover letters.", "cv"],
    ] as const) {
      for (const text of [information + " " + rule, rule + "\n" + information]) check(text, packets);
      for (const text of [task + " " + rule, rule + "\n" + task]) check(text, "review");
    }
  }
});

test("removing the break cannot hide another task or an authorship restriction", () => {
  for (const [information] of contrasts) {
    for (const task of ["Please upload two references.", "Do not use AI.", "You must demonstrate commercial judgement in your application."]) {
      for (const separator of [" • ", "\r\n", " "]) {
        const text = information.slice(0, -1) + separator + task;
        const plan = check(text, "review");
        if (task.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      }
    }
  }
});

test("a task in the middle of a folded duty keeps its own subject and object", () => {
  for (const [before, after] of [
    ["What you'll be doing • Answer the", "questions that matter, continuously."],
    ["Responsibilities • Develop communication", "skills in people returning to paid work."],
  ]) {
    for (const task of [
      "Read the instructions below before applying", "Describe one of your projects",
      "Include a summary of your experience", "Email us your work sample",
      "Your answers must be entirely your own", "Be upfront about any use of AI",
    ]) {
      const text = [before, task, after].join("\n• ");
      const plan = check(text, "review");
      if (/AI|own/.test(task)) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(plan, advertDocuments(advertWords(text)), text);
    }
  }
});

test("a CV waiver is unsafe for a worker that must always send one", () => {
  for (const waiver of ["A CV is optional.", "CVs are entirely voluntary.", "You may omit your CV.", "You can leave out the CV."]) {
    check(waiver, "review");
    for (const combined of ["Applicants must send a cover letter. " + waiver, waiver + " Please attach a cover letter."]) {
      const plan = check(combined, "review");
      assert.ok(plan.requested);
      assert.ok(!plan.letterRefused);
    }
  }
  check("We require a CV and will not consider covering letters.", "cv");
  check("We need a CV but won’t accept a cover letter.", "cv");
  check("You can upload your CV.", "either");
  check("A CV is required, a covering letter is optional.", "either");
});

test("a clear file instruction cannot waive a different route, extra task or page edit", () => {
  const ordinary = "The role involves preparing grant applications and judging entries to competitions.";
  for (const rule of [
    "Entries to this competition must be received through the council's recruitment site.",
    "Submissions for this role can only be made via our careers portal.",
    "Please sign and date it.", "Number every page before submitting.", "Initial each sheet.",
    "Insert the vacancy code in the header.", "Put your candidate ID in the footer.",
    "We ask all applicants for the contact details of two referees when applying.",
    "We ask you for the name of your last employer when applying.",
    "As part of your application, please prepare a short training plan.",
    "Please produce a short budget with your submission.",
  ]) {
    const lead = ordinary + " Please upload a CV and covering letter.";
    check(lead, "both");
    for (const text of [lead + " " + rule, rule + "\n" + lead]) {
      const plan = check(text, "review");
      assert.ok(plan.requested, text);
      assert.ok(documentPassages(text, plan).some(p => text.slice(p.start, p.end) === rule), text);
    }
  }
});

test("declining a statement or declining to ask does not authorise a letter", () => {
  for (const text of [
    "Please do not upload a short personal statement.",
    "Applicants must not supply a statement of interest.",
    "We don't accept supporting statements.",
    "We no longer ask for a cover letter.",
    "We don't request a covering letter.",
  ]) {
    const plan = check(text, "review");
    assert.ok(!plan.letterRefused, text);
  }
  check("We do not require a cover letter.", "either");
  check("We do not accept covering letters.", "cv");
  check("We no longer ask for a photograph.", "either");
  check("We no longer require a personal statement. Please include a CV and cover letter.", "both");
});

test("a decision about an application depends on both the decision and the missing item", () => {
  for (const [instruction, policy] of [
    ["Applications with a cover letter will not go forward for shortlisting.", "cv"],
    ["Applications without a cover letter will not go forward for shortlisting.", "both"],
    ["Applications without a CV will be rejected.", "either"],
    ["Applications with a CV will be rejected.", "review"],
    ["Applications without a CV will be accepted.", "review"],
    ["Applications are only considered with a CV and cover letter.", "both"],
    ["A cover letter isn't required for everyone.", "review"],
    ["We only consider applications if you include a cover letter.", "both"],
    ["The panel expects a covering letter for each application.", "both"],
  ] as const) check(instruction, policy);
  const refusal = "Covering letters will not be read.";
  for (const request of [
    "Unless you include a cover letter, we cannot consider your application.",
    "Only if a covering letter is enclosed will we consider your application.",
  ]) {
    for (const text of [refusal + " " + request, request + " " + refusal]) {
      const plan = check(text, "review");
      assert.equal(plan.letterRefused, true);
      assert.equal(plan.requested, true);
      assert.equal(plan.packets === "review" && plan.reason, "conflict");
    }
  }
});

test("the sender, recipient and purpose of a second document survive coordination", () => {
  for (const [instruction, policy] of [
    ["The hiring panel would like to see your CV and a covering letter.", "both"],
    ["The recruitment team asks everyone to submit a CV and covering letter.", "both"],
    ["We require a CV and expect a covering letter.", "both"],
    ["We need a CV and will not read covering letters.", "cv"],
    ["We need a CV and supply a covering letter.", "review"],
    ["A cover letter is optional on the form but our team requires one.", "both"],
    ["A cover letter is optional on the form but our team will not accept one.", "cv"],
    ["Applicants may choose whether to attach a covering letter.", "either"],
    ["You may attach a covering letter if you think it would help explain a career change.", "review"],
  ] as const) check(instruction, policy);
  for (const item of ["an equal opportunities form", "a letter of recommendation", "a portfolio", "two work samples"]) {
    check("We would like to see " + item + ".", "review");
    check("We'd also like to receive " + item + ".", "review");
  }
  const ban = "No covering letters, thank you.";
  check(ban, "cv");
  for (const more of ["Redact the names of your referees before you apply.", "Additional steps for applying are in the pack."]) {
    const plan = check(ban + " " + more, "review");
    assert.equal(plan.letterRefused, true);
  }
});

test("an ordinal can separate a restriction from its subject without becoming the subject", () => {
  for (const [a, b] of [["1.", "2."], ["1)", "2)"], ["(i)", "(ii)"], ["a.", "b."], ["1.1.", "1.2."], ["", "[2]"], ["", "►"]]) {
    for (const heading of ["", "Please note.", "There is one condition.", "Important:", "Exception:"]) {
      for (const [first, second] of [
        ["A covering letter is required.", "This only applies to internal applicants."],
        ["For internal applicants only.", "A covering letter is required."],
        ["We do not use AI to screen applicants.", "You must not use it either."],
        ["You may use AI to edit your CV.", "Its use is restricted to checking grammar."],
        ["Complete the questionnaire before interview.", "Please do so now."],
      ]) {
        const text = [a, first, heading, b, second].filter(Boolean).join("\r\n");
        const plan = check(text, "review");
        if (first.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
        const spans = documentPassages(text, plan).map(p => text.slice(p.start, p.end));
        for (const part of [first, second]) assert.ok(spans.some(s => s.includes(part)), text);
      }
    }
  }
  check("A cover letter is required. For trainees only.", "review");
  check("A cover letter is required. There is one exception. 1.", "review");
  check("We do not use AI to screen applicants. Staff enjoy free parking. You must not use it either.", "either");
});

test("a list break or a different full stop between initials preserves the original evidence", () => {
  for (const text of [
    "We cannot accept C. • V.", "Do not use A． I．", "Do not use Ａ．▪Ｉ．", "No A. ● I. assistance.",
    "We cannot accept C.\u00a0\u00adV.", "Do not use A.\u00a0\u200bI. at any stage.",
  ]) {
    const plan = check(text, "review");
    if (!text.includes("V.")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    assert.deepEqual(documentPassages(text, plan), [{ start: 0, end: text.length }]);
  }
});

test("ordinary work can share a line with an unrelated mandatory task", () => {
  for (const activity of [
    "Write production-ready code with the platform team", "Review the state of the code you maintain",
    "Improve sign-up pages", "Build a page that meets accessibility standards", "Email security and incident response",
    "You must have experience with enterprise SaaS applications", "You will also provide support to clients",
    "You can explain which designs perform best", "You don't need previous experience with AI tools",
  ]) {
    check(activity + ".", "either");
    for (const instruction of ["Redact your name before applying.", "Please state your earliest start date.", "We also need a portfolio.", "Do not use AI."]) {
      const text = activity + "\n" + instruction;
      const plan = check(text, "review");
      if (instruction.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    }
  }
  check("Write code with your name.", "review");
  check("You will also provide copies of your certificates before applying.", "review");
});

test("a list inherits restrictions until its numbering or its subject changes", () => {
  const permission = "You may use AI to prepare your application.";
  for (const [first, last, reason] of [
    [permission, "Disclose its use.", "authorship"],
    [permission, "Record all prompts.", "authorship"],
    ["As part of your application.", "Complete the questionnaire before interview.", "unclear"],
    ["Before applying:", "You must supply two references before interview.", "unclear"],
    ["For internal applicants only:", "The panel requires a covering letter.", "unclear"],
  ] as const) {
    for (const items of [
      "1. Check all facts. 2.", "1. Check your details. 2. Check the dates. 3.", "(i) Check the result. (ii)",
      "1. Check all facts 2.", "1. Check your details 2. Check the dates 3.", "a. Check details b.",
    ]) {
      const text = first + " " + items + " " + last;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, reason, text);
      const spans = documentPassages(text, plan).map(p => text.slice(p.start, p.end));
      for (const part of [first, last]) assert.ok(spans.some(s => s.includes(part)), text);
    }
  }
  for (const label of ["Conditions:", "Please note:"]) {
    check(permission + " " + label + " 1. Check the result. 2. Disclose its use.", "review");
  }
  check(permission + " 1. Check all facts. 2. Check the spelling.", "either");
  check(permission + " 1. Check all facts. Staff parking is available. 2. Disclose its use.", "either");
});

test("later instructions can transfer an obligation to the applicant or move a deadline forward", () => {
  for (const [first, last, expected] of [
    ["We anonymise applications for shortlisting.", "Please do so before applying.", "format"],
    ["We remove personal details from CVs before shortlisting.", "Applicants must do the same before uploading.", "format"],
    ["We combine your CV and covering letter into one PDF.", "Please do this yourself before uploading.", "format"],
    ["You must supply two references before interview.", "Please do so at application stage.", "unclear"],
    ["You must supply two references before interview.", "This is a condition of applying.", "unclear"],
    ["You may use AI to prepare your CV.", "You must name the tool.", "authorship"],
    ["AI may be used to proofread your CV.", "No other use is permitted.", "authorship"],
    ["You may use AI to prepare your application.", "If you do, include a note saying so.", "authorship"],
    ["No AI in interviews.", "The same goes for your written application.", "authorship"],
    ["Our panel does not use AI to assess applications.", "The same is expected of you.", "authorship"],
  ] as const) {
    check(first, "either");
    const text = first + " " + last;
    const plan = check(text, "review");
    assert.equal(plan.packets === "review" && plan.reason, expected, text);
    assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [first, last]);
  }
});

test("a single-role instruction, an exclusive letter and a contradictory pair need a decision", () => {
  for (const request of ["send your CV only", "submit your CV and covering letter"]) {
    check("We are recruiting a receptionist and a driver. For the driver role, please " + request + ".", "review");
  }
  const required = "A cover letter is optional on the form but we require one.";
  check(required, "both");
  check(required + " This only applies if you already work here.", "review");
  check(required + " If applying internally, please leave it out.", "review");
  check("Applications containing a covering letter alone will be accepted.", "review");
  check("All we need at this stage is a covering letter.", "review");
  check("Please attach both of the following documents: 1. A CV. 2. A covering letter (optional).", "review");
  check("Please attach the following documents: 1. A CV. 2. A covering letter (optional).", "either");
});

test("an Apply control identifies a route, without changing the list of requested items", () => {
  for (const form of [
    "Click on the Apply button to send %.", "Send % today by clicking on Apply Now.",
    "Use the ‘Apply Now’ button on this listing to upload %.", "To register your interest in this vacancy, submit % online using the Apply button.",
  ]) {
    for (const [item, packets] of [
      ["a CV", "either"], ["a CV only", "cv"], ["a CV and a covering letter", "both"],
      ["your CV and portfolio", "review"], ["your CV if shortlisted", "review"], ["a CV or a covering letter", "review"],
      ["a CV and a covering letter in one PDF", "review"], ["your CV to our HR team", "review"],
    ] as const) check(form.replace("%", item), packets);
  }
  for (const further of [
    "Please name your referees.", "Do not click on Apply until you have registered.",
    "Click Apply now and follow the instructions.", "Apply only through our website.",
  ]) {
    check("Submit your CV. " + further, "review");
    check("You will also provide technical support to our customers • " + further, "review");
  }
  check("Please name your referees at interview.", "either");
});

test("a reference becomes a task when a separate instruction says to use it", () => {
  const ref = "Job reference: HR-34/2026.";
  for (const reminder of [
    "Required in all correspondence.", "Quote it.", "It must be quoted on the form.",
    "Please quote the above.", "Applicants must quote this.", "Quote it in every email.",
  ]) {
    const text = ref + " " + reminder;
    const plan = check(text, "review");
    assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [ref, reminder]);
  }
  check("Job reference: HR-34/2026, required in all correspondence.", "review");
  check(ref + " Keep this for your records.", "either");
  check(ref + " You receive a quote.", "either");
  check("Please write the answer to this question by hand.", "review");
  check("You will help students name their referees.", "either");
  check("You will help students name their referees and give us your references.", "review");
  check("We ask all applicants to name their referees.", "review");
});

test("an authorship condition can refer to the writer, hired help or a permitted tool", () => {
  for (const rule of [
    "Use of a paid drafting service is prohibited.", "Applications must not be ghostwritten.",
    "Drafting the answers is your responsibility alone.", "Nobody should fill this in for you.",
    "Responses must be in the candidate’s own words.", "No-one may assist you in preparing this application.",
    "You must declare who assisted you in preparing the online form.",
    "We expect you to complete the online challenge yourself.",
    "You may use AI to prepare your application. You must review your own work.",
  ]) {
    for (const text of [rule, "We need a CV. " + rule, rule + " • You can plan your own work."]) {
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    }
  }
  for (const duty of [
    "We offer a free drafting service to clients.", "You will need to lift 15 kg without assistance.",
    "You plan your own work.", "The candidate’s own work pattern is flexible.",
  ]) check(duty, "either");
});

test("a meeting must own both the action and its timing, even beside another fact", () => {
  for (const line of [
    "At interview, please bring proof of your right to work • We offer flexible shifts",
    "We offer flexible shifts • At interview, please bring a copy of your driving licence",
    "We offer flexible shifts • Bring a copy of your driving licence to interview",
    "At interview, bring evidence of qualifications • At induction, show your certificates",
  ]) {
    check(line, "either");
    check("Please send your CV and cover letter. " + line, "both");
    for (const text of ["When applying. " + line, line + ". You must do this before applying."]) {
      const plan = check(text, "review");
      assert.equal(documentPassages(text, plan).length, 2, text);
    }
    check(line + " • Please upload a copy now.", "review");
  }
  for (const step of ["Choose your shift", "Bring your certificates", "Show proof of identity"]) {
    check(step + " • At interview we will check your references.", "review");
  }
});

test("repeating an optional letter notice cannot mask a conflicting rule", () => {
  for (const left of ["A cover letter is optional", "You may include a cover letter", "No covering letter is necessary"]) {
    for (const right of ["You can omit a cover letter", "Cover letters are welcome", "A cover letter is not required"]) {
      check(left + " • " + right, "either");
      check(left + " • " + right + " unless you are a graduate", "review");
      check(left + " • " + right + ". A covering letter is compulsory.", "review");
      check(left + " • " + right + " • Provide two references.", "review");
    }
  }
});

test("reflowed employment facts keep both sides of the break", () => {
  const role = "You will submit monthly returns to the finance team";
  const support = "If you need any help with the application process, please contact our recruitment team";
  const staff = "We ask the hiring manager to sign the appointment form";
  const head = "Please submit your CV and a covering letter. ";
  for (const gap of [" • ", " ", " and "]) {
    for (const parts of [[role, support], [support, role], [role, support, staff]]) {
      const joined = parts.join(gap);
      check(head + joined, "both");
      for (const step of ["Please supply proof of identity", "Nominate two referees", "Do not use AI"]) {
        for (const mixed of [[step, joined], [joined, step], [role, step, support]]) {
          const text = head + mixed.join(gap);
          const plan = check(text, "review");
          if (step.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
          assert.ok(documentPassages(text, plan).some(({ start, end }) => text.slice(start, end).includes(step)));
        }
      }
    }
  }
  check(head + "Provide references • At interview we will verify your identity.", "review");
  check(head + "We will verify your identity at interview, provide references.", "review");
  const tenants = "You will ask tenants to provide evidence of their income • ";
  check(head + tenants + "Choose your preferred shift at induction.", "both");
  check(head + tenants + "Telephone screening takes place after shortlisting.", "both");
  check(head + tenants + "Choose your preferred shift • At induction we will verify your identity.", "review");
  check(head + tenants + "Choose your preferred shift below.", "review");
  check(head + "No references required.", "both");
  check(head + "No references required unless you apply online.", "review");
});

test("a customer may be asked to sign in the job, without excusing any applicant action", () => {
  const person = "You will ask patients to sign the consent form";
  for (const activity of [person, "You will meet residents and ask them to sign their forms",
    "Your duties include asking tenants to provide proof of their income"]) {
    check(activity, "either");
    check("Send your CV only. " + activity, "cv");
    check(activity + " • We offer assistance with completing the application form.", "either");
    for (const extra of ["Please give us your notice period", "Affix your initials below", "Do not use AI"]) {
      for (const text of [activity + " • " + extra, extra + " and " + activity]) {
        const plan = check(text, "review");
        if (extra.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      }
    }
  }
  for (const text of ["You will ask your parents to sign the consent form", "We ask students to sign the consent form",
    "You will ask them to sign the consent form", "You will ask patients to sign your forms",
    person + " before applying", person + ". Choose one.", person + " and tick the declaration"]) check(text, "review");
});

test("a client's forms and a technical explanation can sit next to a separate employer notice", () => {
  const request = "Please send your CV and a covering letter. ";
  const checkAfter = "We check your references after a conditional offer";
  for (const note of [
    "You should be able to describe how our products work",
    "You can explain your reasoning to non-technical teams",
    "You will explain how to use the machines to new customers",
    "Your duties include helping patients fill out forms",
    "Your role involves advising customers on how to fill in a claim form",
    "You will help school leavers complete an application form",
    "You will tell clients how to complete the registration process",
    "We review applications on a rolling basis",
    "We do not use AI to assess your application",
    "You must be able to work without assistance",
    "Bring evidence of your qualification to interview",
  ]) {
    for (const pair of [[note, checkAfter], [checkAfter, note]]) {
      check(request + pair.join(" • "), "both");
      for (const task of ["Supply proof of your identity", "Tell us your notice period", "Do not use AI"]) {
        const text = request + [pair[0], task, pair[1]].join(" • ");
        const plan = check(text, "review");
        if (task.includes("AI")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
        assert.ok(documentPassages(text, plan).some(p => text.slice(p.start, p.end).includes(task)), text);
      }
    }
  }
  check(request + "Explain how you meet our requirements in your application", "review");
  check(request + "You will help patients complete a form and supply your own identity documents when applying", "review");
  check(request + "Please send proof now • Bring evidence of your qualification to interview", "review");
});

test("a follow-up about access or questions has its own object, whereas a bare disclosure refers back to AI", () => {
  const prefix = "You may use AI to draft your application. ";
  for (const message of ["Please let us know if you have any questions.", "If you have concerns, let us know."])
    check(prefix + message, "either");
  for (const message of ["Let us know if you have a disability.", "Please tell us if you have any accessibility requirements."]) {
    const plan = check(prefix + message, "review");
    assert.equal(plan.packets === "review" && plan.reason, "response");
  }
  for (const message of [
    "Let us know if you have.", "Let us know if you have used it.",
    "Let us know if you have any questions and state which tools you used.",
    "If you have concerns, let us know • All AI use must be declared.",
  ]) {
    const plan = check(prefix + message, "review");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", message);
  }
});
