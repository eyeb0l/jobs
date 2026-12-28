import "server-only";
import { all } from "../db";
import type { ApplicationStatus } from "../types";

// Stage reached per application, not a probability of an offer.
const stageWeights = {
  no_response: 0, rejected: 0, agency_contact: 0.1, employer_contact: 0.25,
  screening: 0.45, interviewing: 0.75, offer: 1, accepted: 1,
} satisfies Partial<Record<ApplicationStatus, number>>;
export const MIN_OUTCOMES = 20;
export const MIN_GROUP = 8;
export const MAX_SHIFT = 4;

const dimensions = ["title", "company", "location", "workMode", "fitBand"] as const;
type Dimension = typeof dimensions[number];
export type AdaptiveAttributes = Record<Dimension, string | null>;
export const dimensionLabels = { title: "Job title", company: "Employer", location: "Location", workMode: "Work mode", fitBand: "Assessed fit" };

// Use the same stored characteristics for historical applications and prospective jobs.
// Only full assessments are comparable across the app's existing fit filter bands.
export const adaptiveColumns = `j.title, j.company, j.location,
  CASE j.remote WHEN 'remote' THEN 'Remote' WHEN 'hybrid' THEN 'Hybrid' WHEN 'onsite' THEN 'On-site' END AS workMode,
  CASE WHEN j.match_score >= 85 THEN '85–100' WHEN j.match_score >= 70 THEN '70–84'
       WHEN j.match_score >= 50 THEN '50–69' WHEN j.match_score IS NOT NULL THEN 'Below 50' END AS fitBand`;

interface Counts { count: number; weight: number; interviews: number }
interface Group extends Counts { dimension: Dimension; label: string; shift: number | null }
const counts = (): Counts => ({ count: 0, weight: 0, interviews: 0 });
const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
function record(c: Counts, weight: number) {
  c.count++;
  c.weight += weight;
  if (weight >= stageWeights.interviewing) c.interviews++;
}

export function adaptiveEvidence(mode: "adaptive" | "cv" = "adaptive") {
  // Older applications can have just a current status. Keep their strongest recorded
  // stage, counting repeated transitions and later rejections only once.
  // Recruiter introductions can progress to interview without the person applying.
  const rows = all<AdaptiveAttributes & { weight: number | null }>(`
    WITH stages AS (
      SELECT id, status FROM applications
      UNION ALL
      SELECT application_id, status FROM application_events WHERE kind IN ('created', 'status')
    ), strongest AS (
      SELECT id, MAX(CASE status ${Object.entries(stageWeights).map(([s, w]) => `WHEN '${s}' THEN ${w}`).join(" ")} END) AS weight
      FROM stages GROUP BY id
    )
    SELECT ${adaptiveColumns}, s.weight FROM strongest s
    JOIN applications a ON a.id = s.id JOIN jobs j ON j.id = a.job_id
    WHERE a.applied_at IS NOT NULL OR (j.source != 'recruiter' AND a.conversation != 'agency')`);
  const groups = new Map<string, Group>();
  const totals = { title: counts(), company: counts(), location: counts(), workMode: counts(), fitBand: counts() };
  const overall = counts();
  for (const row of rows) {
    if (row.weight === null) continue;
    record(overall, row.weight);
    for (const dimension of dimensions) {
      if (mode === "cv" && (dimension === "title" || dimension === "fitBand")) continue;
      const label = row[dimension]?.trim();
      if (!label) continue;
      record(totals[dimension], row.weight);
      const id = dimension + ":" + key(label);
      const group = groups.get(id) ?? { dimension, label, ...counts(), shift: null };
      record(group, row.weight);
      groups.set(id, group);
    }
  }
  for (const group of groups.values()) {
    const total = totals[group.dimension];
    if (overall.count < MIN_OUTCOMES || group.count < MIN_GROUP || total.count - group.count < MIN_GROUP) continue;
    const difference = group.weight / group.count - total.weight / total.count;
    // Shrink small groups towards the pooled average before applying a hard cap.
    group.shift = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, 10 * difference * group.count / (group.count + 12)));
  }
  return { overall, groups, pending: rows.length - overall.count };
}

export type AdaptiveEvidence = ReturnType<typeof adaptiveEvidence>;

export function adaptiveShift(job: AdaptiveAttributes, evidence: AdaptiveEvidence) {
  const shifts: number[] = [];
  for (const dimension of dimensions) {
    const value = job[dimension];
    if (!value) continue;
    const group = evidence.groups.get(dimension + ":" + key(value));
    if (group?.shift != null) shifts.push(group.shift);
  }
  // Correlated attributes must not stack into a large boost.
  return shifts.length ? Math.round(10 * shifts.reduce((a, b) => a + b, 0) / shifts.length) / 10 : 0;
}
