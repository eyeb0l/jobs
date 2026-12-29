import "server-only";
import { z } from "zod";
import { aiAvailable, generateStructured } from "../ai/client";
import type { ModelInfo } from "../ai/models";
import { GROUNDING_RULES, UK_CONTEXT, UNTRUSTED_NOTE, factBase, factCheckSystem, jobBlock, relocationPreferences } from "../ai/prompts";
import { logDocumentEvent } from "../applications";
import { newId } from "../crypto";
import { createDocument, getDocument, listDocuments } from "../documents";
import { getJob, jobPlacer, type Job } from "../jobs";
import { wouldMoveFor } from "../location";
import { getConfig } from "../settings";
import { getCv, getProfile, saveCv } from "../profile";
import { cvIsEmpty, relocationMode, type Cv, type Profile } from "../types";
import type { Clarification, CoverLetter, Statement, TailoredCv } from "./doc-types";
import { headerFrom } from "./master";
import { clarificationText, profileFactText, statementsOf } from "./doc-types";
import { checkStatement, factCheckInput, groundedExtraSkills, sourceMap, type FactSources } from "./verify";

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
  extraSkills: z
    .array(z.object({ name: z.string(), sourceId: z.string() }))
    .describe(
      "Skills or tools the candidate names in ADDITIONAL FACTS or <candidate_answers> that aren't in the skills list, citing that fact or answer id. Use the name exactly as the candidate wrote it. Empty if none.",
    ),
  notes: z.array(z.string()).describe("Short notes for the candidate: what you emphasised and why"),
  gaps: z
    .array(z.string())
    .describe(
      "Requirements or strong asks in the advert that the fact base doesn't evidence, each a short phrase the candidate can answer, e.g. 'Tableau (desirable)' or 'Experience managing a team'. Most important first, max 8. Leave out any the candidate has already answered.",
    ),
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

const tailorOutput = 12000;
const verifyOutput = 8000;
const tailorSchemaSize = JSON.stringify(TailorSchema.toJSONSchema()).length;
const verifySchemaSize = JSON.stringify(VerifySchema.toJSONSchema()).length;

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

/**
 * Run deterministic checks, then the AI fact-check unless it's turned off, attaching flags to each statement.
 * A fact-check that can't run, including for want of a key, is recorded in `aiError` so it's never skipped silently.
 */
export async function verifyStatements(statements: Statement[], sources: FactSources, allowJobTerms: boolean) {
  for (const s of statements) {
    if (s.origin !== "ai") continue;
    s.flags = checkStatement(s, sources, { allowJobTerms });
  }
  const meta = { deterministic: true, aiModel: null as string | null, aiError: null as string | null, checkedAt: new Date().toISOString() };
  if (!getConfig().ai.autoVerify) return meta;
  const items = statements.filter((s) => s.origin === "ai" && s.text.trim());
  if (!items.length) return meta;
  try {
    await generateStructured({
      task: "verify",
      schema: VerifySchema,
      schemaName: "fact_check",
      system: factCheckSystem(),
      input: factCheckInput(items, sources),
      maxOutputTokens: verifyOutput,
      mock: () => ({ results: items.map((s) => ({ id: s.id, verdict: "supported" as const, explanation: "Mock check" })) }),
    }, ({ data, model }) => {
      meta.aiModel = model;
      const byId = new Map(data.results.map((r) => [r.id, r]));
      // Keep useful flags even when another statement has no verdict.
      for (const s of items) {
        const r = byId.get(s.id);
        if (!r || r.verdict === "supported") continue;
        s.flags.push(
          r.verdict === "unsupported"
            ? { kind: "ai_unsupported", severity: "error", message: `Fact-check: ${r.explanation}` }
            : { kind: "ai_overstated", severity: "warning", message: `Fact-check: ${r.explanation}` },
        );
      }
      if (data.results.length !== items.length || byId.size !== items.length || items.some(s => !byId.has(s.id))) {
        throw new Error("The model did not return exactly one verdict for every statement.");
      }
    });
  } catch (err) {
    meta.aiError = err instanceof Error ? err.message : String(err);
  }
  return meta;
}

function mockTailor(cv: Cv, answers: Clarification[]): z.infer<typeof TailorSchema> {
  return {
    headline: { text: cv.headline || cv.experience[0]?.title || "", sourceIds: cv.headline ? ["headline"] : cv.experience[0] ? [cv.experience[0].id] : [] },
    summary: { text: cv.summary, sourceIds: cv.summary ? ["summary"] : [] },
    experience: cv.experience.map((e, i) => ({
      experienceId: e.id,
      bullets: [
        ...(i === 0 ? answers.map((a) => ({ text: a.text, sourceIds: [a.id] })) : []),
        ...e.bullets.slice(0, i === 0 ? 5 : 3).map((b) => ({ text: b.text, sourceIds: [b.id] })),
      ],
    })),
    projects: cv.projects.map((p) => ({ projectId: p.id, bullets: p.bullets.slice(0, 2).map((b) => ({ text: b.text, sourceIds: [b.id] })) })),
    skillIds: cv.skills.slice(0, 12).map((s) => s.id),
    extraSkills: [],
    notes: [answers.length ? "Mock tailoring: your answers were added to your most recent role." : "Mock tailoring: bullets copied from your CV unchanged."],
    gaps: answers.length ? [] : ["Tableau (desirable)"],
  };
}

/** Answers not already in the fact base (ones saved to the profile keep their id there, so aren't repeated). */
const notInFacts = (cv: Cv, answers: Clarification[]) => answers.filter((a) => !cv.facts.some((f) => f.id === a.id));

/** Clarifications become facts so citations, the fact-checker and the deterministic checks treat them like the CV. */
function withAnswers(cv: Cv, answers: Clarification[]): Cv {
  const extra = notInFacts(cv, answers);
  return extra.length ? { ...cv, facts: [...cv.facts, ...extra.map((c) => ({ id: c.id, text: clarificationText(c) }))] } : cv;
}

function answersBlock(cv: Cv, all: Clarification[]): string {
  const answers = notInFacts(cv, all);
  if (!answers.length) return "";
  return `<candidate_answers>
True facts the candidate added after reading an earlier draft, mostly in answer to gaps you listed. Cite them by id like any other fact.
${answers.map((c) => `  [${c.id}] ${clarificationText(c)}`).join("\n")}
</candidate_answers>\n\n`;
}

/** The previous draft as plain text, so a revision builds on it rather than starting over. */
function previousDraftBlock(prev: TailoredCv): string {
  const line = (s: Statement) => `${s.text}${s.origin === "user" ? "  (written by the candidate)" : ""}`;
  const out = [`Headline: ${line(prev.headline)}`, `Profile: ${line(prev.summary)}`];
  for (const e of prev.experience) {
    out.push(`ROLE [${e.experienceId}] ${e.title} — ${e.employer}`);
    for (const b of e.bullets) out.push(`  - ${line(b)}`);
  }
  for (const p of prev.projects) {
    out.push(`PROJECT [${p.projectId}] ${p.name}`);
    for (const b of p.bullets) out.push(`  - ${line(b)}`);
  }
  out.push(`Skills: ${prev.skills.join(", ")}`);
  return `<previous_draft>\n${out.join("\n")}\n</previous_draft>\n\n`;
}

/** `fast` overrides the saved fast mode setting for this run. Models without fast mode ignore it. */
export interface WriteOptions {
  fast?: boolean;
  /** Bulk writing rechecks the reviewed inputs before any paid follow-up and before saving. */
  assertCurrent?: () => void;
}

function cvPrompt(job: Job, profile: Profile, cv: Cv, answers: Clarification[], previous: TailoredCv | null) {
  return {
    system: `You tailor a candidate's CV to a specific job, using only their own facts.

${UK_CONTEXT}

${GROUNDING_RULES}
For rule 5, list those asks in gaps rather than notes, phrased so the candidate can say whether and how they meet each one.

UK CV conventions: reverse-chronological; a short personal profile at the top; achievement-focused bullets starting with a past-tense verb (present tense for a current role); no photo, date of birth, marital status or "References available on request"; aim for two pages. Include every role from the fact base (gaps in employment history raise questions), but give older or less relevant roles fewer bullets. Only include projects if relevant.
If an additional fact names a relevant skill or tool that isn't in the skills list, add it to extraSkills, citing that fact's id.
${
  notInFacts(cv, answers).length
    ? `
<candidate_answers> holds things the candidate told you after reading a draft.
- Put each answer where it does most good: in the profile, as a bullet under the role it relates to (only if the answer says or clearly implies which role), and in extraSkills if it names a skill or tool.
- Use only what the candidate actually says. Don't upgrade "some exposure" to "experience", or "at university" to a job. If an answer says they don't meet a requirement, leave it out.`
    : ""
}${
  previous
    ? `
This is a revision of <previous_draft>. Start from it: keep its wording and structure where it still works, since the goal is to work the new answers in, not to rewrite from scratch. Keep statements marked "(written by the candidate)" as they are unless an answer belongs in that statement.`
    : ""
}${profile.writingNotes ? `\nThe candidate's writing preferences: ${profile.writingNotes}` : ""}

${UNTRUSTED_NOTE}`,
    input: `<candidate_fact_base>\n${factBase(cv)}\n</candidate_fact_base>\n\n${answersBlock(cv, answers)}${previous ? previousDraftBlock(previous) : ""}${jobBlock(job)}`,
  };
}

type Rates = Pick<ModelInfo, "inputPerM" | "outputPerM">;

/** A planning estimate for one new CV. Include both output allowances in full.
 * Cited facts can repeat, and the actual statements don't exist until after writing. */
export function estimateCvUsd(job: Job, profile: Profile, cv: Cv, answers: Clarification[], writer: Rates, checker: Rates | null) {
  const cost = (rates: Rates, chars: number, output: number) => {
    const input = Math.ceil((chars / 3 + 512) * 1.25);
    return (input * rates.inputPerM + output * rates.outputPerM) / 1e6;
  };
  const { system, input } = cvPrompt(job, profile, cv, answers, null);
  const writing = cost(writer, system.length + input.length + tailorSchemaSize, tailorOutput);
  if (!checker) return writing;
  // Allow four characters per writer output token plus two copies of every possible citation.
  const evidence = JSON.stringify([...sourceMap(withAnswers(cv, answers))]).length;
  return writing + cost(checker, factCheckSystem().length + verifySchemaSize + 4 * tailorOutput + 2 * evidence, verifyOutput);
}

async function generateCv(jobId: string, opts: WriteOptions & { answers: Clarification[]; previous: TailoredCv | null }): Promise<string> {
  const { job, profile, cv } = preconditions(jobId);
  if (!aiAvailable("cv_tailor")) throw new Error("Add an API key for the CV-tailoring model in Settings.");
  const { answers, previous } = opts;
  const revising = !!previous;
  const { data, model, fast } = await generateStructured({
    task: "cv_tailor",
    fast: opts.fast,
    schema: TailorSchema,
    schemaName: "tailored_cv",
    ...cvPrompt(job, profile, cv, answers, previous),
    maxOutputTokens: tailorOutput,
    mock: () => mockTailor(cv, answers.filter((a) => !previous?.clarifications?.some((c) => c.id === a.id))),
  });

  // Assemble: role metadata, education etc. always come from the fact base, never the model.
  const roles = new Map(data.experience.map((e) => [e.experienceId, e]));
  const projectsOut = new Map(data.projects.map((p) => [p.projectId, p]));
  const skillById = new Map(cv.skills.map((s) => [s.id, s.name]));
  const chosenSkills = data.skillIds.map((id) => skillById.get(id)).filter((s): s is string => !!s);
  // A new skill is kept only if the candidate wrote that name in the fact or answer it cites. Saved answers live on
  // in the CV's additional facts, so they can back a skill for other jobs; a job-local answer is matched on the
  // candidate's own words rather than the question.
  const candidateText = new Map<string, string>([...cv.facts.map((f) => [f.id, f.text] as const), ...answers.map((a) => [a.id, a.text] as const)]);
  const extraSkills = groundedExtraSkills(data.extraSkills, candidateText, chosenSkills);
  const skills = chosenSkills.length ? chosenSkills : cv.skills.map((s) => s.name);
  const doc: TailoredCv = {
    kind: "cv",
    draft: (previous?.draft ?? 1) + (revising ? 1 : 0),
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
    skills: [...new Set([...skills, ...extraSkills])],
    education: cv.education.map(({ qualification, institution, start, end, grade, details }) => ({ qualification, institution, start, end, grade, details })),
    certifications: cv.certifications.map(({ name, issuer, date }) => ({ name, issuer, date })),
    languages: cv.languages.map(({ name, level }) => ({ name, level })),
    interests: cv.interests,
    notes: data.notes,
    gaps: data.gaps.map((g) => g.trim()).filter(Boolean).slice(0, 8),
    clarifications: answers,
    ...(fast ? { fastMode: true } : {}),
    verification: { deterministic: false, aiModel: null, aiError: null, checkedAt: "" },
  };
  opts.assertCurrent?.();
  doc.verification = await verifyStatements(statementsOf(doc), sourceMap(withAnswers(cv, answers)), false);
  opts.assertCurrent?.();
  const id = createDocument(jobId, doc, model);
  logDocumentEvent(jobId, revising ? `Tailored CV draft ${doc.draft} created` : "Tailored CV created");
  return id;
}

export function tailorCv(jobId: string, opts: WriteOptions = {}): Promise<string> {
  return generateCv(jobId, { ...opts, answers: latestClarifications(jobId), previous: null });
}

/**
 * Write the next draft of a tailored CV, adding facts the candidate says the draft missed.
 * Earlier answers for the same draft chain are kept, so nothing told to the writer is lost.
 * Answers marked saveToProfile are added to the CV's additional facts once the draft succeeds.
 */
export async function reviseCv(
  documentId: string,
  input: { about: string | null; text: string; saveToProfile?: boolean }[],
  opts: WriteOptions = {},
): Promise<string> {
  const prev = getDocument(documentId);
  if (!prev || prev.content.kind !== "cv") throw new Error("Document not found.");
  const fresh: Clarification[] = input
    .map((a) => ({ id: `you-${newId().slice(0, 8)}`, about: a.about?.trim() || null, text: a.text.trim(), ...(a.saveToProfile ? { savedToProfile: true } : {}) }))
    .filter((a) => a.text);
  if (!fresh.length) throw new Error("Tell the writer at least one thing first.");
  const id = await generateCv(prev.jobId, { ...opts, answers: [...(prev.content.clarifications ?? []), ...fresh], previous: prev.content });
  // Saved after the draft so a failed generation doesn't leave facts behind (and a retry can't duplicate them).
  const toSave = fresh.filter((a) => a.savedToProfile);
  if (toSave.length) {
    const { cv } = getCv();
    saveCv({ ...cv, facts: [...cv.facts, ...toSave.map((a) => ({ id: a.id, text: profileFactText(a) }))] });
  }
  return id;
}

/** What the candidate has told the writer for this job, from the newest tailored CV that has any. */
export function latestClarifications(jobId: string, documents = listDocuments(jobId)): Clarification[] {
  for (const d of documents) if (d.content.kind === "cv" && d.content.clarifications?.length) return d.content.clarifications;
  return [];
}

export async function writeCoverLetter(jobId: string, opts: WriteOptions = {}): Promise<string> {
  const { job, profile, cv } = preconditions(jobId);
  const answers = latestClarifications(jobId);
  // Only for a move they've said they'd make. Otherwise the letter stays silent on it.
  const relocation = wouldMoveFor(jobPlacer()(job), job.remote, profile) ? relocationPreferences(profile) : undefined;
  if (!aiAvailable("cover_letter")) throw new Error("Add an API key for the cover-letter model in Settings.");
  const { data, model, fast } = await generateStructured({
    task: "cover_letter",
    fast: opts.fast,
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
- 250-400 words. First person. Warm, professional, specific.${
      relocation
        ? `
- This job would mean relocating, and <candidate_preferences> says how the candidate feels about that. You may address it once, briefly and naturally, in a sentence that cites "preferences". Say only what it states. Never invent or imply a moving date, housing, travel or family arrangements, ties to the area, or that the employer has offered or will fund the move. Don't ask for help with relocating or name other places they'd consider.`
        : ""
    }
${profile.writingNotes ? `\nThe candidate's writing preferences: ${profile.writingNotes}` : ""}

${UNTRUSTED_NOTE}`,
    input: `${profile.goals ? `<candidate_goals id="goals">\n${profile.goals}\n</candidate_goals>\n\n` : ""}${relocation ? `<candidate_preferences id="preferences">\n${relocation}\n</candidate_preferences>\n\n` : ""}<candidate_fact_base>\n${factBase(cv)}\n</candidate_fact_base>\n\n${answersBlock(cv, answers)}${jobBlock(job)}`,
    maxOutputTokens: 8000,
    mock: () => ({
      recipientName: null,
      paragraphs: [
        { text: `I am writing to apply for the ${job.title} role${job.company ? ` at ${job.company}` : ""}.`, sourceIds: ["job"] },
        ...cv.experience.slice(0, 2).flatMap((e) => (e.bullets[0] ? [{ text: e.bullets[0].text, sourceIds: [e.bullets[0].id] }] : [])),
        ...answers.map((a) => ({ text: a.text, sourceIds: [a.id] })),
        ...(relocation ? [{ text: `I am ${relocationMode(profile) === "seeking" ? "actively looking" : "open"} to relocate for this role.`, sourceIds: ["preferences"] }] : []),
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
    // Kept on the letter so its citations still resolve if the CV draft they came from is deleted.
    ...(answers.length ? { clarifications: answers } : {}),
    ...(relocation ? { relocationEvidence: relocation } : {}),
    ...(fast ? { fastMode: true } : {}),
    verification: { deterministic: false, aiModel: null, aiError: null, checkedAt: "" },
  };
  // Direct listings can name the employer and role only in their heading.
  // Give the checker the same identity as the writer, as advert evidence.
  // The same goes for the place they'd be moving to.
  const advert = [job.title, job.company, relocation && job.location, job.description].filter(Boolean).join("\n");
  doc.verification = await verifyStatements(doc.paragraphs, sourceMap(withAnswers(cv, answers), { job: advert, goals: profile.goals, preferences: relocation }), true);
  const id = createDocument(jobId, doc, model);
  logDocumentEvent(jobId, "Cover letter created");
  return id;
}
