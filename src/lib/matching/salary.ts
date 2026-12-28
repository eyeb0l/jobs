import type { NormalisedJob } from "../types";

type Pay = Pick<NormalisedJob, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod" | "salaryText">;

/** Only exclude a known GBP annual ceiling. A minimum alone, estimates,
 * pro rata wording, hourly pay and other currencies need human review. */
export function belowSalary(job: Pay, minimum: number | null) {
  if (!minimum || /pro[ -]?rata/i.test(job.salaryText ?? "")) return false;
  if (job.salaryMax != null) {
    return /^(gbp|£)$/i.test(job.salaryCurrency ?? "") && /^(annual(ly)?|year(ly)?|per[ -](year|annum))$/i.test(job.salaryPeriod ?? "") &&
      job.salaryMax > 0 && job.salaryMax >= (job.salaryMin ?? 0) && job.salaryMax < minimum;
  }
  const match = /^(?:up to\s+)?£\s*([\d,]+(?:\.\d+)?k?)(?:\s*(?:-|–|—|to)\s*£?\s*([\d,]+(?:\.\d+)?k?))?\s*(?:per (?:year|annum)|p\.?a\.?|annual(?:ly)?|\/year)?\.?$/i.exec(job.salaryText?.trim() ?? "");
  if (!match) return false;
  const pounds = (s: string) => Number(s.replace(/,|k/gi, "")) * (/k$/i.test(s) ? 1000 : 1);
  const ceiling = pounds(match[2] ?? match[1]);
  return ceiling >= 10000 && ceiling >= pounds(match[1]) && ceiling < minimum;
}
