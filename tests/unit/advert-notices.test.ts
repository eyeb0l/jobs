import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { advertNotices } from "../../extension/advert.js";
import { advertDocuments, documentPassages } from "../../src/lib/matching/documents";
import { description, guest, posting, title, url as finderUrl } from "../e2e/fixtures/nijobfinder";

const directory = mkdtempSync(join(tmpdir(), "jobs-notices-"));
after(() => rmSync(directory, { recursive: true, force: true }));
process.env.JOBS_DATA_DIR = directory;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "";
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[key];
const { importFromUrl } = await import("../../src/lib/import");

test("a new request has the same effect inside the advert or on the surrounding page", () => {
  for (const [ordinary, request] of [
    ["Post Office assistant", "Post an example of your design work to the store"],
    ["Post holder will be based in Newry", "Post sketches and a short biography before Friday"],
    ["Post reference FIN35", "Post reference letters before the closing date"],
    ["Post title, retail assistant", "Post title deeds with your supporting documents"],
    ["Post 3, reports to the finance director", "Post 3 copies of your best work to the manager"],
    ["Post-16 tutor", "Post proof of your qualifications"],
    ["Start your application here", "Start your application by choosing an interview date"],
    ["Open your application", "Open your application with your reasons for applying"],
    ["Start your online application today", "Start an application on our careers site"],
    ["We need a writer who can produce reports", "We need a rough breakdown of costs"],
    ["We will confirm the order of interviews", "Your answer goes in the comments field"],
    ["Hours can be discussed at interview", "Please mark the mornings you could work"],
    ["We support work visa applications", "Report whether you need sponsorship"],
    ["We cannot provide visa sponsorship or support visa applications for this post", "Declare your immigration status"],
    ["We will record the date your work permit expires", "Record the date your work permit expires"],
    ["We check identity at interview", "Give your current work permit number"],
    ["We explain the decision in writing", "The supporting information must cover each essential criterion"],
    ["Visit our website to learn more about us", "To enter the selection process, book a slot for an assessment"],
  ]) {
    for (const [text, stop] of [[ordinary, false], [request, true]] as const) {
      assert.equal(advertNotices([text]), stop, text);
      assert.equal(advertNotices(text.split(" ")), stop, text);
      assert.equal(advertDocuments(text).packets === "review", stop, text);
    }
  }
});

test("a limit on who writes applies to saved text, page notices and split labels", () => {
  for (const fact of [
    "We look for AI engineers.",
    "We test for AI compatibility.",
    "You do not need to be an AI researcher.",
    "We refuse to use AI to rank applications.",
    "No AI tools were used to draft this advert.",
    "The next breakthrough in AI will not come from building bigger models alone.",
    "Applicants must be able to work without outside help.",
    "You will prepare reports without external assistance.",
    "You will check that students write their coursework unaided.",
    "The post holder will make sure our trainees complete their assignments without outside help.",
  ]) {
    assert.equal(advertNotices([fact]), false, fact);
    assert.equal(advertNotices(fact.split(" ")), false, fact);
    assert.equal(advertDocuments(fact).packets, "either", fact);
  }
  for (const text of [
    "We test applications for AI-generated answers.",
    "Any application that reads like ChatGPT will be binned.",
    "AI tools are welcome for spelling but not to draft answers.",
    "We allow applicants to check spelling with AI. Nothing more.",
    "The author must be the applicant.",
    "Your first draft must be your own.",
    "Your CV must be solely yours.",
    "Please leave any AI assistant switched off when applying.",
    "Do not outsource the drafting of your responses.",
    "Candidates should work without outside help on their application.",
    "Students must write their application unaided.",
    "You will check that pupils write their essays unaided. Write your answer unaided.",
    "Your answers must come from you alone.",
    "State whether you had help writing the answers.",
    "If you use software to write your reply, name it.",
    "An account of how AI helped is required.",
    "You may use AI. Include a copy of all prompts used.",
    "You do not need to be an AI researcher. All use must be approved.",
    "Our staff use AI to assess CVs. This is a permanent role. You must not use it.",
    "We use AI to screen CVs. This is a permanent role. Disclose its use.",
  ]) {
    assert.equal(advertNotices([text]), true, text);
    assert.equal(advertNotices(text.split(" ")), true, text);
    const plan = advertDocuments(text);
    assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
  }
});

test("a short answer about a tool can cross job facts but has to belong to the right question", () => {
  const intro = "We test for AI compatibility. ";
  for (const statement of [
    "This is a permanent role.", "The salary is £31,500.", "Working hours are 9 to 5.",
    "We offer flexible working.", "Your hours will be 37.5 per week.",
  ]) {
    assert.equal(advertDocuments(intro + statement).packets, "either", statement);
    for (const rule of [
      "Its use is restricted to checking grammar.", "Only for proofreading.",
      "The same applies to your CV.", "List the tools you used.",
      "You must obtain permission first.", "We expect full disclosure.",
      "Proofreading and nothing else.", "This is prohibited.",
    ]) {
      const text = intro + statement + " " + rule;
      const plan = advertDocuments(text);
      assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
      assert.ok(advertNotices([text]), text);
      assert.ok(advertNotices(text.split(" ")), text);
    }
  }
  for (const followUp of [
    "Is parking free? No.", "No overtime is required.", "You need permission to work in the UK.",
  ]) {
    assert.equal(advertDocuments(intro + followUp).packets, "either", followUp);
    assert.equal(advertNotices([intro, followUp]), false, followUp);
  }
});

test("a vacancy identifier becomes a task when the next sentence asks for it", () => {
  for (const label of ["Vacancy code: AB34.", "Job reference: HR-34/2026."]) {
    assert.equal(advertNotices([label]), false, label);
    assert.equal(advertDocuments(label).packets, "either", label);
    for (const action of [
      "Mention this in your message.", "Note this in the subject.", "Reference this when you apply.",
      "Put this in the box.", "State this in your message.", "Include it when applying.",
      "This must appear in your message.", "Use this code on every page.",
    ]) {
      const text = label + "\n" + action;
      assert.ok(advertNotices([label, action]), text);
      assert.ok(advertNotices(text.split(/\s+/)), text);
      const plan = advertDocuments(text);
      assert.equal(plan.packets === "review" && plan.reason, "response", text);
      assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), [label, action], text);
    }
  }
});

test("missing instructions survive wrapping, numbered lists and short answers", () => {
  const notices = [
    "Job reference: HR-34/2026. This must be quoted when applying.",
    "Vacancy code: AB34. It should be mentioned when you apply.",
    "Job reference: HR-34/2026. Required in all correspondence.",
    "Use of AI is disallowed.",
    "Use of AI? Disallowed.",
    "AI tools assist researchers. Their use is disallowed for drafting.",
    "Our organisation does not use AI to review applications, and we expect the same from you.",
    "Any use of AI will invalidate the application.",
    "Using ChatGPT invalidates your application.",
    "By applying, you agree to make your CV searchable by all recruiters.",
    "By sending this application you agree to receive marketing emails from our partners.",
    "By applying you accept these additional terms.",
    "By submitting your CV you allow us to store it for further vacancies.",
    "Applying opts you in to our marketing programme.",
    "Submission authorises NIJobFinder to share your CV with recruiters.",
    "Your CV will be shared with all registered employers.",
    "All recruiters can search your profile.",
    "Upload a CV and a small portfolio of your design work.",
    "We would like a link to a recent writing sample.",
    "A completed monitoring questionnaire is compulsory.",
    "Please upload: 1. Your CV 2. A letter of intent.",
    "Attach e.g. a portfolio.",
    "Email your CV instead.",
    "The paper form is the sole means of entry.",
    "A scan of your licence goes with your application.",
    "Upload a recording of yourself speaking Irish.",
    "Kindly return the completed checklist.",
    "Visitors must register • First call the unit.",
    "Late applications will be ignored • Incomplete applications will be rejected.",
    "When you apply, please list the days and times you are available.",
    "Enter your current salary.",
    "Outline your suitability for the post.",
    "A few lines about yourself, please.",
    "Enter the job ref HR/38-2 on your submission.",
    "Job reference HR/38-2 on all correspondence.",
    "We are unable to accept online applications.",
    "Visit our careers site to apply.",
    "Use the QR code to submit your application.",
    "Please do not use the Apply button.",
    "First ring the manager.",
    "All submissions must be human-written.",
    "You mustn’t use ChatGPT.",
    "Every word you submit must be yours alone.",
    "Can I use A.I.? Proofreading only.",
    "Do you allow the use of AI? Prohibited.",
    "Can I use ChatGPT? It is not allowed.",
    "Can I use AI? We ask that you don’t.",
    "Can I use AI? You can use it for spellchecking only.",
    "CVs? We do not accept them.",
    "Covering letter? It is mandatory.",
    "Cover letters are welcome. This option is reserved for repeat applicants.",
    "Cover letters are welcome • This option is reserved for repeat applicants.",
    "You may research with Copilot. Never use it to compose your answers.",
    "Our recruitment team does not use AI to review applications. Neither should you.",
    "We use AI to sift applications but you may not.",
    "We do not use AI for shortlisting. We expect the same from you.",
    "We do not use AI to review applications and expect you to do likewise.",
    "We do not use AI to review applications, nor should candidates.",
    "We do not use AI for shortlisting. Applicants must follow the same rule.",
    "We do not use AI for shortlisting. Please don’t either.",
    "We will not use AI to review applications. You cannot either.",
    "AI tools are fine for research. They must never be used for writing.",
    "AI tools are fine for research. They must never be used.",
    "AI tools are fine for research. Drafts are forbidden.",
    "You may research with AI. Except to draft the application.",
    "AI assistance. This is forbidden.",
    "Use of AI. Strictly forbidden.",
    "Use of AI: Not permitted.",
    "Email the recruitment team to apply.",
    "Please apply online via the portal.",
    "Candidates must complete the online assessment.",
    "You must complete the application on your own.",
    "Your response will be rejected if written on your behalf.",
    "You must disclose any use of a writing assistant.",
    "PDFs will not be considered.",
    "Name each file with your initials.",
    "A handwritten signature is required.",
    "Current staff are exempt.",
  ];
  for (const text of notices) {
    const words = text.split(" ");
    assert.ok(advertNotices([text]), text);
    assert.ok(advertNotices(words), text);
    for (let i = 1; i < words.length; i++) {
      assert.ok(advertNotices([words.slice(0, i).join(" "), words.slice(i).join(" ")]), text);
    }
  }
});

test("an employer notice or a fact row cannot hide a nearby request", () => {
  const neutral = [
    "Our recruitment team does not use AI to review applications.",
    "Our organisation does not use AI to review applications.",
    "No previous AI experience is required.",
    "AI is not used for shortlisting.",
    "We do not use AI for shortlisting.",
    "AI tools are fine for research. No previous experience required.",
    "The team works with AI. Smoking is prohibited.",
    "The team works with AI. Smoking is disallowed.",
    "Job reference: HR-34/2026. We are an equal opportunities employer.",
    "Your application will be reviewed by our team.",
    "The team is available to discuss your application.",
    "Your CV may be accessible to the named employer.",
    "We use chatbots to answer customers’ questions.",
    "Our team will remove your name from your CV.",
    "Your duties include reading CVs and contacting referees.",
    "References will only be taken up after an offer.",
    "Salary: £32,500. No night shifts.",
    "Job reference: HR-34/2026. Salary: Not disclosed.",
    "For queries, email recruitment@example.invalid.",
    "If you have any questions, please contact our team.",
    "If you need reasonable adjustments, please let us know.",
    "Your personal data will only be used for recruitment.",
    "Will you require visa sponsorship? Are you sure you want to delete the file?",
    "How to apply your skills in this role",
    "How to apply your experience in this role • We will email you when your application has been received",
  ];
  for (const text of neutral) {
    assert.equal(advertNotices([text]), false, text);
    assert.equal(advertNotices(text.split(" ")), false, text);
    for (const task of ["Upload your CV.", "Avoid AI assistance.", "Describe your experience."]) {
      for (const blocks of [[text, task], [task, text]]) {
        assert.ok(advertNotices(blocks), blocks.join(" / "));
        assert.ok(advertNotices([blocks.join(" ")]), blocks.join(" "));
      }
    }
  }
  assert.ok(advertNotices(["You must upload your CV to complete your profile."]));
  assert.ok(advertNotices(["You must email us for more information."]));
});

test("the guest form agreement is recognised only in its original context", () => {
  const lead = "When you apply for a job we will send your application to the named employer, who may contact you.";
  const notice = "By applying for a job listed on nijobfinder you agree to our terms and conditions and privacy policy.";
  assert.equal(advertNotices([lead, notice]), false);
  assert.ok(advertNotices([notice]));
  assert.ok(advertNotices([lead, notice.replace("policy.", "policy and the sharing of your CV.")]));
  assert.ok(advertNotices([lead, notice, "By applying you also agree to receive marketing emails."]));
});

test("adjacent board facts and help stay separate from genuine instructions", () => {
  const facts = [
    "Job reference: HR-34/2026", "Salary: Not disclosed", "25 days annual leave",
    "Our team will remove your name from your CV", "An enhanced DBS check is required",
    "If you have any questions, please contact our team", "For queries, email recruitment@example.invalid",
    "No previous AI experience is required", "Upload your CV to improve your profile",
  ];
  for (const first of facts) {
    for (const second of facts) {
      assert.equal(advertNotices([first, second]), false, first + " / " + second);
      assert.ok(advertNotices([first, "Upload a portfolio", second]));
      assert.ok(advertNotices([first + " • No AI • " + second]));
    }
  }
  assert.ok(advertNotices(["Include the", "Job reference", "HR-34/2026"]));
  assert.ok(advertNotices(["CV?", "Not accepted"]));
  assert.ok(advertNotices(["Do not use", "AI."]));
});

test("a type of employment beside a salary is a fact, even when the table loses its line breaks", () => {
  for (const row of [
    "Contract type Permanent", "Job type: Full-time, permanent", "Employment type – Fixed term",
    "Workplace type Hybrid", "Work location type: On-site", "Working type: Remote",
    "Work type Hybrid", "Work type: Remote", "Work type – On-site",
    "Type of employment: Temporary", "Contract type: 3–6 months", "Employment type: Part‑time", "Job type: FULL_TIME",
  ]) {
    for (const salary of ["Salary £30,000", "Salary: Not disclosed", "Salary available on request"]) {
      for (const facts of [[row, salary], [salary, row]]) {
        const text = facts.join(" ");
        for (const blocks of [facts, [text], text.split(" "), [facts.join(" • ")]]) {
          assert.equal(advertNotices(blocks), false, text);
        }
        for (const task of ["Type your expected salary", "Type your availability", "State your current salary", "Upload CV"]) {
          assert.ok(advertNotices([task, text]), task + " " + text);
          assert.ok(advertNotices([text, ...task.split(" ")]), text + " " + task);
        }
      }
    }
  }
  assert.ok(advertNotices(["Contract", "Type", "your salary"]));
  assert.ok(advertNotices(["Work", "Type", "your salary below"]));
  assert.ok(advertNotices(["Salary £30,000", "Work type", "your preference"]));
  for (const destination of ["in the field below", "in the box", "into your application", "on the form", "in your CV", "as your answer"]) {
    assert.ok(advertNotices(["Salary £30,000 Contract", "Type Permanent " + destination]), destination);
    assert.ok(advertNotices(["Salary £30,000 Work", "Type Hybrid " + destination]), destination);
  }
  assert.ok(advertNotices(["Job type: Permanent", "Type your salary"]));
  assert.ok(advertNotices(["Upload CV"]));
});

test("both board imports distinguish job facts and account navigation from instructions", async t => {
  let url = "";
  let extra = "";
  t.mock.method(dns, "lookup", async () => [{ address: "192.0.2.1", family: 4 }]);
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    assert.equal(String(input), url);
    return new Response('<script type="application/ld+json">' + posting(0) + '</script><main><h1>' + title + '</h1>' +
      extra + '<section id="job-description"><div class="mds-prose">' + description + '</div></section></main>');
  });
  const facts = "<dl><dt>Salary</dt><dd>£30,000</dd><dt>Contract type</dt><dd>Permanent</dd></dl>";
  const link = "<a href='/account/cv'>Upload CV</a>";
  const nav = "<nav>" + link + "</nav>";
  const header = "<header aria-label='Account'>" + nav + "</header>";
  const hybrid = facts.replace("Contract type", "Work type").replace("Permanent", "Hybrid");
  const name = "<label>Name <input name='name' required></label>";
  const contact = "<section aria-labelledby='who'><h2 id='who'>Your personal information</h2>" + name + "</section>";
  const letter = "<form><textarea aria-labelledby='note'></textarea></form><span id='note'>Covering letter</span>";
  for (url of [finderUrl(0), "https://www.nijobs.com/job/900001102"]) {
    const origin = new URL(url).origin;
    for (const [html, hold] of [
      [facts, false],
      ["<dl><dt>Employment<br>type:</dt><dd>Fixed-term</dd><dt>Salary</dt><dd>Not disclosed</dd></dl>", false],
      ["<p>Job <strong>type</strong>: Part-time • Salary: £14 per hour</p>", false],
      [facts + "<p>Type<br>your <em>salary</em>.</p>", true],
      ["<span>Type</span> your salary" + facts, true],
      [facts + "<p aria-label='Type your expected salary'>Details</p>", true],
      [nav, false],
      [header, false],
      [header.replace("/account/cv", "/apply"), true],
      [header.replace("<nav>", "<nav title='Before applying'>"), true],
      [header.replace("<header", "<header aria-description='Required'"), true],
      [header.replace("<header", "<header aria-describedby='missing'"), true],
      [header.replace("</nav>", "</nav><button>Next</button>"), true],
      [header.replace("<nav>", "First <nav>"), true],
      [header.replace("</nav>", "</nav> to proceed"), true],
      [header.replace("<nav>", "<div><nav>").replace("</nav>", "</nav></div>"), true],
      ["<style>header::after {content:' to proceed'}</style>" + header, true],
      ["<span>First</span>" + header, true],
      [hybrid, false],
      [hybrid + "<p>Type your salary below.</p>", true],
      ["<form>" + contact + "</form>", false],
      ["<form>" + contact.replace("<label>Name ", "<label aria-label='Name'>") + "</form>", false],
      ["<form><fieldset><legend>Personal details</legend>" + name + "</fieldset></form>", false],
      [contact, true],
      ["<form>" + contact.replace(name, "") + "</form>", true],
      ["<form>" + contact.replace("Name ", "Omit ") + "</form>", true],
      ["<form>" + contact.replace("Name ", "Salary ") + "</form>", true],
      ["<form>" + contact.replace("<label", "<label aria-label='Omit'") + "</form>", true],
      ["<form>" + contact.replace("<input", "<input title='Redact'") + "</form>", true],
      ["<form>" + contact.replace("Your personal", "Omit your personal") + "</form>", true],
      ["<form>" + contact.replace("</h2>", "</h2><p>must be redacted.</p>") + "</form>", true],
      ["<form><p>Redact</p>" + contact + "</form>", true],
      ["<form>" + contact + "<p>must be omitted.</p></form>", true],
      ["<form>" + contact + "<p>are forbidden.</p></form>", true],
      ["<form>" + contact.replace("<section", "<section title='Omit'") + "</form>", true],
      ["<form>" + contact + "<button aria-describedby='who'>Omit</button></form>", true],
      ["<form>" + contact + "<style>#who::before {content:'Redact '}</style></form>", true],
      [letter + "<style>#note::after {content:' *' / 'required'}</style>", false],
      [letter + "<style>#note::after {content:' *' / 'Do not use AI.'}</style>", true],
      [letter + "<style>#note::after {content:'Upload a portfolio.'}</style>", true],
      ["<nav aria-label='Account'>" + link + "</nav>", false],
      ["<nav aria-label='Account'><a href='/apply'>Upload CV</a></nav>", true],
      ["<nav aria-label='Account' aria-description='Required'>" + link + "</nav>", true],
      ["<nav aria-label='To apply'>" + link + "</nav>", true],
      ["<nav aria-label='Account'><button>Upload CV</button></nav>", true],
      [facts.replace("Contract type", "Workplace type").replace("Permanent", "Hybrid"), false],
      ["<style>nav::before {content:''}</style>" + nav, false],
      ["<style>nav::before {content:'To apply '}</style>" + nav, true],
      ["<style>nav a::after {content:' to proceed'}</style>" + nav, true],
      [facts + "<nav><a href='" + origin + "/profile/cv/'>Upload CV</a></nav>", false],
      [link, true],
      ["<nav>Upload CV</nav>", true],
      ["<nav><button>Upload CV</button></nav>", true],
      ["<form>" + nav + "</form>", true],
      ["<section role='form'>" + nav + "</section>", true],
      ["<span>To apply</span>" + nav, true],
      ["<nav><span>To apply</span> " + link + "</nav>", true],
      ["<nav>" + link + " to proceed</nav>", true],
      ["<nav><a href='/account/cv' role='button'>Upload CV</a></nav>", true],
      ["<nav><a href='/account/cv' onclick='return false'>Upload CV</a></nav>", true],
      ["<nav><a href='/account/cv'>Upload CV and portfolio</a></nav>", true],
      ["<nav><a href='/account/cv' aria-description='Mandatory'>Upload CV</a></nav>", true],
      ["<nav><a href='/account/cv' aria-describedby='help'>Upload CV</a></nav><p id='help' hidden>Before applying</p>", true],
      [nav.replace("a href", "a id='step' href") + "<button aria-labelledby='step'>More</button>", true],
      ["<base href='https://careers.example.invalid/'>" + nav, true],
      ["<base href='/account/cv'>" + nav.replace("/account/cv", " "), true],
      [nav + "<p>Type your salary.</p>", true],
      [nav + "<p>Upload CV</p>", true],
    ] as const) {
      extra = html;
      const result = await importFromUrl(url);
      assert.equal(!!result.descriptionTruncated, hold, url + " " + html);
      assert.equal(result.description, description);
    }
    for (const href of [
      "#cv", "/apply", "/account/cv#apply", "/account/cv?", "/profile/cv?return=apply", "/account/cv/submit",
      "//careers.example.invalid/account/cv", origin.replace("www.", "account.") + "/account/cv",
      origin.replace("https:", "http:") + "/account/cv", origin.replace("//", "//guest@") + "/account/cv",
    ]) {
      extra = nav.replace("/account/cv", href);
      assert.ok((await importFromUrl(url)).descriptionTruncated, extra);
    }
  }
});

test("import checks instructions in controls, accessible help and mixed markup without saving them", async t => {
  const url = finderUrl(0);
  let page = guest(0);
  let extra = "";
  let caption = "";
  t.mock.method(dns, "lookup", async () => [{ address: "192.0.2.1", family: 4 }]);
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    assert.equal(String(input), url);
    return new Response(page.replace('class="mds-prose"', 'class="mds-prose" ' + caption)
      .replace("</section>", "</section>" + extra));
  });
  const original = await importFromUrl(url);
  assert.ok(!original.descriptionTruncated);
  for (extra of [
    "<style>.mds-prose::after {content: 'Do not use AI.'}</style>",
    "<style>label::before {content: '*' / 'Upload a portfolio'}</style>",
    "<button>How to apply</button>",
    "<aside>By applying, you agree to make your CV searchable by all recruiters.</aside>",
    "<p aria-description='Use of AI is disallowed.'>Employer policy</p>",
    "<p>Use of <button>ChatGPT</button> is <a href='/terms'>prohibited</a>.</p>",
    "<p>Use of <button>ChatGPT</button> is <mark>prohibited</mark>.</p>",
    "<p>Use of <a href='/ai-policy' aria-label='AI'>?</a> is prohibited.</p>",
    "<p>Use of <a href='/ai-policy'><span role='img' aria-label='AI'>?</span></a> is prohibited.</p>",
    "<p>Apply online <a href='https://careers.example.invalid'>here</a>.</p>",
    "<p>Apply directly <a href='mailto:jobs@example.invalid'>here</a>.</p>",
    "<p>Please apply through the <a href='https://careers.example.invalid'>link below</a>.</p>",
    "<p>Apply now via <a href='mailto:team@example.invalid'>this link</a>.</p>",
    "<p>Complete your application using <a href='https://jobs.example.invalid'>our portal</a>.</p>",
    "<p><a href='https://careers.example.invalid'>Complete your application</a>.</p>",
    "<dl><dt>Job reference</dt><dd>HR-34/2026.</dd></dl><p>This must be quoted when applying.</p>",
    "<button>Covering letter required</button>",
    "<p>Use of <!-- --><button>ChatGPT</button><!-- --> is prohibited.</p>",
    "<p>Use of <button aria-label='ChatGPT'>?</button> is prohibited.</p>",
    "<p>No <button>artificial</button><button>intelligence</button> whatsoever.</p>",
    "<p>Apply<br><!-- --><a href='https://careers.example.invalid'>here</a></p>",
    "<p><em>Apply</em><wbr><strong><a href='mailto:hr@example.invalid'>here</a></strong></p>",
    "<p>No <span role='img' aria-label='AI'>!</span></p>",
    "<fieldset aria-describedby='terms'><legend>Use of AI</legend><button>More</button></fieldset><p hidden id='terms'>Not permitted</p>",
    "<button role='menuitem'>Remove this attachment</button>",
    "<label>Upload your CV:<input type='email' hidden></label>",
    "<label>Upload a portfolio<input type='file' hidden></label>",
    "<p>Do not <!-- --><label>Upload CV<input type='file' hidden></label></p>",
    "<p>Fields marked * are required. Upload a portfolio.</p>",
    "<label>Covering letter <img alt='is prohibited'><textarea></textarea></label>",
    "<input type='submit' value='Email your CV instead'>",
    "<div role='note' aria-description='Avoid assistance from AI.'></div>",
    "<label for='other'>Upload a<br>recent <em>port</em>folio.</label>",
    "<p>Do not use <img alt='AI'></p>",
    "<button aria-labelledby='a b'>More</button><span hidden id='a'>Do not use</span><span hidden id='b'>AI</span>",
    "<button aria-details='a'>More</button><p hidden id='a'>Upload a <b>port</b>folio</p>",
    "<button aria-label='No' aria-description='AI'>Details</button>",
    "<button aria-describedby='d'>Use of AI</button><span id='d' hidden>Not permitted</span>",
    "<a href='#policy' aria-details='d'>Use of AI</a><span id='d' hidden>Not permitted</span>",
    "<h3 aria-describedby='d'>Use of AI</h3><span id='d' hidden>Not permitted</span>",
    "<div role='heading' aria-details='d'>AI assistance.</div><span id='d' hidden>Strictly forbidden.</span>",
    "<legend aria-description='Except to draft the application.'>You may use AI.</legend>",
    "<section aria-describedby='d'>Use of AI</section><p id='d' hidden>For research only</p>",
    "<button aria-describedby='d'>Guidance</button><p id='d' hidden><img alt='No AI'></p>",
    "<button aria-details='d'>Guidance</button><p id='d' hidden>Do not use<br>Chat<b>G</b>PT.</p>",
    "<button aria-details='d'>Guidance</button><p id='d' hidden><span aria-label='No AI'>!</span></p>",
    "<p>Use of <button type='button'>ChatGPT</button> is prohibited.</p>",
    "<span>Use of </span><button>ChatGPT</button><span> is prohibited.</span>",
    "<p>No <span role='menuitem'>ChatGPT</span>.</p>",
    "<label for='missing'>Covering letter required</label>",
    "<label for='terms'>Covering letter required</label><input id='terms' type='checkbox'>",
    "<label for='birthday'>A covering letter is required.</label><input id='birthday'>",
    "<label for='upload'>Upload CV</label><input type='email' id='upload'>",
    "<label>Upload CV<textarea></textarea></label>",
    "<label for='upload'>Upload cover letter (optional)</label>",
    "<label>Upload your CV and two references<input type='file'></label>",
    "<label>Upload CV<input type='file' aria-label='CV' aria-description='Not permitted'></label>",
    "<p>Do not <label>Upload CV<input type='file'></label></p>",
    "<label for='upload'>Upload CV</label><input type='file' id='upload'> is prohibited.",
    "<p>Use of <label for='rule'>ChatGPT</label> is prohibited.</p><input type='checkbox' id='rule'>",
    "<div hidden style='display:block'>Do not use AI.</div>",
    "<button hidden style='display:none; display:inline-block !important'>How to apply</button>",
    "<a href='mailto:recruitment@example.invalid'>Apply here</a>",
    "<p>Apply <a href='mailto:recruitment@example.invalid'>here</a></p>",
    "<p>Apply <em><a href='mailto:recruitment@example.invalid'>here</a></em></p>",
    "<p><strong>Apply</strong> <a href='//careers.example.invalid'>here</a></p>",
    "<a href='https://careers.example.invalid'>Start your application</a>",
    "<a href='mailto:recruitment@example.invalid'>✉ Apply now</a>",
    "<a href='https://careers.example.invalid/apply'>Apply directly</a>",
    "<a href='//careers.example.invalid/join' aria-label='Apply now'>More</a>",
    "<div aria-describedby='a'></div><p hidden id='a'>Include your salary</p><p hidden id='a'>Example</p>",
    "<span style='display:block'>Do not use</span><span style='display:block'>Chat<b>G</b>PT</span>",
    "<textarea aria-describedby='rule'></textarea><p hidden id='rule'>Enter the job ref HR/38-2.</p>",
  ]) {
    const job = await importFromUrl(url);
    assert.ok(job.descriptionTruncated, extra);
    assert.equal(job.description, original.description);
  }
  for (extra of [
    "<style>.mds-prose::after {content: 'Benefits'}</style>",
    "<button>Apply now</button><label for='cv'>Upload your CV *</label>",
    "<p>Research with <button>ChatGPT</button> is <a href='/terms'>encouraged</a>.</p>",
    "<p>Apply online <a href='#application-form'>here</a>.</p>",
    "<p>Apply now. <a href='https://careers.example.invalid'>Our other vacancies</a></p>",
    "<a href='/apply'>Apply now</a><a href='mailto:help@example.invalid'>Contact us</a>",
    "<p>Fields marked * are required</p><label>Upload your CV:<input type='file' hidden></label>",
    "<p>All fields marked with * are required.</p><label>Upload CV<input type='file' style='display:none'></label>",
    "<label for='picked'>Upload your CV: *</label><input id='picked' type='file' hidden>",
    "<label>Covering letter <img alt='required'><textarea></textarea></label>",
    "<p>Apply<br><!-- --><a href='/apply'>here</a></p>",
    "<p>Contact us<br><a href='mailto:hr@example.invalid'>here</a> for information.</p>",
    "<p>Research with <!-- --><button>ChatGPT</button><!-- --> is encouraged.</p>",
    "<label for='upload'>Upload CV</label><input type='file' id='upload'>",
    "<label>Upload your CV*<input type='file'></label>",
    "<section aria-label='Contact details'><span>Required</span><label>Upload CV<input type='file'></label></section>",
    "<label>Upload cover letter (optional)<input type='file'></label>",
    "<input type='file' aria-label='Upload your résumé'>",
    "<label>Write a cover letter (optional)<textarea></textarea></label>",
    "<h3 aria-describedby='d'>Use of AI</h3><span id='d' hidden>Our research team.</span>",
    "<textarea aria-describedby='rule'></textarea><p hidden id='rule'>A covering letter is required.</p>",
    "<input type='file' aria-label='CV' aria-description='Required'>",
    "<button style='display:none'>How to apply</button>",
    "<div style='display:none !important;display:flex'><button>How to apply</button></div>",
    "<a href='#application-form'>Apply here</a><a href='/apply'>Apply now</a>",
    "<a href='mailto:hr@example.invalid'>Enquiries</a><a href='https://example.invalid'>More information</a>",
    "<button>Apply</button><a href='mailto:hr@example.invalid'>Enquiries only</a>",
    "<a href='mailto:alerts@example.invalid'>Apply for email alerts</a>",
    "<a href='https://services.example.invalid'>Apply online for job alerts</a>",
    "Apply <a href='mailto:alerts@example.invalid'>for email alerts</a>",
    "<a href='/apply'>Start your application</a>",
    "<label>Covering letter required<textarea></textarea></label>",
    "<input value='Do not use AI.'><textarea>Do not use AI.</textarea>",
    "<input aria-labelledby='a'><p id='a'><textarea>Do not use AI.</textarea></p>",
    "<button aria-details='a'>Enquiries</button><p id='a' hidden><input value='Do not use AI.'></p>",
    "<span hidden>Upload a portfolio.</span><button hidden>How to apply</button>",
    "<dl><dt>Job reference</dt><dd>HR-23/41</dd><dt>Salary</dt><dd>Not disclosed</dd></dl>",
  ]) {
    assert.ok(!(await importFromUrl(url)).descriptionTruncated, extra);
  }
  // Even with identical text inside the verified advert, the destination may change.
  for (const prefix of ["Please apply through the ", "Apply now via ", "Complete your application using "]) {
    for (const href of ["#application-form", "mailto:jobs@example.invalid", "https://careers.example.invalid"]) {
      const tail = prefix + "link below.";
      page = guest(0).replaceAll(description, description + " " + tail)
        .replace(tail + "</p></div>", prefix + "<a href='" + href + "'>link below</a>.</p></div>");
      extra = "";
      assert.equal(!!(await importFromUrl(url)).descriptionTruncated, href !== "#application-form", prefix + href);
    }
  }
  page = guest(0);
  caption = "aria-describedby='inside'";
  extra = "<p hidden id='inside'>Supply two references.</p>";
  assert.ok((await importFromUrl(url)).descriptionTruncated);
  // The visible description agrees with the structured posting in every
  // case. Only the combination with omitted words can change the result.
  for (const [ending, icon, help, hold] of [
    [" No", "AI", "", true],
    [" Do not use", "AI", "", true],
    [" Please submit your", "", "portfolio", true],
    [" Use of AI", "", "Not permitted.", true],
    [" Use of AI", "", "Our research team.", false],
    [" Please submit your CV.", "Company logo", "Job description", false],
  ] as const) {
    const text = description + ending;
    page = guest(0).replaceAll(description, text)
      .replace("</p></div></section>", (icon ? " <img alt='" + icon + "'>" : "") + "</p></div></section>");
    extra = "<p hidden id='inside'>" + help + "</p>";
    const result = await importFromUrl(url);
    assert.equal(!!result.descriptionTruncated, hold, ending + icon + help);
    assert.equal(result.description, text);
  }
  // Naming the form or the description must not reclassify the
  // already captured document request as a new instruction.
  page = guest(0).replace("<main>", '<main aria-label="Job details">')
    .replace("<form ", '<form title="Your application" ')
    .replaceAll(description, description + " Please submit your CV.");
  extra = "<p hidden id='inside'>Job description</p>";
  const labelled = await importFromUrl(url);
  assert.ok(!labelled.descriptionTruncated);
  assert.equal(labelled.description, description + " Please submit your CV.");
  // Repeating a small hidden target must not multiply page-sized inputs.
  caption = "aria-describedby='" + "inside ".repeat(101) + "'";
  extra = "<p hidden id='inside'>" + "x".repeat(1000) + "</p>";
  assert.ok((await importFromUrl(url)).descriptionTruncated);
});

test("redirected imports check the resolved board and keep the submitted link", async t => {
  let source = "";
  let target = "";
  let page = "";
  t.mock.method(dns, "lookup", async () => [{ address: "192.0.2.1", family: 4 }]);
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    if (String(input) === source) return new Response(null, { status: 302, headers: { Location: target } });
    assert.equal(String(input), target);
    return new Response(page);
  });
  for (target of [finderUrl(0), "https://www.nijobs.com/job/900001102"]) {
    const advert = '<script type="application/ld+json">' + posting(0) + '</script><main>' +
      '<section id="job-description"><div class="mds-prose">' + description + "</div></section>";
    for (source of [new URL("/go/1452", target).href, "https://click.example.invalid/123", target.replace("https:", "http:")]) {
      for (const [notice, hold] of [
        ["<aside>We welcome applications.</aside>", false],
        ['<a href="' + new URL("/apply", target).href + '">Apply now</a>', false],
        ["<aside>Do not use AI.</aside>", true],
        ["<div aria-label='Do not use AI.'>Applicant guidance</div>", true],
        ["<footer>Any use of AI will invalidate the application.</footer>", true],
      ] as const) {
        page = advert + notice + "</main>";
        const result = await importFromUrl(source);
        assert.equal(result.url, source);
        assert.equal(result.applyUrl, target);
        assert.equal(result.description, description);
        assert.equal(!!result.descriptionTruncated, hold, source + " " + notice);
      }
      page = advert.replace("</div>", " Different wording.</div>") + "</main>";
      assert.ok((await importFromUrl(source)).descriptionTruncated);
    }
    source = new URL("/job/900001199", target).href;
    page = advert + "</main>";
    assert.ok((await importFromUrl(source)).descriptionTruncated, "a different direct listing");
  }
});
