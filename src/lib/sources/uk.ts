import { htmlToText } from "../text";
import type { NormalisedJob } from "../types";
import { getJSON, inferRemote, toISO, ukDate } from "./http";

interface AdzunaResult {
  id: string;
  title: string;
  description: string;
  redirect_url: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_type?: string;
  contract_time?: string;
}

/** Adzuna UK search (free developer key from developer.adzuna.com). */
export async function fetchAdzuna(opts: {
  appId: string;
  appKey: string;
  keywords: string[];
  location: string;
  radiusMiles: number;
  maxAgeDays: number;
}): Promise<NormalisedJob[]> {
  const out: NormalisedJob[] = [];
  for (const what of opts.keywords.slice(0, 5)) {
    const params = new URLSearchParams({
      app_id: opts.appId,
      app_key: opts.appKey,
      results_per_page: "50",
      what,
      where: opts.location,
      distance: String(Math.round(opts.radiusMiles * 1.609)),
      max_days_old: String(opts.maxAgeDays),
      sort_by: "date",
      "content-type": "application/json",
    });
    const data = await getJSON<{ results: AdzunaResult[] }>(`https://api.adzuna.com/v1/api/jobs/gb/search/1?${params}`);
    for (const r of data.results ?? []) {
      const predicted = String(r.salary_is_predicted) === "1";
      const title = htmlToText(r.title);
      const description = htmlToText(r.description);
      out.push({
        source: "adzuna",
        externalId: String(r.id),
        url: r.redirect_url,
        applyUrl: r.redirect_url,
        title,
        company: r.company?.display_name ?? null,
        location: r.location?.display_name ?? null,
        remote: inferRemote(title, description),
        salaryMin: predicted ? null : (r.salary_min ?? null),
        salaryMax: predicted ? null : (r.salary_max ?? null),
        salaryCurrency: "GBP",
        salaryPeriod: "year",
        contractType: [r.contract_type, r.contract_time].filter(Boolean).join(", ").replace(/_/g, " ") || null,
        description,
        descriptionTruncated: true,
        postedAt: toISO(r.created),
      });
    }
  }
  return out;
}

interface ReedResult {
  jobId: number;
  employerName?: string;
  jobTitle: string;
  locationName?: string;
  minimumSalary?: number | null;
  maximumSalary?: number | null;
  currency?: string | null;
  expirationDate?: string;
  date?: string;
  jobDescription?: string;
  jobUrl: string;
}

interface ReedDetail {
  jobDescription?: string;
  externalUrl?: string | null;
  contractType?: string;
  fullTime?: boolean;
  partTime?: boolean;
  salaryType?: string;
  yearlyMinimumSalary?: number | null;
  yearlyMaximumSalary?: number | null;
}

/** Reed.co.uk Jobseeker API (free key). Search descriptions are truncated; details fetched for the first N. */
export async function fetchReed(opts: {
  apiKey: string;
  keywords: string[];
  location: string;
  radiusMiles: number;
  maxAgeDays: number;
  detailLimit?: number;
}): Promise<NormalisedJob[]> {
  const auth = { Authorization: `Basic ${Buffer.from(`${opts.apiKey}:`).toString("base64")}` };
  const out: NormalisedJob[] = [];
  const cutoff = Date.now() - opts.maxAgeDays * 86400_000;
  let details = 0;
  for (const kw of opts.keywords.slice(0, 5)) {
    const params = new URLSearchParams({
      keywords: kw,
      locationName: opts.location,
      distanceFromLocation: String(opts.radiusMiles),
      resultsToTake: "100",
    });
    const data = await getJSON<{ results: ReedResult[] }>(`https://www.reed.co.uk/api/1.0/search?${params}`, { headers: auth });
    for (const r of data.results ?? []) {
      const posted = ukDate(r.date);
      if (posted && Date.parse(posted) < cutoff) continue;
      let description = htmlToText(r.jobDescription);
      let truncated = true;
      let extra: ReedDetail | null = null;
      if (details < (opts.detailLimit ?? 30)) {
        try {
          extra = await getJSON<ReedDetail>(`https://www.reed.co.uk/api/1.0/jobs/${r.jobId}`, { headers: auth });
          details++;
          if (extra.jobDescription) {
            description = htmlToText(extra.jobDescription);
            truncated = false;
          }
        } catch {
          /* keep the truncated description */
        }
      }
      out.push({
        source: "reed",
        externalId: String(r.jobId),
        url: r.jobUrl,
        applyUrl: extra?.externalUrl || r.jobUrl,
        title: r.jobTitle.trim(),
        company: r.employerName ?? null,
        location: r.locationName ?? null,
        remote: inferRemote(r.jobTitle, description),
        salaryMin: extra?.yearlyMinimumSalary ?? r.minimumSalary ?? null,
        salaryMax: extra?.yearlyMaximumSalary ?? r.maximumSalary ?? null,
        salaryCurrency: r.currency ?? "GBP",
        salaryPeriod: extra?.yearlyMinimumSalary ? "year" : (extra?.salaryType ?? null),
        contractType: [extra?.contractType, extra?.fullTime ? "full time" : extra?.partTime ? "part time" : null].filter(Boolean).join(", ") || null,
        description,
        descriptionTruncated: truncated,
        postedAt: posted,
        closingDate: ukDate(r.expirationDate),
      });
    }
  }
  return out;
}
