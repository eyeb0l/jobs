import assert from "node:assert/strict";
import { test } from "node:test";
import { advertText, documentsIn } from "../../src/lib/matching/advert-clauses";
import { applicationTask } from "../../src/lib/matching/application-tasks";
import { advertDocuments, documentPassages } from "../../src/lib/matching/documents";

function task(text: string) {
  return applicationTask(documentsIn(advertText(text)));
}

test("each task needs its own action, object or consequence at this stage", () => {
  for (const [reason, instruction, ordinary] of [
    ["delivery", "Book a visit before pressing Apply", "You can arrange a visit before applying"],
    ["delivery", "All applicants must telephone us first", "You must call the customer back within two hours"],
    ["delivery", "Applications accepted at the recruitment desk", "Applications received by the closing date will be considered"],
    ["delivery", "The only route is our careers site", "Regular attendance at the office is essential"],
    ["delivery", "Telephone bookings for a registration slot are essential", "We can arrange a telephone call if required"],
    ["response", "Select your preferred days below", "Select Apply below"],
    ["response", "Rank the branches in order of preference", "You will record bookings for both branches"],
    ["response", "Tick both acknowledgements", "We will check the terms of the contract"],
    ["response", "Read and accept the privacy notice", "Our privacy notice is available below"],
    ["response", "Enter two dates you could attend", "Record dates of upcoming hearings"],
    ["response", "Choose two interview slots", "Choose Apply here"],
    ["response", "Rank the three teams in order of preference", "You will rank teams at the end of each season"],
    ["response", "Account for any gaps in employment", "Account for any gaps in the stock records"],
    ["response", "Tick the days you are able to work", "You may choose your shifts at induction"],
    ["response", "Record your salary expectations in the text box", "You will record customer preferences in our system"],
    ["format", "Mask your photograph before submitting", "We remove your name before shortlisting"],
    ["format", "Use your candidate number instead of your surname", "We use initials on internal reports"],
    ["format", "Keep your application to three sides", "Keep each committee report to three sides"],
    ["unclear", "Photocopies of qualifications are required", "Photocopies of qualifications are required at interview"],
    ["unclear", "If you trained overseas, append a certified translation", "At interview, please supply proof of registration"],
    ["unclear", "Submissions lacking a scan of your licence will be screened out", "You must have a valid licence"],
    ["unclear", "Anyone leaving the availability field blank will be excluded", "You will process invoices missing an order number"],
  ] as const) {
    assert.equal(task(instruction), reason, instruction);
    assert.equal(task(ordinary), undefined, ordinary);
  }
});

test("requests for a response or another route can use an unfamiliar object", () => {
  for (const [request, notice] of [
    ["The file we receive has to open in Word", "The file we receive is scanned before shortlisting"],
    ["Would you mind identifying your two preferred departments", "We will select two departments to visit at induction"],
    ["We need your ideas for our first campaign", "We need your ideas and enthusiasm"],
    ["Your bid for the residency should come with a proposed budget", "We manage budgets for three residencies"],
    ["A translation is needed alongside the original", "You will work with a translator"],
    ["Please text the word NIGHT to the number below", "We will text a reminder to this number"],
    ["Text SHIFT to 80123 to reserve a place", "You will text a code to the number on file"],
    ["To get your name on our list, send a message to the branch", "Your shifts can be discussed at interview"],
    ["Your response has to explain your choice", "We will explain our choice in writing"],
    ["We would like to see a rough breakdown of costs", "You will provide technical support for our customers"],
    ["Put the code next to your name in the box", "Name badges are provided"],
    ["Choose the days you would prefer", "You may choose your own days once you start"],
    ["Quote ALDER when getting in touch", "You will quote for the cost of roofing"],
    ["Please mark the mornings you could work", "Select the most cost effective options for each customer"],
    ["Your answer goes in the comments field", "You must be comfortable working in the field at all times"],
    ["We need a report on the work you plan to do", "We need a writer who can produce reports"],
    ["You should record a narration of your story", "Record customer names and contact information"],
    ["Make sure we can see how you meet our criteria", "Make sure our systems do what customers need"],
    ["Visit our site to submit an entry", "Visit our website to learn more about us"],
  ]) {
    for (const [prefix, allowed] of [
      ["", "either"], ["You will work closely with clients • ", "either"],
      ["No cover letters. ", "cv"], ["Send your CV and cover letter. ", "both"],
    ] as const) {
      const text = prefix + request;
      const plan = advertDocuments(text);
      assert.equal(plan.packets, "review", text);
      assert.equal(plan.requested, allowed === "both", text);
      assert.equal(plan.letterRefused, allowed === "cv", text);
      assert.ok(documentPassages(text, plan).some(({ start, end }) => text.slice(start, end).includes(request)), text);
      const control = prefix + notice;
      assert.equal(advertDocuments(control).packets, allowed, control);
    }
  }
});

test("a folded notice cannot lend an actor, timing or optionality to a separate task", () => {
  for (const [notice, instruction] of [
    ["The role involves supporting healthcare staff", "Call the unit first to get an application number"],
    ["Our team supports administrative staff", "Reply with your salary expectations"],
    ["Contact us if you have questions", "Arrange a visit before pressing Apply"],
    ["For an informal chat please ring us", "All applicants must telephone us first"],
    ["You may contact us for further information", "Use our company portal"],
    ["Click the Apply button below", "Enter your years of relevant experience below"],
    ["Part-time hours can be discussed at interview", "Append evidence of your qualification"],
    ["At interview, you will be asked to sign the declaration", "Type your initials beside each condition"],
    ["After shortlisting, we will contact referees", "Tick both acknowledgements before continuing"],
  ]) {
    assert.equal(task(notice), undefined, notice);
    for (const [first, second] of [[notice, instruction], [instruction, notice]]) {
      for (const join of [" ", "\n• "]) {
        const text = first + join + second;
        assert.ok(task(text), text);
        assert.equal(advertDocuments(text).packets, "review", text);
      }
    }
  }
});

test("a second action has to own its object, deadline and invitation", () => {
  for (const [fact, demand] of [
    ["You will review evidence of fraud", "Address the selection criteria"],
    ["You will write reports for customers", "Cite the vacancy reference on your submission"],
    ["You will help with orders", "In-store applications only"],
    ["You will write reports for customers", "Omitting a work sample will disqualify you"],
    ["You will prepare reports for clients", "Your submission must not reveal your identity"],
    ["You may use AI", "Applications composed by a computer will be binned"],
    ["You will teach visitors how to use our software", "Applications by hand only"],
    ["You will teach visitors how to use our software", "Applications composed by a computer will be binned"],
    ["Our staff review each condition with you at induction", "Tick both acknowledgements"],
    ["We will verify your identity at interview", "You must show your right to work"],
    ["We will confirm your start date at interview", "Nominate two referees"],
    ["You can arrange a visit with the team if you wish", "Arrange a visit before pressing Apply"],
    ["You can arrange a visit with the team if you wish", "Ring the recruiter first"],
    ["If you need an adjustment at interview, please let us know", "Ring the recruiter first"],
  ]) {
    assert.equal(advertDocuments(fact).packets, "either", fact);
    for (const text of [fact + " • " + demand, demand + " " + fact]) {
      const policy = advertDocuments(text);
      assert.equal(policy.packets, "review", text);
      if (demand.includes("computer")) assert.equal(policy.reason, "authorship", text);
      assert.ok(documentPassages(text, policy).some(({ start, end }) => text.slice(start, end).includes(demand)));
    }
  }
  // When a page is flattened the inserted control can interrupt the
  // employer's sentence. Only the verification is scheduled for later.
  for (const task of ["Enter your date of birth below", "Nominate two referees", "Attach proof of address"]) {
    const text = "We will verify " + task + " your identity at interview";
    assert.equal(advertDocuments(text).packets, "review", text);
  }
  assert.equal(advertDocuments("Apply directly through this page").packets, "either");
  assert.equal(advertDocuments("Apply directly through our own site").packets, "review");
});

test("a ban on writing in the letter box only governs that field", () => {
  const ban = "Do not write anything in the box marked “Add a cover message”";
  assert.equal(task(ban), undefined);
  assert.equal(advertDocuments("Please attach a CV. " + ban + ".").packets, "cv");
  assert.equal(task(ban + " • Enter your preferred shift below"), "response");
});

test("short directions can still require a different way to apply", () => {
  for (const [instruction, ordinary] of [
    ["Phone first", "You may phone for more information"],
    ["Register first", "Visitors must register with reception"],
    ["Use our company portal", "You will use our company portal to book leave"],
    ["Use the online portal", "Visit our careers site for a full job description"],
    ["Collect a form from your nearest branch", "You will collect forms on behalf of clients"],
    ["We require prior contact with the manager", "Our manager is available to answer questions"],
    ["Prior registration required", "Professional registration is required"],
    ["Post to the office", "We will post to the office"],
    ["Also post a signed copy to reception", "We will post a copy to you"],
    ["Text your full name to the manager", "You will text appointment reminders to clients"],
    ["Attendance at an open day is compulsory", "Attendance at monthly meetings is compulsory"],
  ]) {
    assert.equal(task(instruction), "delivery", instruction);
    assert.equal(task(ordinary), undefined, ordinary);
    for (const text of [instruction, "Send your CV. " + instruction, instruction + " • A cover letter is required"]) {
      assert.equal(advertDocuments(text).packets, "review", text);
    }
  }
});

test("a checklist can stop submission without changing an independent letter refusal", () => {
  const ban = "Do not attach a cover letter.";
  const extra = "Enter your hourly rate below.";
  for (const text of [ban + " " + extra, extra + " " + ban]) {
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "review", text);
    assert.equal(plan.letterRefused, true, text);
    assert.equal(plan.requested, false, text);
  }
});

test("an application deadline can qualify a task described as due before interview", () => {
  const task = "Complete the questionnaire before interview.";
  const evidence = "You must supply two references before interview.";
  for (const pair of [
    [task, "Do so before clicking Apply."],
    [task, "Do so now."],
    [evidence, "Please do so before submitting your application."],
    [evidence, "Please do this as part of your application."],
    ["Before applying.", task],
  ]) {
    const text = "Send a CV. " + pair.join("\r\n");
    const plan = advertDocuments(text);
    assert.equal(plan.packets, "review", text);
    assert.deepEqual(documentPassages(text, plan).map(p => text.slice(p.start, p.end)), pair, text);
  }
  for (const text of [task, evidence, task + " Do so at interview.", task + " You may do so now if you prefer.",
    "Before applying. We will ask for references at interview.", "Do so now."]) {
    assert.equal(advertDocuments("Send a CV. " + text).packets, "either", text);
  }
});

test("booking a later event can be a prerequisite for applying", () => {
  for (const instruction of ["Book a slot at the assessment centre", "Select a slot at the assessment centre",
    "You must call us to reserve your place at the assessment centre"]) {
    for (const text of ["Before clicking Apply, " + instruction, instruction + " before pressing the Apply button"]) {
      assert.ok(task(text), text);
      assert.equal(advertDocuments("Send your CV. " + text).packets, "review", text);
    }
  }
  assert.equal(task("At interview, please select a slot at the assessment centre"), undefined);
});

test("short instructions can request a response without naming the application", () => {
  for (const [task, control] of [
    ["Outline a recent challenge", "At interview, please describe a recent challenge"],
    ["Summarise what attracted you", "You can explain what happens when a payment fails"],
    ["Present one example of your writing", "We will present an example of our work"],
    ["Introduce yourself in a short paragraph", "Introduce yourself to your team at induction"],
    ["Type a single digit", "Type of contract: temporary"],
    ["Enter X as your answer", "You will enter bookings in the diary"],
    ["Write down your start date", "Write code that meets our standards"],
    ["In the box below, add some notes", "Click the Apply button below"],
    ["What did you achieve? Answer here", "Answer customer queries in writing"],
    ["Name the person who referred you", "We will let you know who to contact"],
    ["Sign off with your surname", "Our team will sign off the project"],
    ["Affix your initials below", "We will add a signature to the last sheet"],
    ["Lodge your application with the recruitment desk", "Check the post room for deliveries"],
    ["Ring our recruiter first", "Feel free to ring our recruiter for more information"],
  ]) {
    const intro = "Please submit your CV and a covering letter. ";
    assert.equal(advertDocuments(intro + control).packets, "both", control);
    for (const text of [task, intro + task, task + ". " + intro]) {
      assert.equal(advertDocuments(text).packets, "review", text);
    }
  }
});

test("an interview callback does not excuse another action by the applicant", () => {
  for (const callback of [
    "After you apply, we will phone you to arrange an interview",
    "We will get in touch to arrange an interview",
    "The panel will contact you to book an interview",
  ]) {
    assert.equal(advertDocuments("Please upload your CV. " + callback).packets, "either", callback);
    for (const separator of [" and you must ", ". Please "]) {
      const text = callback + separator + "book your test online.";
      assert.equal(advertDocuments(text).packets, "review", text);
    }
  }
});

test("a prerequisite is actionable even when an ordinary CV request comes first or last", () => {
  for (const instruction of [
    "You will be asked to supply the names of two referees.",
    "The hiring committee would like three examples from your last role.",
    "You must receive an ID from our team before applying.",
    "Take a short test before submitting your application.",
    "An idea of your preferred working hours would be helpful.",
    "A valid AccessNI check must be uploaded.",
    "Our hiring manager cannot process unsigned applications.",
    "Use the message to confirm availability.",
    "All submissions are to be made through the portal.",
    "Only applications including a headshot will progress.",
    "Your application must be made in Welsh.",
    "We need two copies of each document.",
    "Make your name the subject of your email.",
    "Please tick to confirm.",
    "Sign off with the word BLUE.",
  ]) {
    for (const text of [instruction, "Upload your CV. " + instruction, instruction + " Send a CV and covering letter."]) {
      assert.equal(advertDocuments(text).packets, "review", text);
    }
  }
});

test("contact and registration instructions require the applicant to act", () => {
  for (const [instruction, ordinary] of [
    ["You must email HR first", "You can email HR first if you have questions"],
    ["Applicants must email the recruitment team first", "You will receive an email with a registration code"],
    ["Call reception first", "The recruitment team will call reception first"],
    ["Registration on our recruitment portal is mandatory", "Professional registration with the council is mandatory"],
    ["Register on our portal first", "You may register on our portal for job alerts"],
    ["You must be registered before pressing Apply", "Candidates must be registered nurses before applying"],
    ["Use our recruitment site", "Visit our recruitment site for more information"],
    ["Use the employer’s portal", "You will use our recruitment site to manage advertisements"],
    ["Use the form on our website", "You will use the form on our website to manage customer accounts"],
    ["Make sure you fill in the other fields", "At interview, you will fill in the remaining fields"],
  ]) {
    assert.equal(task(ordinary), undefined, ordinary);
    assert.equal(advertDocuments("Send a CV. " + ordinary).packets, "either", ordinary);
    for (const text of [instruction, instruction + " • For more information, please contact us"]) {
      assert.ok(task(text), text);
      assert.equal(advertDocuments("Send a CV. " + text).packets, "review", text);
    }
  }
});
