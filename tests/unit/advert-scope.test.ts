import assert from "node:assert/strict";
import { test } from "node:test";
import { advertBatch, advertDocuments, analyseAdvert, chooseDocuments, documentPassages } from "../../src/lib/matching/documents";

const fields = ["absent", "optional", "required"] as const;
const expected = {
  cv: ["cv", "cv", "review"],
  both: ["review", "both", "both"],
  either: ["cv", "cv", "both"],
  review: ["review", "review", "review"],
};

function check(text: string, packets: keyof typeof expected) {
  const plan = advertDocuments(text);
  assert.deepEqual(fields.map(f => chooseDocuments(plan, f)), expected[packets], text);
  for (const whitespace of [" ", "\r\n", " • "]) {
    assert.deepEqual(advertDocuments(text.replace(/\s+/g, whitespace)), plan, text);
  }
  return plan;
}

test("shared page wording keeps each advert's context, hint and source ranges", () => {
  const descriptions = [
    "Two references.",
    "Please send your CV. Two references.",
    "You may use AI. Please declare it.",
    "Applications close on Friday. Please declare it.",
    "Please send your CV only. Current staff are exempt.",
    "Current staff are exempt. You may use AI.",
    "Permanent post. You may use AI. Please declare it.",
    "Please send your CV only. Permanent post.",
    "Please provide proof of ID at interview.",
    "When applying. Please provide proof of ID at interview.",
  ];
  for (const order of [descriptions, [...descriptions].reverse()]) {
    const read = advertBatch();
    for (const hint of [false, true, false]) {
      for (const text of order) {
        const result = read(text, hint);
        assert.deepEqual(result, analyseAdvert(text, hint), text);
        result.passages.length = 0;
        result.policy.requested = !result.policy.requested;
      }
    }
  }
});

test("a group or condition in the next sentence narrows the preceding instruction", () => {
  for (const restriction of [
    "Current staff are exempt.", "Only where specifically invited.", "This instruction is for apprentices only.",
    "Unless you already work here.", "This does not apply to agency staff.", "Except for recent graduates.",
    "Only when applying to our Belfast office.", "This requirement applies to trainees alone.",
    "If you already work here, ignore this instruction.", "We waive this for apprentices.",
    "For current employees, this doesn't apply.", "Please disregard the previous request.",
  ]) {
    for (const rule of ["A cover letter is required.", "Do not send a covering letter.", "A cover letter is optional."]) {
      const text = rule + "\n" + restriction;
      const plan = check(text, "review");
      assert.equal(plan.letterRefused, false, text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [rule, restriction]);
    }
  }
  check("A cover letter is required. This applies to everyone.", "both");
  check("No cover letters. Only shortlisted candidates will be contacted.", "cv");
  check("Upload your CV. We have exemptions from VAT.", "either");
});

test("a trailing group limits one rule and keeps a separate ban visible in either order", () => {
  const requirement = "A covering letter is required. For internal applicants only.";
  for (const other of ["No covering letters.", "CV only.", "Please upload your CV without a covering letter."]) {
    for (const text of [requirement + " " + other, other + " " + requirement]) {
      const plan = check(text, "review");
      assert.equal(plan.requested, true, text);
      assert.equal(plan.letterRefused, true, text);
      assert.equal(documentPassages(text, plan).length, 3, text);
    }
  }
  // A genuine heading still limits the instruction that comes next.
  for (const intro of ["", "Applications close on Friday. "]) {
    const text = intro + "For internal applicants only. Do not send a covering letter.";
    assert.equal(check(text, "review").letterRefused, false, text);
  }
});

test("an independent extra attachment cannot qualify a preceding refusal", () => {
  for (const condition of [
    "If you have a portfolio, attach it.",
    "If you have a driving licence, please include it.",
    "If you have a LinkedIn profile, please include it.",
  ]) {
    const plan = check("Do not send a cover letter. " + condition, "review");
    assert.equal(plan.letterRefused, true, condition);
  }
  for (const condition of ["If you have one, attach it.", "If you are an employee, please include it."]) {
    assert.equal(check("Do not send a cover letter. " + condition, "review").letterRefused, false, condition);
  }
});

test("a personal writing or disclosure duty stops bulk drafting even without a named tool", () => {
  for (const restriction of [
    "Every word you submit must be yours alone.", "All applications must be composed independently.",
    "Any use of generative AI must be logged.", "You may use AI. Solely to correct spelling.",
    "We allow use of AI for research. You must say where you used it.",
    "Your answers must be written in your own language without outside support.",
    "Only text written personally by the candidate will be considered.",
    "The applicant must be the sole writer of the statement.", "Applications must be completed without help from anyone else.",
    "Your submission should be your original work.", "No part of your application may be generated for you.",
    "List all tools used in preparing your answers.", "If you use a chatbot you must identify it.",
    "The applicant must complete each section independently.",
    "We have a strict prohibition on using AI tools when applying.",
    "You may use AI to prepare your CV. Report to us the tools you used.",
    "Experience of AI tools. Tools must not be used.",
    "How to apply: please identify all tools used.",
  ]) {
    for (const text of [restriction, "Submit a CV only. " + restriction, restriction + " A letter of application is essential."]) {
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    }
  }
  for (const duty of [
    "You must be able to work independently.", "We log all calls to the service desk.",
    "We need a writer with experience in original research.", "The interview includes a written exercise.",
    "You are responsible for identifying the tools used by our clients.",
    "You must be able to complete each section independently.",
  ]) check("Apply with your CV. " + duty, "either");
});

test("a prerequisite can be a call or evidence rather than an attachment", () => {
  for (const text of [
    "All applicants must telephone us first.", "Ring the office before submitting your application.",
    "Applications missing evidence of qualifications will be declined.",
    "Applicants must supply evidence of eligibility.", "Evidence of your right to work must accompany your application.",
    "Please include proof of your qualifications.", "We only consider applicants who have returned the questionnaire.",
    "A link to your work is essential.", "Call our recruitment desk first to obtain an application number.",
    "Arrange a visit before you submit.", "Applications must be accompanied by a sample of your writing.",
    "You will need to book a visit prior to submitting your application.",
  ]) {
    check("Please apply with your CV. " + text, "review");
    check(text + " A covering letter is essential.", "review");
  }
  for (const text of [
    "For an informal chat please telephone us.", "Calling ahead is optional.", "A valid driving licence is essential.",
    "We will ask for proof of qualifications at interview.", "You will telephone clients to book appointments.",
  ]) check("Send your CV. " + text, "either");
});

test("a folded heading is metadata only if it has no other instruction or addressee", () => {
  for (const [rule, packets] of [
    ["Apply here with a CV", "either"], ["Please submit your CV and a covering letter", "both"],
    ["Please send your CV only", "cv"],
  ] as const) {
    for (const heading of ["Senior data analyst | Belfast", "Housing officer, 30 hours", "Reception supervisor - night shift"]) {
      check(heading + "\n" + rule + ".", packets);
      for (const restriction of ["Maximum two pages", "Omit names and addresses", "Complete the questionnaire",
        "Signed copies required", "Current employees only", "Submit an example of your work", "Outside help prohibited"]) {
        for (const title of [restriction + " | " + heading, heading + " | " + restriction]) {
          const text = title + "\n" + rule + ".";
          const plan = check(text, "review");
          if (restriction === "Outside help prohibited") assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
        }
      }
    }
  }
  const agency = "ApplicationS • CVs only please • Do not send a cover letter • No calls from agencies.";
  check("Picker and packer – early shift • " + agency, "cv");
  check("For internal candidates • " + agency, "review");
  check("Grants administrator | £27,400 • How to apply • CV and covering letter • Closing date Monday at noon • No enquiries from recruitment firms please", "both");
});

test("labelled, numbered and ticked lists bind status to the right item and do not hide extra work", () => {
  for (const items of [
    "Please attach the following documents: 1. CV 2. Covering letter",
    "To be considered, upload the following to your online application 1. Letter of application 2. Curriculum vitae",
    "Application requirements • Cover letter (mandatory) • Current CV (required)",
    "What to send • CV and covering letter",
  ]) {
    check(items, "both");
    for (const extra of ["3. A portfolio", "3) Proof of identity", "(3) Signed declaration", "Thirdly, your referees",
      "Writing sample", "The latter is banned", "Only the first will be accepted", "Item 2 is not permitted",
      "The second is optional for current staff", "These must be separate uploads", "They must be encrypted"]) {
      for (const gap of [". ", " • "]) check(items + gap + extra, "review");
    }
  }
  check("Application documents • CV (required) • Covering letter (optional) • Please use the Apply for this job button by Friday.", "either");
  check("We require the following documents. CV or covering letter.", "review");
  check("Please provide the following: 1. A CV 2. Cover letter (optional).", "either");
  const checklist = "Application checklist ✓ CV ✗ Covering letter — please do not include one ✗ Copies of certificates";
  check(checklist + " You may be asked for evidence of your qualifications if invited to interview.", "cv");
  check(checklist + " Attach evidence of your qualifications.", "review");
  check("Application checklist ✓ CV ✗ Covering letter", "review");
});

test("a refusal to read letters excludes them from an otherwise ordinary CV application", () => {
  const intro = "Please submit your CV. ";
  for (const refusal of ["No cover letters will be read.", "No covering letter will be read by the selection panel."]) {
    const text = intro + refusal;
    const plan = check(text, "cv");
    assert.equal(plan.letterRefused, true);
    assert.deepEqual(documentPassages(text, plan), [{ start: intro.length, end: text.length }]);
    assert.deepEqual(advertDocuments(text, true), plan);
  }
  check(intro + "No cover letters will be read unless requested.", "review");
  check(intro + "No cover letters will be read until the next stage.", "review");
  check(intro + "Cover letters will not be read at this stage.", "review");
  check(intro + "No cover letters will be read by candidates.", "review");
  check(intro + "No CVs will be read.", "review");
  check("No applications without a covering letter will be read.", "both");
  check("No applications with a covering letter will be read.", "cv");
  check("Applications without a covering letter will be read.", "review");
  check("Please submit a cover letter. No cover letters will be read.", "review");
});

test("follow-ups resolve a neighbouring object only after an unambiguous request", () => {
  check("Please send your CV and a cover letter. We need both documents by Friday.", "both");
  check("Please send your CV. We need both documents by Friday.", "review");
  check("A letter of application is required. Please include it with your CV.", "both");
  check("We use CVs alone. Please submit yours here and leave the covering letter box empty.", "cv");
  check("We use CVs alone. Please submit yours here and leave the covering letter box empty. Except for the trainee scheme.", "review");
  check("An application without a cover note will be ignored.", "both");
  check("Our client has asked that we forward CVs without covering letters. Please leave yours out when applying.", "cv");
  check("A CV is required. A supporting statement is entirely optional.", "either");
  check("A CV is required. A supporting statement is entirely optional. Except for graduates.", "review");
  check("Cover letters aren't part of the scoring process and won't be read.", "cv");
  check("Cover letters will not be read unless you are applying for an apprenticeship.", "review");
  for (const s of ["Please submit an up-to-date CV.", "Please send your CV only."]) {
    check(s + " You must sign the declaration.", "review");
    check(s + " We will ask for evidence of your right to work at interview.", s.includes("only") ? "cv" : "either");
  }
});

test("a permission cannot cancel a separate restriction on who writes or discloses the wording", () => {
  for (const rule of [
    "Machine-written applications are ineligible.", "The statement must be yours alone.",
    "We will not consider responses generated automatically.", "Any input from Copilot has to be credited.",
    "A human must write every part of your application.", "Neither a person nor a program may write your application for you.",
    "Proofreading is the sole permitted use of AI.", "We expect applicants to draft the statement independently.",
    "We don't allow applicants to use a proofreading service.", "Please indicate whether a friend edited your documents.",
    "Drafting assistance is forbidden for this application.", "Do not let software compose your answers.",
    "If you used a chatbot, append a transcript of the conversation.", "Acknowledge all AI contributions in your submission.",
    "Using any technology to draft an answer has to be declared.", "Knowledge of SQL • No AI • Please submit your CV.",
  ]) {
    const plan = check(rule, "review");
    assert.equal(plan.packets === "review" && plan.reason, "authorship", rule);
  }
  for (const rule of ["It may fix errors but may never generate text.", "You must keep a record of your prompts.",
    "Any involvement has to be disclosed.", "Only for proofreading.", "Under no circumstances may it supply wording."]) {
    const permission = "You may use AI to polish your CV.";
    for (const lead of ["", "Apply with a CV\n• "]) {
      const text = lead + permission + "\n" + rule;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [lead + permission, rule], text);
    }
  }
});

test("a closed workplace activity cannot extend to a separate applicant task", () => {
  for (const activity of [
    "You will send booking confirmations and explain what information visitors need to bring with them",
    "The post holder will check that forms are complete, scan the documents and upload them to an internal system",
    "Post purchase invoices and send statements to customers", "Help school leavers prepare their first CV and cover letter",
    "We offer a free CV writing service", "No experience running a CV writing service is necessary",
    "The team prepares reports in Word and PDF", "We remove personal details after download",
    "Once we receive your files we join them into one PDF", "You must be able to work independently",
    "If appointed, you will be asked to show proof of your right to work before you start",
    "Our team can arrange help with the application process if you need it",
  ]) {
    check("Please send a CV. " + activity + ".", "either");
    for (const constraint of ["supply a portfolio", "please enter your preferred shift below", "sign the declaration", "all answers must be written by you"]) {
      const text = "Apply with a CV. " + activity + " and " + constraint + ".";
      const plan = check(text, "review");
      if (constraint.includes("by you")) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
    }
  }
});

test("tracker, drafting and attachment restrictions can apply independently", () => {
  for (const refusal of ["No CVs or covering letters will be considered for this competition.", "CVs and cover letters will not be accepted."]) {
    const policy = check(refusal, "review");
    assert.equal(policy.letterRefused, true);
    assert.equal(policy.requested, false);
  }
  for (const request of ["The covering letter should contain your expected salary.", "Applications should include a statement."]) {
    const policy = check(request, "review");
    assert.equal(policy.requested, true, request);
  }
});

test("decisions bind a condition to the rejected application in either word order", () => {
  for (const [condition, result] of [["with a covering note", "cv"], ["without a covering note", "both"]] as const) {
    check("Applications " + condition + " will be rejected.", result);
    check("We will not shortlist applications " + condition + ".", result);
    check(condition + ", your application will be rejected.", result);
    check("Your application will be ignored " + condition + ".", result);
    check("We will consider only applications " + condition + ".", result === "cv" ? "both" : "cv");
    check("We will consider only applications " + condition + " sent by post.", "review");
  }
  check("All we ask for is your CV and a letter of application.", "both");
  check("You can apply with your CV alone or send a covering letter.", "either");
  check("You may apply with your CV alone. A covering letter is optional.", "either");
  check("Applications without a supporting statement will not be considered.", "review");
});

test("a letter rule must belong to the same vacancy and the same people", () => {
  for (const text of [
    "For agency work, please attach a covering letter. For permanent roles, only a CV is needed.",
    "For internal applicants. What to send: CV and covering letter.",
    "We have two vacancies. A covering letter is required for the manager post.",
    "Existing employees only. We operate a CV-only recruitment campaign.",
    "For the day role, send your CV. For the evening role, send your CV only.",
    "For the evening role, send your CV only. For the day role, send your CV.",
    "Assistant | Day shift Please send a CV. Assistant | Night shift Please send a CV and letter of application.",
    "Technician | Bangor • Please send your CV. Manager | Bangor • Please submit your CV only.",
    "Please submit your CV. For a confidential discussion please submit a CV and cover letter.",
    "Do I need a cover letter? No. Applications containing one will be discarded.",
    "Do I need a cover letter? Yes. Internal candidates must omit it.",
    "Do I need a cover letter? No. This field must be left blank.",
    "A supporting statement is not required. This exemption applies to internal staff only.",
    "Upload your CV and covering letter. Do not include the latter if applying internally.",
  ]) assert.equal(check(text, "review").letterRefused, false, text);
  const waiver = ["There is a box for a covering letter.", "You may leave it blank.", "This option is reserved for existing employees."];
  const text = "Please submit a CV. " + waiver.join(" ");
  const plan = check(text, "review");
  assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), waiver);
});

test("a single named vacancy can frame an instruction but cannot resolve a condition or an alternative", () => {
  for (const [instruction, packet] of [
    ["Applications for shop supervisor must consist solely of a CV.", "cv"],
    ["Applications for the support officer post must consist solely of a CV and cover letter.", "both"],
    ["Candidates for the summer placement should attach a CV and a covering letter.", "both"],
    ["Applicants for the Belfast office should submit only a CV.", "cv"],
    ["Applicants for the Belfast traineeship must supply a CV and a covering letter.", "both"],
    ["To put yourself forward for the night manager post, send a CV.", "either"],
    ["For the role of support officer, please submit a CV and cover letter.", "both"],
    ["For our Belfast office, please send your CV.", "either"],
    ["We need your CV for the relief team.", "either"],
    ["We need a CV and a covering letter for our new office in Belfast.", "both"],
    ["Interested in joining our finance team? You can choose whether to enclose a covering letter with your CV.", "either"],
  ] as const) {
    check(instruction, packet);
    for (const other of ["We have two vacancies. ", "For the day role, send your CV. "]) {
      check(other + instruction, "review");
      check(other + "How to apply: " + instruction, "review");
    }
  }
  for (const text of [
    "Applications for internal candidates must consist solely of a CV.",
    "For our manager, please send us your CV.",
    "We have two posts. For our support team, please send a CV.",
    "For our night team, send a CV and a covering letter. For our day team, send a CV.",
    "Applicants for the manager post should submit a CV and a short proposal.",
    "For the role of support officer please email your CV and cover letter.",
    "For our Belfast office, please send your CV to the recruitment team.",
    "Interested in joining our finance team? Send a CV and explain your salary expectations.",
    "Applicants for the summer placement should submit a CV only if invited.",
    "Candidates for the day post must attach a CV. Candidates for the night post must attach a CV only.",
    "We need your CV for the relief team and a letter for the night team.",
  ]) check(text, "review");
});

test("a benefit for everyone does not extend an exception to everyone", () => {
  const head = "A cover letter is mandatory. This requirement ";
  check(head + "applies to everyone.", "both");
  check(head + "is for all applicants.", "both");
  for (const benefit of ["Staff discounts are available to everyone", "We make adjustments for all candidates"]) {
    check(head + "excludes internal transfers • " + benefit, "review");
  }
  const plan = check("We do not accept covering letters from applicants for this post. Please submit your CV here.", "cv");
  assert.ok(plan.letterRefused);
});

test("a list ends at a new subject and preserves an unknown extra item in the warning", () => {
  for (const heading of ["Application documents: CV and covering letter.", "How to apply: CV and cover letter.",
    "CV (required) • Covering letter (required).", "Please attach the following: 1. CV. 2. Covering letter."]) {
    for (const item of ["3. A recent headshot.", "One writing sample.", "The completed monitoring form.",
      "A short research proposal.", "Signed consent.", "Names and contact details of two referees."]) {
      const text = "📌 Vacancy in Newry. " + heading + " " + item + " Closing date Friday.";
      const plan = check(text, "review");
      assert.equal(documentPassages(text, plan).at(-1)?.end, text.indexOf(" Closing date"), text);
    }
    for (const other of ["Apply now.", "Use the Apply button below.", "30 days annual leave.", "The office is in Derry."]) {
      check(heading + " " + other, "both");
    }
  }
  assert.equal(check("Application requirements: CVs and cover letters not permitted.", "review").letterRefused, true);
  check("Application requirements: CV (required) • Cover letter (not permitted).", "cv");
  for (const text of ["Merge both files before uploading.", "Use the same file for both.",
    "Separate uploads will be rejected.", "Combine into a single attachment.", "Name each file with your initials."]) {
    check("Please attach a covering letter to your CV. " + text, "review");
  }
  const word = "Quote vacancy reference 3.";
  const text = "Please submit your CV. " + word + " We offer a competitive salary.";
  assert.deepEqual(documentPassages(text, check(text, "review")).map(p => text.slice(p.start, p.end)), [word]);
});

test("permission, disclosure, employer screening and an applicant's writing duty have separate scopes", () => {
  for (const opening of ["We do not use AI to assess applications.", "We will not use AI to screen applications."]) {
    check(opening, "either");
    for (const rule of ["Nor should you.", "You must not either.", "We expect the same from you.", "We require candidates to do the same."]) {
      const text = "Send your CV. " + opening + " " + rule;
      const plan = check(text, "review");
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [opening, rule]);
    }
  }
  for (const rule of ["You must report any use.", "There is one condition. You must explain your use.",
    "Please include the prompts used.", "Its use is restricted to correcting spelling.", "But only as an editing aid.",
    "You must obtain permission first.", "No generated text.", "If you do, say so.", "Only with prior approval."]) {
    const text = "You may use AI to prepare your CV. " + rule;
    const p = check(text, "review");
    assert.equal(p.packets === "review" && p.reason, "authorship", text);
  }
  for (const text of ["Please upload a CV • You may use AI to edit your CV. It may only be used for proofreading.",
    "Attach a letter of application. A recruitment agency must not write that letter for you.",
    "We welcome experience with AI tools. Attach a letter which must be written without using them.",
    "Never prepare your answers with our clients’ AI tools."]) {
    const p = check(text, "review");
    assert.equal(p.packets === "review" && p.reason, "authorship", text);
  }
});

test("a task in the application cannot be waived by a nearby benefit or a workplace term", () => {
  for (const text of [
    "Before clicking Submit, type the word ‘blue’ in the additional information field.",
    "Enter the dates of the next two Fridays you can work before sending your application.",
    "The full instructions in the external pack must be followed.",
    "Before you start, complete the questionnaire.", "We also require your project portfolio.",
    "Pay and benefits • Include a signed declaration.", "Pay and benefits • Send us two writing samples.",
    "Put your qualifications on one side and the employment history on the other.",
  ]) check("Please submit a CV. " + text, "review");
  for (const text of [
    "Our advisers manage the loan portfolio.", "Applications are welcome from candidates with their own transport.",
    "You will manage your own caseload of housing applications.", "Experience of writing software applications in Python is required.",
    "Required fields are marked with an asterisk.", "Before starting work, complete the questionnaire.",
  ]) check("Please submit a CV. " + text, "either");
  check("Please send your CV and complete the required fields.", "either");
});
