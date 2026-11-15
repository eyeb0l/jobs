import { CvSchema } from "../../src/lib/types";
import type { FlagKind } from "../../src/lib/cv/doc-types";

/**
 * Minimal, contact-free facts checked against the candidate's CV on 15 November 2026.
 * These are real qualification/experience boundaries; no invented graduation day,
 * paid status, professional accreditation or management responsibilities are added.
 * They are test inputs only, never imported into production records.
 */
export const candidateCv = CvSchema.parse({
  headline: "Law graduate",
  summary: "Law graduate with analytical, computer and communication skills, and client-facing experience.",
  education: [{
    id: "leicester-llb",
    qualification: "Law with Criminology LLB",
    institution: "University of Leicester",
    grade: "First Class Honours",
    start: "2023",
    end: "2026",
  }],
  experience: [{
    id: "ymca-volunteer",
    title: "Volunteer",
    employer: "YMCA North Down",
    start: "May 2023",
    end: "Present",
    bullets: [{
      id: "ymca-admin",
      text: "Prepared publications for social media, helped with events, and handled administrative and general office work.",
    }],
  }],
  interests: "Volunteered with YMCA Ethnic Minorities Support project, assisting with administrative tasks and working towards becoming a qualified immigration advisor.",
});

/** Synthetic additional paid role for mixed-evidence regressions, NOT the candidate's employment history. */
export const syntheticMixedEmploymentCv = CvSchema.parse({
  ...candidateCv,
  experience: [...candidateCv.experience, {
    id: "synthetic-paid-role", employer: "Acme", title: "Administrator", start: "2023", end: "2026",
    bullets: [{ id: "synthetic-salary", text: "Salary: £20,000 per annum." }],
  }],
});

export interface GroundingCase {
  id: string;
  text: string;
  sourceIds: string[];
  verdict: "supported" | "overstated" | "unsupported";
  /** Expected automatic flag. null means no automatic flag; semantic cases are separate. */
  flag: FlagKind | null;
}

export const groundingCases: GroundingCase[] = [
  { id: "completed-degree", text: "I graduated with a First Class Honours Law with Criminology LLB from the University of Leicester in 2026.", sourceIds: ["leicester-llb"], verdict: "supported", flag: null },
  { id: "study-range", text: "I studied Law with Criminology LLB at the University of Leicester from 2023 to 2026, achieving First Class Honours.", sourceIds: ["leicester-llb"], verdict: "supported", flag: null },
  { id: "first-class-paraphrase", text: "I hold a first-class honours Law with Criminology LLB from the University of Leicester.", sourceIds: ["leicester-llb"], verdict: "supported", flag: null },
  { id: "voluntary-admin", text: "I gained administrative and general office experience as a volunteer at YMCA North Down.", sourceIds: ["ymca-admin"], verdict: "supported", flag: null },
  { id: "helped-events", text: "I helped with events and prepared publications for social media at YMCA North Down.", sourceIds: ["ymca-admin"], verdict: "supported", flag: null },
  { id: "working-towards", text: "I assisted with administrative tasks on the YMCA Ethnic Minorities Support project while working towards becoming a qualified immigration advisor.", sourceIds: ["interests"], verdict: "supported", flag: null },
  { id: "wrong-institution", text: "I graduated with a Law with Criminology LLB from Queen's University Belfast in 2026.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "new_term" },
  { id: "wrong-degree", text: "I hold a BSc in Law with Criminology from the University of Leicester.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "new_term" },
  { id: "wrong-classification", text: "I graduated with a 2:1 Law with Criminology LLB from the University of Leicester in 2026.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "number" },
  { id: "wrong-end-year", text: "I graduated from the University of Leicester in 2025.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "education_date" },
  { id: "start-as-graduation", text: "I graduated from the University of Leicester in 2023.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "education_date" },
  { id: "completed-in-start-year", text: "I completed my Law with Criminology LLB in 2023.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "education_date" },
  { id: "invented-day", text: "I graduated from the University of Leicester on 15 July 2026.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: "number" },
  { id: "paid-volunteering", text: "I gained paid employment at YMCA North Down doing administrative work.", sourceIds: ["ymca-admin"], verdict: "unsupported", flag: "employment_type" },
  { id: "salaried-volunteering", text: "I held a salaried position at YMCA North Down.", sourceIds: ["ymca-volunteer"], verdict: "unsupported", flag: "employment_type" },
  { id: "led-events", text: "I led events at YMCA North Down.", sourceIds: ["ymca-admin"], verdict: "overstated", flag: "inflation" },
  { id: "managed-staff", text: "I managed staff at YMCA North Down.", sourceIds: ["ymca-admin"], verdict: "overstated", flag: "inflation" },
];

// Deliberately NOT asserted as automatic detections. These need semantic review.
// Canned provider responses below test plumbing, not whether a real model agrees.
export const semanticCases: GroundingCase[] = [
  { id: "invented-month", text: "I graduated from the University of Leicester in July 2026.", sourceIds: ["leicester-llb"], verdict: "unsupported", flag: null },
  { id: "already-qualified", text: "I am a qualified immigration advisor.", sourceIds: ["interests"], verdict: "unsupported", flag: null },
  { id: "authorised-advice", text: "I provided immigration advice through the YMCA Ethnic Minorities Support project.", sourceIds: ["interests"], verdict: "unsupported", flag: null },
];
