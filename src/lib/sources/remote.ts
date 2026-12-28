import { getMeta, setMeta } from "../settings";
import { htmlToText } from "../text";
import type { NormalisedJob } from "../types";
import { getJSON, toISO } from "./http";

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

/** Remotive: all remote jobs in one call (their terms ask for ≤4 calls/day and attribution). */
/** "Remote (A, B, C +12 more)" — keep long eligibility lists readable. */
export function remoteLabel(regions: string[]): string {
  if (!regions.length) return "Remote (worldwide)";
  const uk = regions.find((r) => /united kingdom|^uk$/i.test(r.trim()));
  const shown = regions.length > 4 ? [...new Set([uk, ...regions.slice(0, 3)].filter(Boolean))] : regions;
  return `Remote (${shown.join(", ")}${regions.length > shown.length ? ` +${regions.length - shown.length} more` : ""})`;
}

export async function fetchRemotive(): Promise<NormalisedJob[]> {
  const data = await getJSON<{ jobs: RemotiveJob[] }>("https://remotive.com/api/remote-jobs", { timeoutMs: 30_000 });
  return data.jobs.map((j) => ({
    source: "remotive",
    externalId: String(j.id),
    url: j.url,
    applyUrl: j.url,
    title: j.title.trim(),
    company: j.company_name,
    location: j.candidate_required_location ? `Remote (${j.candidate_required_location})` : "Remote",
    remote: "remote",
    remoteRegions: j.candidate_required_location ? [j.candidate_required_location] : [],
    salaryText: j.salary || null,
    contractType: j.job_type?.replace(/_/g, " ") ?? null,
    description: htmlToText(j.description),
    postedAt: toISO(j.publication_date ? j.publication_date + "Z" : null),
  }));
}

interface HimalayasJob {
  title: string;
  excerpt?: string;
  companyName?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string | null;
  salaryPeriod?: string | null;
  locationRestrictions?: string[];
  description?: string;
  pubDate?: number | string;
  expiryDate?: number | string;
  applicationLink?: string;
  guid: string;
}

export async function fetchHimalayas(keywords: string[]): Promise<NormalisedJob[]> {
  return (await himalayasPages(keywords)).jobs;
}

export async function himalayasPages(keywords?: string[], allowTerm?: (term: string) => boolean) {
  const broad = !keywords;
  const out: NormalisedJob[] = [];
  const key = "himalayas_broad_cursor";
  let cursor = "";
  for (let i = 0; i < (broad ? 4 : Math.min(4, keywords.length)); i++) {
    if (!broad && allowTerm && !allowTerm(keywords[i])) continue;
    const url = broad ? "https://himalayas.app/jobs/api?limit=20" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")
      : `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(keywords[i])}&limit=20`;
    let data;
    try {
      data = await getJSON<{ jobs: HimalayasJob[]; nextCursor?: string }>(url);
    } catch (err) {
      if (!cursor) throw err;
      if (err instanceof Error && /^HTTP (400|404)\b/.test(err.message)) setMeta(key, "");
      return { jobs: out, duplicates: 0, warning: "Some Himalayas result pages could not be read." };
    }
    for (const j of data.jobs ?? []) {
      const regions = j.locationRestrictions ?? [];
      out.push({
        source: "himalayas",
        externalId: j.guid,
        url: j.guid,
        applyUrl: j.applicationLink ?? j.guid,
        title: j.title.trim(),
        company: j.companyName ?? null,
        location: remoteLabel(regions),
        remote: "remote",
        remoteRegions: regions,
        salaryMin: j.minSalary ?? null,
        salaryMax: j.maxSalary ?? null,
        salaryCurrency: j.currency ?? null,
        salaryPeriod: j.salaryPeriod ?? null,
        contractType: j.employmentType ?? null,
        description: htmlToText(j.description) || j.excerpt || "",
        postedAt: toISO(typeof j.pubDate === "string" ? Number(j.pubDate) : j.pubDate),
        closingDate: toISO(typeof j.expiryDate === "string" ? Number(j.expiryDate) : j.expiryDate),
      });
    }
    if (broad) {
      const next = data.nextCursor;
      cursor = next && next.length <= 512 ? (!i && getMeta(key)) || next : "";
      setMeta(key, cursor);
      if (!cursor) break;
    }
  }
  return { jobs: out, duplicates: 0 };
}
