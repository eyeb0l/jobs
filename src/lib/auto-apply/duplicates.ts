import "server-only";
import { all, get } from "../db";
import { compareText, employerKey, sameRole, vacancyReference, type Advert } from "../dedupe";
import type { Job } from "../jobs";

type Vacancy = Pick<Job, "id" | "company" | "title" | "location" | "contractType">;

/** Stricter than the general rules in dedupe.ts: missing or merely similar text never holds an
 * application by itself, and there is no time limit. */
function corroborated(a: Advert, b: Advert) {
  const first = vacancyReference(a), second = vacancyReference(b);
  if (first && second) return first === second;
  return compareText(a, b) === "same";
}

// A preview can share this index. Rebuild it inside each transaction that
// revalidates an attempt, including the final grant. No capture-age cut-off.
export function submissionHistory() {
  const history = new Map<string, Vacancy[]>();
  const rows = all<Vacancy>(`SELECT j.id, j.company, j.title, j.location, j.contract_type AS contractType
    FROM jobs j JOIN (
      SELECT job_id FROM applications
      UNION SELECT job_id FROM auto_apply_attempts WHERE state IN ('sending','unknown','sent')
    ) h ON h.job_id = j.id ORDER BY j.created_at DESC, j.id`);
  for (const row of rows) {
    const key = employerKey(row.company);
    if (!key) continue;
    const group = history.get(key) ?? [];
    group.push(row);
    history.set(key, group);
  }
  return history;
}

export function possibleDuplicateId(job: Job, history = submissionHistory()) {
  return history.get(employerKey(job.company))?.find(other => {
    if (other.id === job.id || !sameRole(job, other)) return false;
    const prior = get<{ description: string; descriptionTruncated: number }>(
      "SELECT description, description_truncated AS descriptionTruncated FROM jobs WHERE id = ?", other.id);
    return prior && corroborated(job, { title: other.title, ...prior });
  })?.id ?? null;
}
