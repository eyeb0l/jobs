import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.JOBS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-autofill-"));
process.env.JOBS_AI_PROVIDER = "mock";
for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];

const { AutofillRequestSchema, FormFieldSchema, answerForm, isQuestion, matchField } = await import("../../src/lib/autofill");
const { createApiToken, setTokenAutofill, tokenFromRequest } = await import("../../src/lib/api-tokens");
const { requireAutofillToken } = await import("../../src/lib/extension-api");
const { findForApplicationPage, insertJob, getJob } = await import("../../src/lib/jobs");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { emptyProfile, CvSchema } = await import("../../src/lib/types");
const { createDocument, deleteDocument } = await import("../../src/lib/documents");

const profile = {
  ...emptyProfile(),
  fullName: "Aoife Mary McCann",
  email: "aoife@example.com",
  phone: "07700 900123",
  town: "Belfast",
  postcode: "BT1 1AA",
  region: "Northern Ireland",
  linkedin: "https://linkedin.com/in/aoife",
  rightToWork: "british_irish" as const,
  drivingLicence: "full" as const,
  noticePeriod: "One month",
  willingToRelocate: false,
};
const cv = CvSchema.parse({
  summary: "Data analyst with public-sector reporting experience.",
  experience: [
    { id: "r1", employer: "Ulster Widgets", title: "Data Analyst", location: "Belfast", start: "2022", end: "Present", bullets: [{ id: "b1", text: "Built Power BI dashboards used by 40 managers." }] },
    { id: "r2", employer: "NI Water", title: "Reporting Assistant", location: "Belfast", start: "2019", end: "2022", bullets: [] },
  ],
  skills: [{ id: "s1", name: "SQL", category: "" }],
});

const field = (f: Record<string, unknown>) => FormFieldSchema.parse({ key: "k", kind: "text", ...f });
const yesNo = [
  { value: "1", label: "Yes" },
  { value: "0", label: "No" },
];
const value = (f: Record<string, unknown>) => {
  const m = matchField(field(f), profile, cv);
  return m && "value" in m ? m.value : m && "skip" in m ? `skip: ${m.skip}` : null;
};

test("contact fields are filled from the profile by autocomplete, label or attribute", () => {
  assert.equal(value({ label: "First name", hints: "job_application[first_name]" }), "Aoife");
  assert.equal(value({ label: "Surname" }), "Mary McCann");
  assert.equal(value({ label: "", autocomplete: "family-name" }), "Mary McCann");
  assert.equal(value({ label: "Name", hints: "job_application[name]" }), "Aoife Mary McCann");
  assert.equal(value({ label: "Email address", kind: "email" }), "aoife@example.com");
  assert.equal(value({ label: "Mobile" , kind: "tel" }), "07700 900123");
  assert.equal(value({ label: "Postcode" }), "BT1 1AA");
  assert.equal(value({ label: "Town / city" }), "Belfast");
  assert.equal(value({ label: "LinkedIn profile", kind: "url" }), "https://linkedin.com/in/aoife");
  assert.equal(value({ label: "Country", kind: "select", options: [{ value: "IE", label: "Ireland" }, { value: "GB", label: "United Kingdom" }] }), "GB");
  // Country comes from where you live, not the places you'd accept a job.
  const dublin = matchField(field({ label: "Country" }), { ...profile, town: "Dublin", region: "Leinster", locations: ["Northern Ireland"] }, cv);
  assert.ok(dublin && "value" in dublin && dublin.value === "Ireland");
  assert.equal(value({ label: "Current job title" }), "Data Analyst");
  assert.equal(value({ label: "First name", autocomplete: "off" }), "Aoife");
  assert.equal(value({ label: "Current employer" }), "Ulster Widgets");
  assert.equal(value({ label: "Notice period" }), "One month");
  // The phone number is stored whole, so its parts aren't filled with it.
  assert.equal(value({ label: "", kind: "tel", autocomplete: "tel-national" }), "07700 900123");
  for (const f of [{ label: "", kind: "tel", autocomplete: "tel-country-code" }, { label: "Extension", kind: "tel" }, { label: "Country code", kind: "select", options: [{ value: "44", label: "+44" }] }])
    assert.match(value(f)!, /^skip: Your phone number is stored as one number/);
  // Not personal names, and not someone else's contact details.
  assert.equal(value({ label: "Company name" }), null);
  assert.match(value({ label: "Emergency contact email", kind: "email", autocomplete: "email" })!, /^skip: This asks for someone else's details/);
  assert.match(value({ label: "Previous employer telephone", kind: "tel" })!, /^skip: This asks for someone else's details/);
  assert.match(value({ label: "Line manager name" })!, /^skip: This asks for someone else's details/);
  // A plain "Email" inside an "Emergency contact" fieldset is someone else's too.
  assert.match(value({ label: "Email", kind: "email", section: "Emergency contact" })!, /^skip: This asks for someone else's details/);
  assert.match(value({ label: "Name", section: "Emergency contact" })!, /^skip: This asks for someone else's details/);
  assert.equal(value({ label: "Email", kind: "email", section: "Your details" }), "aoife@example.com");
  assert.match(value({ label: "Website" })!, /^skip: Website isn't in your profile/);
});

test("eligibility questions use the profile's right to work, licence and relocation", () => {
  assert.equal(value({ label: "Do you have the right to work in the UK?", kind: "radio", options: yesNo }), "1");
  assert.equal(value({ label: "Will you require visa sponsorship?", kind: "select", options: yesNo }), "0");
  assert.equal(value({ label: "Are you eligible to work in the UK without sponsorship?", kind: "radio", options: yesNo }), "1");
  assert.equal(value({ label: "Can you work in the UK without sponsorship?", kind: "radio", options: yesNo }), "1");
  // Questions about restrictions (or in the negative) could flip yes/no, so they aren't answered by code.
  assert.equal(value({ label: "Do you have any restrictions on your right to work in the UK?", kind: "radio", options: yesNo }), null);
  assert.equal(value({ label: "Do you not have the right to work in the UK?", kind: "radio", options: yesNo }), null);
  // Right to work is stored for the UK only.
  assert.match(value({ label: "Are you authorized to work in the United States?", kind: "radio", options: yesNo })!, /^skip: Your profile records your right to work in the UK only/);
  assert.match(value({ label: "Will you require sponsorship to work in Canada?", kind: "radio", options: yesNo })!, /^skip:/);
  assert.equal(value({ label: "Do you have the right to work in Northern Ireland?", kind: "radio", options: yesNo }), "1");
  assert.equal(value({ label: "Do you hold a full UK driving licence?", kind: "select", options: yesNo }), "1");
  assert.equal(value({ label: "Are you willing to relocate?", kind: "text" }), "No");
  assert.match(value({ label: "Do you require relocation assistance?", kind: "radio", options: yesNo })!, /^skip: Your profile says whether you'd relocate/);
  for (const label of ["Do you have a clean driving licence?", "Do you have any points on your driving licence?", "How long have you held a full UK driving licence?", "Do you hold a category C1 driving licence?"])
    assert.match(value({ label, kind: "radio", options: yesNo })!, /^skip: Your profile only records whether you hold a full licence/, label);
  const unknown = matchField(field({ label: "Do you have the right to work in the UK?", kind: "radio", options: yesNo }), { ...profile, rightToWork: "unspecified" }, cv);
  assert.ok(unknown && "skip" in unknown);
});

test("sensitive questions, salary and consent boxes are always left for you", () => {
  for (const label of ["Gender", "Ethnic origin", "Do you consider yourself to have a disability?", "Community background", "Date of birth", "Do you have any unspent criminal convictions?", "What are your salary expectations?", "Sexual orientation"]) {
    assert.match(value({ label, kind: "select", options: yesNo }) ?? "", /^skip:/, label);
  }
  assert.match(value({ label: "I agree to the privacy policy", kind: "checkbox", options: [{ value: "on", label: "I agree to the privacy policy" }] })!, /^skip: Consent/);
  assert.match(value({ label: "Address line 1" })!, /^skip: Your street address/);
  assert.match(value({ label: "Town of birth" })!, /^skip: Nationality/);
  assert.match(value({ label: "City of birth" })!, /^skip: Nationality/);
});

test("open questions go to the model; short unknown fields don't", () => {
  assert.equal(isQuestion(field({ label: "Tell us about your experience with SQL", kind: "textarea" })), true);
  assert.equal(isQuestion(field({ label: "Why do you want to work here?" })), true);
  assert.equal(isQuestion(field({ label: "Do you have a degree?", kind: "radio", options: yesNo })), true);
  assert.equal(isQuestion(field({ label: "Middle name" })), false);
  assert.equal(isQuestion(field({ label: "Start date", kind: "date" })), false);
  // A long question that mentions a contact word isn't mistaken for that field.
  assert.equal(value({ label: "Please state why you are interested in this role", kind: "textarea" }), null);
});

test("answerForm fills profile fields by code and grounded answers from the CV, never contact details via the model", async () => {
  saveProfile(profile);
  saveCv(cv);
  const jobId = insertJob(
    { source: "manual", externalId: null, url: "https://jobs.lever.co/acme/abc-123", applyUrl: null, title: "BI Analyst", company: "Acme", location: "Belfast", remote: "hybrid", description: "We want Power BI and SQL." },
    { triage: "saved", locationOk: true, filterReason: null, prescore: 50, coverLetterRequested: null },
  );
  const job = getJob(jobId)!;
  const req = AutofillRequestSchema.parse({
    url: "https://jobs.lever.co/acme/abc-123/apply",
    jobId,
    fields: [
      { key: "a", kind: "text", label: "Full name" },
      { key: "b", kind: "email", label: "Email" },
      { key: "c", kind: "textarea", label: "Describe your experience building dashboards", maxLength: 2000 },
      { key: "d", kind: "textarea", label: "Cover letter" },
      { key: "e", kind: "select", label: "Gender", options: [{ value: "f", label: "Female" }] },
      { key: "f", kind: "radio", label: "Do you have a degree?", options: yesNo },
      { key: "g", kind: "textarea", label: "Explain your approach in fewer than 10 characters", maxLength: 10 },
    ],
  });
  const before = await answerForm(req, job);
  const by = Object.fromEntries(before.fields.map((f) => [f.key, f]));
  assert.equal(by.a!.value, "Aoife Mary McCann");
  assert.equal(by.a!.source, "profile");
  assert.equal(by.b!.value, "aoife@example.com");
  assert.equal(by.c!.source, "ai");
  assert.equal(by.c!.value, "Built Power BI dashboards used by 40 managers.");
  assert.deepEqual(by.c!.flags, []);
  assert.match(by.c!.basis[0]!, /Power BI dashboards/);
  assert.equal(by.d!.source, "none");
  assert.match(by.d!.note, /Write a cover letter/);
  assert.equal(by.e!.source, "none");
  assert.equal(by.f!.source, "none");
  assert.match(by.f!.note, /^Needs you/);
  assert.ok(by.g!.flags.some((x) => x.severity === "error" && /allows 10/.test(x.message)));
  // Profile values are held to the box's limit too.
  const shortBox = (await answerForm({ fields: [FormFieldSchema.parse({ key: "n", kind: "text", label: "Full name", maxLength: 10 })] }, job)).fields[0]!;
  assert.equal(shortBox.value, "Aoife Mary McCann");
  assert.match(shortBox.flags[0]!.message, /17 characters, but the form allows 10/);

  // With a cover letter for the job, the cover-letter box gets it.
  const letterDoc = (flags: { kind: "no_source"; severity: "error"; message: string }[]) => ({
      kind: "cover_letter" as const,
      header: { name: profile.fullName, email: profile.email, phone: profile.phone, location: "Belfast", links: [] },
      date: "1 November 2026",
      recipient: "Hiring Manager",
      company: "Acme",
      salutation: "Dear Hiring Manager",
      paragraphs: [{ id: "p1", text: "I am applying for the BI Analyst role.", sourceIds: ["job"], origin: "ai" as const, flags }],
      signOff: "Kind regards",
      notes: [],
      verification: { deterministic: true, aiModel: null, aiError: null, checkedAt: "" },
  });
  const firstLetter = createDocument(jobId, letterDoc([]), "mock");
  const after = await answerForm(req, job);
  const letter = after.fields.find((f) => f.key === "d")!;
  assert.equal(letter.source, "cover_letter");
  assert.match(letter.value, /^Dear Hiring Manager,\n\nI am applying for the BI Analyst role\.\n\nKind regards,\nAoife Mary McCann$/);
  assert.deepEqual(letter.flags, []);
  // The same letter in a box too small for it must be shortened first.
  const small = (await answerForm({ fields: [FormFieldSchema.parse({ key: "d", kind: "textarea", label: "Cover letter", maxLength: 50 })] }, job)).fields[0]!;
  assert.equal(small.source, "cover_letter");
  assert.match(small.flags[0]!.message, /allows 50/);

  // A draft whose checks still show errors is flagged, so it starts unticked in the extension.
  deleteDocument(firstLetter);
  createDocument(jobId, letterDoc([{ kind: "no_source", severity: "error", message: "No supporting fact cited." }]), "mock");
  const flagged = (await answerForm(req, job)).fields.find((f) => f.key === "d")!;
  assert.equal(flagged.source, "cover_letter");
  assert.match(flagged.flags[0]!.message, /1 paragraph has unresolved check errors/);
});

test("an application page finds its saved job from the advert or apply URL", () => {
  assert.equal(findForApplicationPage("https://jobs.lever.co/acme/abc-123/apply?lever-source=x")?.title, "BI Analyst");
  assert.equal(findForApplicationPage("https://jobs.lever.co/acme/other/apply"), null);
});

test("only tokens with form filling on may use the autofill endpoint", () => {
  const { id, token } = createApiToken("Laptop");
  const req = () => new Request("http://x/api/extension/autofill", { headers: { authorization: `Bearer ${token}` } });
  assert.equal(tokenFromRequest(req())?.autofill, false);
  const denied = requireAutofillToken(req());
  assert.ok(denied instanceof Response && denied.status === 403);
  setTokenAutofill(id, true);
  const allowed = requireAutofillToken(req());
  assert.ok(!(allowed instanceof Response) && allowed.autofill);
  assert.equal(createApiToken("Desktop", { autofill: true }).token.startsWith("jobs_ext_"), true);
});
