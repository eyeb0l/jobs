import assert from "node:assert/strict";
import { test } from "node:test";
import { advertDocuments, chooseDocuments, documentPassages } from "../../src/lib/matching/documents";

const offers = [
  "We can offer visa sponsorship and help with UK visa applications",
  "Unfortunately we are unable to provide work visa sponsorship or support visa applications for this post",
  "At present, we cannot support new visa applications",
  "Sponsorship: We are able to assist with visa applications for this role",
  "If you require a workplace adjustment or accommodation during the recruitment and selection process, including help at interview, please email access@example.org",
  "Should you have a disability and need extra support with your application, contact our recruitment team",
  "If you encounter technical problems completing your application or need a reasonable adjustment to apply, please contact us at access@example.org",
  "Please let us know if you need assistance during our selection process because of a disability",
  "You can email access@example.org if you would like help with the online application form",
  "Email access@example.org for help submitting your application",
  "If you need advice preparing your application, please contact the support team",
  "You may let us know when you apply if you need help at interview",
  "Please contact us if you need the application pack in large print",
  "We can provide assistance with completing your application",
  "Our recruitment team can help you complete the online application form",
  "We offer adjustments to applicants with a disability to take part in our selection process and to perform the duties",
  "We ensure candidates with disabilities are offered reasonable adjustments to participate in the recruitment process, to perform the essential duties and to access benefits",
  "If you prefer, feel free to complete your application in your first language, we can translate it for you",
  "If it makes applying easier, you may write the application form in your preferred language",
  "You are welcome to submit your application in any language",
  "We encourage applications from everyone, including but not limited to people with disabilities, women and members of under-represented groups",
  "As an equal opportunities employer, we welcome applications from people of all ages, gender identities and sexual orientations",
];

function review(text: string, authorship = false) {
  const plan = advertDocuments(text);
  assert.equal(plan.packets, "review", text);
  if (authorship) assert.equal(plan.packets === "review" && plan.reason, "authorship", text);
  for (const field of ["absent", "optional", "required"] as const) {
    assert.equal(chooseDocuments(plan, field), "review", text);
  }
  const evidence = documentPassages(text, plan);
  assert.ok(evidence.length, text);
  return evidence.map(({ start, end }) => text.slice(start, end));
}

test("offers of support, language choices and inclusive invitations leave the document decision intact", () => {
  for (const offer of offers) {
    const joined = offer + "\n• Submit your CV and cover letter";
    assert.equal(advertDocuments(joined).packets, "both", joined);
    for (const request of ["", "Send your CV.", "Please submit your CV and cover letter.", "No cover letters."]) {
      for (const text of [offer + ". " + request, request + "\n" + offer]) {
        assert.deepEqual(advertDocuments(text), advertDocuments(request), text);
      }
    }
  }
});

test("an offer cannot absorb another task, even when the board loses the break", () => {
  for (const offer of offers) {
    for (const task of ["Please give your notice period", "Email your application to jobs@example.org", "Do not use AI"]) {
      for (const gap of [". ", "\n• ", " "]) {
        for (const text of [offer + gap + task, task + gap + offer]) {
          const evidence = review(text, task.includes("AI"));
          assert.ok(evidence.some(fragment => fragment.includes(task)), text);
        }
      }
    }
  }
});

test("applicants can still be asked for an answer, evidence, a translation or another route", () => {
  for (const task of [
    "We can help with visa applications if you supply a copy of your passport.",
    "We cannot support visa applications, so include a scan of your work permit.",
    "We can offer visa sponsorship and need you to declare your immigration status.",
    "We cannot sponsor visa applications. Record the date your permit expires.",
    "Please tell us whether you need adjustments.",
    "Please confirm if you need assistance.",
    "Let us know when you apply if you need assistance with interviews.",
    "Please let us know if you need an adjustment to apply in your application.",
    "If you need support, let us know now.",
    "You must let us know when you apply if you need help at interview.",
    "If you need an adjustment, please indicate it on the application form.",
    "If you have a disability, you must contact us before applying.",
    "If you need help submitting your application, email your CV to jobs@example.org.",
    "If you need assistance, please email access@example.org to request an application pack.",
    "If you need advice on preparing your application, upload references and contact us.",
    "Email access@example.org for a registration code before applying.",
    "If you need an alternative format, please submit the form by email.",
    "Applicants with disabilities are given adjustments to participate in selection and must submit a declaration.",
    "We offer adjustments to applicants with a disability who provide evidence with their application.",
    "If asked, email your application to jobs@example.org.",
    "You may complete the application in your preferred language if you attach a certified translation.",
    "You must complete the application form in English.",
    "We welcome applications from everyone, including you if you submit references.",
    "We encourage applications from people with disabilities, please complete the monitoring form.",
    "We encourage you to apply and describe how your experience meets the criteria.",
  ]) review(task);
  for (const rule of [
    "Let us know if you used AI to complete your application.",
    "If you need assistance, do not have someone else write your application.",
    "You may write your application in your first language, but you must translate it yourself.",
    "We offer adjustments to participate in recruitment and to complete the application without outside help.",
    "We welcome applications from all backgrounds, written without outside help.",
  ]) review(rule, true);
});
