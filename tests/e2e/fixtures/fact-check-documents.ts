import fs from "node:fs";
import path from "node:path";
import { candidateCv, groundingCases, syntheticMixedEmploymentCv } from "../../fixtures/cv-grounding";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") || process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Fact-check fixtures require this worktree's isolated .data/e2e-<port>, mock AI and a local test key.");
}
const { getCv, getProfile, saveCv, saveProfile } = await import("../../../src/lib/profile");
if (process.argv.includes("restore")) {
  const previous = JSON.parse(fs.readFileSync(0, "utf8"));
  saveCv(previous.cv);
  saveProfile(previous.profile);
} else {
  const previous = { cv: getCv().cv, profile: getProfile() };
  try {
    const { insertJob } = await import("../../../src/lib/jobs");
    const { createDocument, getDocument, deleteDocument } = await import("../../../src/lib/documents");
    const { tailorCv, verifyStatements, writeCoverLetter } = await import("../../../src/lib/cv/generate");
    const { sourceMap } = await import("../../../src/lib/cv/verify");
    const { statementsOf } = await import("../../../src/lib/cv/doc-types");
    const { ProfileSchema } = await import("../../../src/lib/types");
    const completed = groundingCases.find((s) => s.id === "completed-degree")!;
    saveCv({ ...candidateCv, summary: completed.text });
    saveProfile(ProfileSchema.parse({ fullName: "Test Candidate" }));
    const jobId = insertJob({ source: "fact-check-fixture", externalId: null, url: null, title: "Office Administrator", company: "Example", location: "Bangor", remote: "onsite", description: "Administrative work and event support." }, { locationOk: true, prescore: 0, filterReason: null, coverLetterRequested: null });
    const baseId = await tailorCv(jobId);
    const doc = getDocument(baseId)!.content;
    if (doc.kind !== "cv") throw new Error("Expected a CV fixture.");
    doc.summary.sourceIds = completed.sourceIds;
    doc.verification = await verifyStatements(statementsOf(doc), sourceMap(candidateCv), false);
    const accepted = createDocument(jobId, doc, "mock");
    const rejectedYear = groundingCases.find((s) => s.id === "start-as-graduation")!;
    const rejectedPaid = groundingCases.find((s) => s.id === "paid-volunteering")!;
    doc.summary = { ...doc.summary, text: rejectedYear.text, sourceIds: rejectedYear.sourceIds };
    doc.experience[0]!.bullets[0] = { ...doc.experience[0]!.bullets[0]!, text: rejectedPaid.text, sourceIds: rejectedPaid.sourceIds };
    doc.verification = await verifyStatements(statementsOf(doc), sourceMap(candidateCv), false);
    const flagged = createDocument(jobId, doc, "mock");
    deleteDocument(baseId);
    const letterId = await writeCoverLetter(jobId);
    const letter = getDocument(letterId)!.content;
    if (letter.kind !== "cover_letter") throw new Error("Expected a cover-letter fixture.");
    letter.paragraphs = [{ id: "aspiration", text: "I would welcome a paid role where I can build on my voluntary administrative experience.", sourceIds: ["ymca-admin"], origin: "ai", flags: [] }];
    letter.verification = await verifyStatements(letter.paragraphs, sourceMap(candidateCv), true);
    const aspiration = createDocument(jobId, letter, "mock");
    // This additional Acme role is synthetic, and exists only in the isolated test DB.
    saveCv(syntheticMixedEmploymentCv);
    letter.paragraphs = [
      { id: "enrolment", text: "I completed my LLB after enrolling in 2023.", sourceIds: ["leicester-llb"], origin: "ai", flags: [] },
      { id: "mixed", text: "I held a paid role at Acme alongside voluntary work at YMCA.", sourceIds: ["synthetic-salary", "ymca-volunteer"], origin: "ai", flags: [] },
    ];
    letter.verification = await verifyStatements(letter.paragraphs, sourceMap(syntheticMixedEmploymentCv), true);
    const contextual = createDocument(jobId, letter, "mock");
    deleteDocument(letterId);
    console.log(JSON.stringify({ accepted, flagged, aspiration, contextual, previous }));
  } catch (err) {
    saveCv(previous.cv);
    saveProfile(previous.profile);
    throw err;
  }
}
