export type FlagKind =
  | "no_source"
  | "unknown_source"
  | "number"
  | "new_term"
  | "inflation"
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

export interface TailoredCv {
  kind: "cv";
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
  verification: VerificationMeta;
}

export interface VerificationMeta {
  deterministic: boolean;
  aiModel: string | null;
  aiError: string | null;
  checkedAt: string;
}

export type DocContent = TailoredCv | CoverLetter;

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
