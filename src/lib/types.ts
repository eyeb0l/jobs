import { z } from "zod";

export const RIGHT_TO_WORK = {
  british_irish: "British or Irish citizen",
  settled: "Settled status / indefinite leave",
  pre_settled: "Pre-settled status",
  visa: "Visa holder (no sponsorship needed)",
  sponsorship: "Will need visa sponsorship",
  unspecified: "Prefer not to say",
} as const;

export const WORK_MODES = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;
export const CONTRACT_TYPES = {
  permanent: "Permanent",
  contract: "Contract",
  temporary: "Temporary",
  part_time: "Part-time",
} as const;

export const RELOCATION = { no: "Staying local", open: "Open to relocating", seeking: "Actively looking to relocate" } as const;
export type RelocationMode = keyof typeof RELOCATION;
export const RELOCATION_SUPPORT = {
  unspecified: "Prefer not to say",
  not_needed: "Not needed, I'd fund the move myself",
  preferred: "Preferred, but not essential",
  required: "Required, I'd need the employer's help",
} as const;

const str = z.string().default("");
const list = z.array(z.string()).default([]);

const professionalRegistration = z.object({
  regulator: z.string().trim().min(1).max(4000),
  title: z.string().trim().min(1).max(4000),
  number: z.string().trim().max(4000).default(""),
  status: z.string().trim().max(4000).default(""),
});
export type ProfessionalRegistration = z.infer<typeof professionalRegistration>;
export const ProfessionalRegistrationsSchema = z.array(professionalRegistration);

export const ProfileSchema = z.object({
  fullName: str,
  email: str,
  phone: str,
  town: str,
  postcode: str,
  region: z.string().default("Northern Ireland"),
  linkedin: str,
  website: str,
  github: str,
  rightToWork: z.enum(Object.keys(RIGHT_TO_WORK) as [keyof typeof RIGHT_TO_WORK]).default("unspecified"),
  drivingLicence: z.enum(["full", "provisional", "none", "unspecified"]).default("unspecified"),
  noticePeriod: str,
  salaryMin: z.number().nullable().default(null),
  professionalRegistrations: ProfessionalRegistrationsSchema.default([]),
  targetTitles: list,
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).default(["remote", "hybrid", "onsite"]),
  locations: z.array(z.string()).default(["Northern Ireland"]),
  maxCommuteMiles: z.number().nullable().default(30),
  /** Kept in step with `relocation` on save. Profiles from before `relocation` existed only have this. */
  willingToRelocate: z.boolean().default(false),
  relocation: z.enum(Object.keys(RELOCATION) as [RelocationMode]).optional(),
  /** Cities, regions or countries they'd move to. Empty means anywhere. */
  relocationLocations: list,
  relocationSupport: z.enum(Object.keys(RELOCATION_SUPPORT) as [keyof typeof RELOCATION_SUPPORT]).default("unspecified"),
  /** When they could move, in their own words. */
  relocationTimeline: str,
  contractTypes: z.array(z.enum(["permanent", "contract", "temporary", "part_time"])).default(["permanent"]),
  seniority: str,
  /** Words or phrases that rule a job out by its title alone. */
  excludeTitles: list,
  excludeKeywords: list,
  /** Career goals / what they're looking for, in their own words. Used for matching and motivation only. */
  goals: str,
  /** Writing preferences for generated documents (tone etc.). */
  writingNotes: str,
});
export type Profile = z.infer<typeof ProfileSchema>;

/** The relocation stance. An older profile with only the yes/no setting counts as open to it. */
export function relocationMode(p: Pick<Profile, "willingToRelocate"> & Partial<Pick<Profile, "relocation">>): RelocationMode {
  return p.relocation ?? (p.willingToRelocate ? "open" : "no");
}

// ---- Master CV: the only facts the AI may use ----
const bullet = z.object({ id: z.string(), text: z.string() });
export const CvSchema = z.object({
  headline: str,
  summary: str,
  experience: z
    .array(
      z.object({
        id: z.string(),
        employer: str,
        title: str,
        location: str,
        start: str,
        end: str,
        bullets: z.array(bullet).default([]),
      }),
    )
    .default([]),
  education: z
    .array(
      z.object({
        id: z.string(),
        institution: str,
        qualification: str,
        start: str,
        end: str,
        grade: str,
        details: str,
      }),
    )
    .default([]),
  skills: z.array(z.object({ id: z.string(), name: z.string(), category: str })).default([]),
  certifications: z.array(z.object({ id: z.string(), name: z.string(), issuer: str, date: str })).default([]),
  projects: z
    .array(z.object({ id: z.string(), name: str, url: str, bullets: z.array(bullet).default([]) }))
    .default([]),
  /** Extra true facts not on the CV (achievements, volunteering, etc.). */
  facts: z.array(bullet).default([]),
  languages: z.array(z.object({ id: z.string(), name: z.string(), level: str })).default([]),
  interests: str,
});
export type Cv = z.infer<typeof CvSchema>;

export const emptyCv = (): Cv => CvSchema.parse({});
export function cvIsEmpty(cv: Cv): boolean {
  return !cv.experience.length && !cv.education.length && !cv.skills.length && !cv.summary.trim();
}
export const emptyProfile = (): Profile => ProfileSchema.parse({});

// ---- Jobs ----
export type RemoteType = "remote" | "hybrid" | "onsite" | "unknown";
export type Triage = "new" | "saved" | "dismissed";

export interface NormalisedJob {
  source: string;
  externalId: string | null;
  url: string | null;
  applyUrl?: string | null;
  title: string;
  company: string | null;
  location: string | null;
  remote: RemoteType;
  /** Free-text location eligibility for remote roles, e.g. "UK only", "USA". */
  remoteRegions?: string[];
  /** The relocation place whose job board search found this, e.g. "Manchester" for a job in Salford. */
  foundNear?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
  salaryText?: string | null;
  contractType?: string | null;
  description: string;
  descriptionTruncated?: boolean;
  /** The text matched, but an older extension couldn't check the rest of the form. */
  descriptionUnverified?: boolean;
  postedAt?: string | null;
  closingDate?: string | null;
}

export const APPLICATION_STATUSES = {
  preparing: "Preparing",
  applied: "Applied",
  agency_contact: "Agency contact",
  employer_contact: "Employer contact",
  screening: "Screening",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  no_response: "No response",
} as const;
export type ApplicationStatus = keyof typeof APPLICATION_STATUSES;
export const ACTIVE_STATUSES: ApplicationStatus[] = ["preparing", "applied", "agency_contact", "employer_contact", "screening", "interviewing", "offer"];
export const CLOSED_STATUSES: ApplicationStatus[] = ["accepted", "rejected", "withdrawn", "no_response"];
