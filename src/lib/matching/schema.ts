import { z } from "zod";

// Model-facing schema: every field required (OpenAI strict mode), nullable where optional.
export const MatchSchema = z.object({
  score: z.number().describe("0-100 overall fit, per the rubric"),
  verdict: z.enum(["excellent", "strong", "worth_considering", "long_shot", "poor"]),
  headline: z.string().describe("One plain sentence summarising the fit, addressed to the candidate as 'you'"),
  strengths: z
    .array(z.object({ point: z.string(), evidence: z.string().describe("Which CV/profile facts show this") }))
    .describe("Demonstrated skills only. Name the task and cite concrete CV evidence"),
  gaps: z.array(
    z.object({
      requirement: z.string(),
      importance: z.enum(["essential", "desirable", "unspecified"]),
      status: z.enum(["partial", "transferable", "attainable", "not_evidenced"]),
      note: z.string().describe("Cite the related work for transferable skills. For attainable skills give a realistic learning step and timescale before starting."),
    }),
  ),
  hardBlockers: z
    .array(z.string())
    .describe("Only genuine legal/licensing prerequisites the candidate clearly cannot meet. Usually empty."),
  requirementsListed: z.number().describe("Approximate number of distinct requirements in the advert"),
  requirementsEvidenced: z.number().describe("How many of those the CV evidences fully or partially"),
  locationFit: z.enum(["good", "possible", "poor", "unknown"]),
  locationNote: z.string(),
  seniorityFit: z.enum(["under", "match", "over", "unknown"]),
  salaryNote: z.string().nullable(),
  coverLetterRequested: z.boolean().describe("True only if the advert explicitly asks for a cover letter / supporting statement"),
  applicationNotes: z.string().nullable().describe("Practical application details from the advert (how to apply, closing date, forms)"),
});
export type MatchResult = z.infer<typeof MatchSchema>;

/** A quick screen from the Decisions endpoint: probabilities only, no reasons (see screen.ts). */
export interface ScreenResult {
  /** 0–100, on the same bands as MatchResult.score: the probability-weighted midpoint of each fit band. */
  score: number;
  /** Probability of each fit band, lowest first. */
  fit: { verdict: MatchResult["verdict"]; probability: number }[];
  /** Probability that a legal or licensing prerequisite rules the candidate out. Null if the model refused. */
  hardBlocker: number | null;
}

export const VERDICT_LABELS: Record<MatchResult["verdict"], string> = {
  excellent: "Excellent fit",
  strong: "Strong fit",
  worth_considering: "Worth considering",
  long_shot: "Long shot",
  poor: "Poor fit",
};
