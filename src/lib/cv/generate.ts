import "server-only";
import { z } from "zod";
import { aiAvailable, generateStructured } from "../ai/client";
import { GROUNDING_RULES, UK_CONTEXT, UNTRUSTED_NOTE, factBase, jobBlock } from "../ai/prompts";
import { logDocumentEvent } from "../applications";
import { newId } from "../crypto";
import { createDocument } from "../documents";
import { getJob } from "../jobs";
import { getConfig } from "../settings";
import { cvIsEmpty, getCv, getProfile } from "../profile";
import type { Cv, Profile } from "../types";
import type { CoverLetter, DocHeader, Statement, TailoredCv } from "./doc-types";
import { statementsOf } from "./doc-types";
import { checkStatement, sourceMap } from "./verify";

const StatementSchema = z.object({
  text: z.string(),
  sourceIds: z.array(z.string()).describe("Ids of the facts this statement is based on"),
});

const TailorSchema = z.object({
  headline: StatementSchema.describe("Short professional headline under the name, e.g. a title the candidate has actually held"),
  summary: StatementSchema.describe("Personal profile: 2-4 sentences, first person implied (no 'I'), tailored to the role"),
  experience: z.array(
    z.object({
      experienceId: z.string(),
      bullets: z.array(StatementSchema).describe("Most relevant achievements first; 2-6 bullets for recent roles, fewer for older ones"),
    }),
  ),
  projects: z.array(z.object({ projectId: z.string(), bullets: z.array(StatementSchema) })),
  skillIds: z.array(z.string()).describe("Skill ids most relevant to the role, most relevant first (max 18)"),
  notes: z
    .array(z.string())
    .describe("Short notes for the candidate: what you emphasised, and advert asks the CV doesn't evidence (to add only if true)"),
});

const CoverLetterSchema = z.object({
  recipientName: z.string().nullable().describe("Named contact only if the advert names one, else null"),
  paragraphs: z.array(StatementSchema).describe("3-5 paragraphs, 250-400 words in total"),
  notes: z.array(z.string()),
});

const VerifySchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(["supported", "overstated", "unsupported"]),
      explanation: z.string().describe("Brief reason, quoting the problem words if not supported"),
    }),
  ),
});

export function headerFrom(p: Profile): DocHeader {
  return {
    name: p.fullName,
    email: p.email,
    phone: p.phone,
    location: [p.town, p.region].filter(Boolean).join(", "),
    links: [p.linkedin, p.github, p.website].filter(Boolean),
  };
}

const ukDateNow = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

function stmt(s: { text: string; sourceIds: string[] }, origin: Statement["origin"] = "ai"): Statement {
  return { id: newId(), text: s.text.trim(), sourceIds: [...new Set(s.sourceIds)], origin, flags: [] };
}

function preconditions(jobId: string) {
  const job = getJob(jobId);
  if (!job) throw new Error("Job not found.");
  const profile = getProfile();
  const { cv } = getCv();
  if (cvIsEmpty(cv)) throw new Error("Add your CV on the Profile page first — documents are built only from your own facts.");
  if (!profile.fullName) throw new Error("Add your name on the Profile page first.");
  return { job, profile, cv };
}

/** Run deterministic checks, then (optionally) the AI fact-check, attaching flags to each statement. */
async function verify(statements: Statement[], sources: Map<string, string>, allowJobTerms: boolean) {
  for (const s of statements) {
    if (s.origin !== "ai") continue;
    s.flags = checkStatement(s, sources, { allowJobTerms });
  }
  const meta = { deterministic: true, aiModel: null as string | null, aiError: null as string | null, checkedAt: new Date().toISOString() };
  if (!getConfig().ai.autoVerify || !aiAvailable("verify")) return meta;
  const items = statements.filter((s) => s.origin === "ai" && s.text.trim());
  if (!items.length) return meta;
  const lines = items.map((s) => {
    const cited = s.sourceIds
      .filter((id) => sources.has(id) && id !== "job")
      .map((id) => `    [${id}] ${sources.get(id)}`)
      .join("\n");
    return `<statement id="${s.id}">\n  ${s.text}\n  cited facts:\n${cited || "    (none)"}${s.sourceIds.includes("job") ? "\n    [job] (the job advert)" : ""}\n</statement>`;
  });
  try {
    const { data, model } = await generateStructured({
      task: "verify",
      schema: VerifySchema,
      schemaName: "fact_check",
      system: `You are a strict fact-checker for a job application document written on a candidate's behalf.
For each statement, decide whether its claims about the candidate are fully supported by its cited facts.
- "supported": every claim is stated or directly implied by the cited facts. Rephrasing and condensing is fine.
- "overstated": based on the facts but inflates scope, seniority, ownership, impact or certainty (e.g. "helped" → "led").
- "unsupported": contains any claim (skill, tool, number, outcome, responsibility, qualification) not in the cited facts.
Statements about the employer or role may rely on the job advert when [job] is cited; check them against the advert.
Generic, non-factual connective phrasing ("I would welcome the opportunity to discuss…") is supported.
Return one result per statement id. ${UNTRUSTED_NOTE}`,
      input: `${sources.has("job") ? `<job_advert>\n${sources.get("job")!.slice(0, 20000)}\n</job_advert>\n\n` : ""}${lines.join("\n\n")}`,
      maxOutputTokens: 8000,
      mock: () => ({ results: items.map((s) => ({ id: s.id, verdict: "supported" as const, explanation: "Mock check" })) }),
    });
    meta.aiModel = model;
    const byId = new Map(data.results.map((r) => [r.id, r]));
    for (const s of items) {
      const r = byId.get(s.id);
      if (!r || r.verdict === "supported") continue;
      s.flags.push(
        r.verdict === "unsupported"
          ? { kind: "ai_unsupported", severity: "error", message: `Fact-check: ${r.explanation}` }
          : { kind: "ai_overstated", severity: "warning", message: `Fact-check: ${r.explanation}` },
      );
    }
  } catch (err) {
    meta.aiError = err instanceof Error ? err.message : String(err);
  }
  return meta;
}

function mockTailor(cv: Cv): z.infer<typeof TailorSchema> {
  return {
    headline: { text: cv.headline || cv.experience[0]?.title || "", sourceIds: cv.headline ? ["headline"] : cv.experience[0] ? [cv.experience[0].id] : [] },
    summary: { text: cv.summary, sourceIds: cv.summary ? ["summary"] : [] },
    experience: cv.experience.map((e, i) => ({
      experienceId: e.id,
      bullets: e.bullets.slice(0, i === 0 ? 5 : 3).map((b) => ({ text: b.text, sourceIds: [b.id] })),
    })),
    projects: cv.projects.map((p) => ({ projectId: p.id, bullets: p.bullets.slice(0, 2).map((b) => ({ text: b.text, sourceIds: [b.id] })) })),
    skillIds: cv.skills.slice(0, 12).map((s) => s.id),
    notes: ["Mock tailoring: bullets copied from your CV unchanged."],
  };
}

export async function tailorCv(jobId: string): Promise<string> {
  const { job, profile, cv } = preconditions(jobId);
  if (!aiAvailable("cv_tailor")) throw new Error("Add an API key for the CV-tailoring model in Settings.");
  const { data, model } = await generateStructured({
    task: "cv_tailor",
    schema: TailorSchema,
    schemaName: "tailored_cv",
    system: `You tailor a candidate's CV to a specific job, using only their own facts.

${UK_CONTEXT}

${GROUNDING_RULES}

UK CV conventions: reverse-chronological; a short personal profile at the top; achievement-focused bullets starting with a past-tense verb (present tense for a current role); no photo, date of birth, marital status or "References available on request"; aim for two pages. Include every role from the fact base (gaps in employment history raise questions), but give older or less relevant roles fewer bullets. Only include projects if relevant.
${profile.writingNotes ? `\nThe candidate's writing preferences: ${profile.writingNotes}` : ""}

${UNTRUSTED_NOTE}`,
    input: `<candidate_fact_base>\n${factBase(cv)}\n</candidate_fact_base>\n\n${jobBlock(job)}`,
    maxOutputTokens: 12000,
    mock: () => mockTailor(cv),
  });

  // Assemble: role metadata, education etc. always come from the fact base, never the model.
  const roles = new Map(data.experience.map((e) => [e.experienceId, e]));
  const projectsOut = new Map(data.projects.map((p) => [p.projectId, p]));
  const skillById = new Map(cv.skills.map((s) => [s.id, s.name]));
  const chosenSkills = data.skillIds.map((id) => skillById.get(id)).filter((s): s is string => !!s);
  const doc: TailoredCv = {
    kind: "cv",
    header: headerFrom(profile),
    headline: stmt(data.headline),
    summary: stmt(data.summary),
    experience: cv.experience.map((e) => ({
      experienceId: e.id,
      employer: e.employer,
      title: e.title,
      location: e.location,
      start: e.start,
      end: e.end,
      bullets: roles.has(e.id)
        ? roles.get(e.id)!.bullets.map((b) => stmt(b))
        : e.bullets.slice(0, 2).map((b) => stmt({ text: b.text, sourceIds: [b.id] }, "source")),
    })),
    projects: cv.projects
      .filter((p) => projectsOut.has(p.id))
      .map((p) => ({ projectId: p.id, name: p.name, url: p.url, bullets: projectsOut.get(p.id)!.bullets.map((b) => stmt(b)) })),
    skills: chosenSkills.length ? chosenSkills : cv.skills.map((s) => s.name),
    education: cv.education.map(({ qualification, institution, start, end, grade, details }) => ({ qualification, institution, start, end, grade, details })),
    certifications: cv.certifications.map(({ name, issuer, date }) => ({ name, issuer, date })),
    languages: cv.languages.map(({ name, level }) => ({ name, level })),
    interests: cv.interests,
    notes: data.notes,
    verification: { deterministic: false, aiModel: null, aiError: null, checkedAt: "" },
  };
  doc.verification = await verify(statementsOf(doc), sourceMap(cv), false);
  const id = createDocument(jobId, doc, model);
  logDocumentEvent(jobId, "Tailored CV created");
  return id;
}

export async function writeCoverLetter(jobId: string): Promise<string> {
  const { job, profile, cv } = preconditions(jobId);
  if (!aiAvailable("cover_letter")) throw new Error("Add an API key for the cover-letter model in Settings.");
  const { data, model } = await generateStructured({
    task: "cover_letter",
    schema: CoverLetterSchema,
    schemaName: "cover_letter",
    system: `You write a cover letter for a candidate applying to a specific job, using only their own facts.

${UK_CONTEXT}

${GROUNDING_RULES}

Cover letter specifics:
- Write only the body paragraphs. The greeting, date, addresses and sign-off are added separately.
- Structure: why this role (grounded in the advert and, if given, the candidate's goals — cite "goals"); two short paragraphs evidencing the most relevant requirements with specific facts; a brief, confident close.
- Statements about the employer must come from the advert (cite "job"). Don't claim knowledge of the company beyond the advert, and don't invent reasons for admiring it.
- Address gaps honestly by pointing to genuinely transferable experience; never claim experience the facts don't show.
- 250-400 words. First person. Warm, professional, specific.
${profile.writingNotes ? `\nThe candidate's writing preferences: ${profile.writingNotes}` : ""}

${UNTRUSTED_NOTE}`,
    input: `${profile.goals ? `<candidate_goals id="goals">\n${profile.goals}\n</candidate_goals>\n\n` : ""}<candidate_fact_base>\n${factBase(cv)}\n</candidate_fact_base>\n\n${jobBlock(job)}`,
    maxOutputTokens: 8000,
    mock: () => ({
      recipientName: null,
      paragraphs: [
        { text: `I am writing to apply for the ${job.title} role${job.company ? ` at ${job.company}` : ""}.`, sourceIds: ["job"] },
        ...cv.experience.slice(0, 2).flatMap((e) => (e.bullets[0] ? [{ text: e.bullets[0].text, sourceIds: [e.bullets[0].id] }] : [])),
        { text: "I would welcome the opportunity to discuss how my experience could contribute to your team.", sourceIds: ["job"] },
      ],
      notes: ["Mock cover letter."],
    }),
  });

  const named = data.recipientName?.trim();
  const doc: CoverLetter = {
    kind: "cover_letter",
    header: headerFrom(profile),
    date: ukDateNow(),
    recipient: named || "Hiring Manager",
    company: job.company ?? "",
    salutation: named ? `Dear ${named}` : "Dear Hiring Manager",
    paragraphs: data.paragraphs.map((p) => stmt(p)),
    // UK convention: "Yours sincerely" to a named person; "Kind regards" for a generic greeting.
    signOff: named ? "Yours sincerely" : "Kind regards",
    notes: data.notes,
    verification: { deterministic: false, aiModel: null, aiError: null, checkedAt: "" },
  };
  doc.verification = await verify(doc.paragraphs, sourceMap(cv, { job: job.description, goals: profile.goals }), true);
  const id = createDocument(jobId, doc, model);
  logDocumentEvent(jobId, "Cover letter created");
  return id;
}
