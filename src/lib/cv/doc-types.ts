export type FlagKind =
  | "no_source"
  | "unknown_source"
  | "number"
  | "new_term"
  | "inflation"
  | "education_date"
  | "employment_type"
  | "ai_unsupported"
  | "ai_overstated";

export interface Flag {
  kind: FlagKind;
  severity: "error" | "warning";
  message: string;
}

export interface Statement {
  id: string;
  text: string;
  sourceIds: string[];
  origin: "ai" | "user" | "source";
  flags: Flag[];
  /** User confirmed the flagged statement is accurate. */
  acknowledged?: boolean;
}

export interface DocHeader {
  name: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
}

/**
 * Something the candidate told the writer after reading a draft: a true fact the CV didn't show.
 * Citable by id like any fact-base entry, and carried forward to later drafts for the same job.
 */
export interface Clarification {
  id: string;
  /** The advert requirement it answers, as the writer phrased it; null for free-form extra info. */
  about: string | null;
  /** The candidate's own words. */
  text: string;
  /** Also added to the CV's additional facts (same id), so other jobs can use it. */
  savedToProfile?: boolean;
}

export interface TailoredCv {
  kind: "cv";
  /** 1 for the first draft; each "second draft" increments it. Missing on older documents. */
  draft?: number;
  /** Advert asks the fact base didn't evidence, for the candidate to answer. */
  gaps?: string[];
  /** Everything the candidate has told the writer for this job so far. */
  clarifications?: Clarification[];
  /** The writer ran in fast mode. */
  fastMode?: boolean;
  header: DocHeader;
  headline: Statement;
  summary: Statement;
  experience: {
    experienceId: string;
    employer: string;
    title: string;
    location: string;
    start: string;
    end: string;
    bullets: Statement[];
  }[];
  projects: { projectId: string; name: string; url: string; bullets: Statement[] }[];
  skills: string[];
  education: { qualification: string; institution: string; start: string; end: string; grade: string; details: string }[];
  certifications: { name: string; issuer: string; date: string }[];
  languages: { name: string; level: string }[];
  interests: string;
  notes: string[];
  verification: VerificationMeta;
}

export interface CoverLetter {
  kind: "cover_letter";
  header: DocHeader;
  date: string;
  recipient: string;
  company: string;
  salutation: string;
  paragraphs: Statement[];
  signOff: string;
  notes: string[];
  /** What the candidate had told the writer for this job when the letter was written. */
  clarifications?: Clarification[];
  /** The relocation preferences the writer was given, word for word. Only set when the job means a move they'd make. */
  relocationEvidence?: string;
  /** The writer ran in fast mode. */
  fastMode?: boolean;
  verification: VerificationMeta;
}

export interface VerificationMeta {
  deterministic: boolean;
  aiModel: string | null;
  aiError: string | null;
  checkedAt: string;
}

export type DocContent = TailoredCv | CoverLetter;

/** An edited letter keeps the evidence it was written from, whatever the editor sent back. */
export function keepEvidence(edited: DocContent, saved: DocContent): DocContent {
  if (edited.kind !== "cover_letter") return edited;
  const { relocationEvidence: _, ...letter } = edited;
  const evidence = saved.kind === "cover_letter" ? saved.relocationEvidence : undefined;
  return evidence ? { ...letter, relocationEvidence: evidence } : letter;
}

export function statementsOf(doc: DocContent): Statement[] {
  if (doc.kind === "cover_letter") return doc.paragraphs;
  return [doc.headline, doc.summary, ...doc.experience.flatMap((e) => e.bullets), ...doc.projects.flatMap((p) => p.bullets)].filter(
    (s) => s.text.trim(),
  );
}

export function unresolvedFlags(doc: DocContent): number {
  return statementsOf(doc).filter((s) => !s.acknowledged && s.origin === "ai" && s.flags.some((f) => f.severity === "error")).length;
}

export function warningCount(doc: DocContent): number {
  return statementsOf(doc).filter((s) => !s.acknowledged && s.origin === "ai" && s.flags.length > 0).length;
}

/** How a clarification reads when saved to the CV's additional facts, where it must stand on its own. */
export function profileFactText(c: Pick<Clarification, "about" | "text">): string {
  return c.about ? `${c.about}: ${c.text}` : c.text;
}

/** How a clarification reads in the fact base and to the fact-checker: the question and the candidate's answer together. */
export function clarificationText(c: Pick<Clarification, "about" | "text">): string {
  return c.about ? `Asked about “${c.about}”, the candidate says: ${c.text}` : `The candidate says: ${c.text}`;
}
