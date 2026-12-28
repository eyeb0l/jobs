import { sha256 } from "../crypto";
import { getMeta, setMeta } from "../settings";
import { htmlToText } from "../text";
import type { NormalisedJob } from "../types";
import { getJSON, inferRemote, toISO, ukDate } from "./http";
import type { BoardSearch } from "./plan";

/** The key or quota is the problem, so asking again would fail too. */
const isRefused = (message: string) => /^HTTP (?:401|403|429)\b/.test(message);
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Runs each place's searches in turn. The home search failing fails the source, as there's nothing to show.
 * A relocation place failing is reported without losing what the others found.
 */
async function searchPlaces(searches: BoardSearch[], run: (search: BoardSearch) => Promise<string | undefined>): Promise<string | undefined> {
  const failed: string[] = [];
  for (const search of searches) {
    try {
      const warning = await run(search);
      if (warning) {
        failed.push(warning);
        if (isRefused(warning)) break;
      }
    } catch (err) {
      if (!search.relocation) throw err;
      const message = messageOf(err);
      failed.push(`${search.location} (${message})`);
      if (isRefused(message)) break;
    }
  }
  return failed.length ? `Couldn’t search ${failed.join("; ")}` : undefined;
}

/**
 * Keeps the first copy of each advert. When a relocation search returns one that's already here, it still notes
 * that the place is nearby: the home search runs first, and may find a small town only the later search explains.
 */
function collector<Id>() {
  const byId = new Map<Id, NormalisedJob>();
  return {
    jobs: byId,
    /** True when it's a repeat, so there's nothing more to read. */
    repeat(id: Id, { relocation, location }: BoardSearch): boolean {
      const earlier = byId.get(id);
      if (earlier && relocation) earlier.foundNear ??= location;
      return !!earlier;
    },
  };
}

interface Found {
  jobs: NormalisedJob[];
  duplicates: number;
  warning?: string;
}

// Broad search revisits the newest results and advances through two more
// pages per place. Four places still fit the existing 12-query allowance.
async function searchPages(
  board: string, search: BoardSearch, broad: boolean, pageSize: number,
  visit: (keyword: string, page: number) => Promise<number>,
) {
  if (!broad) {
    for (const keyword of search.keywords) await visit(keyword, 1);
    return;
  }
  const key = "broad:" + board + ":" + sha256(search.location);
  let page = 1;
  for (let i = 0; i < 3; i++) {
    let size;
    try {
      size = await visit("", page);
    } catch (err) {
      if (page === 1) throw err;
      // Keep the pages already read. Restart a stale page range next time.
      if (/^HTTP (400|404)\b/.test(messageOf(err))) setMeta(key, "2");
      return `${messageOf(err)} at page ${page} for ${search.location}`;
    }
    if (size < pageSize) {
      setMeta(key, "2");
      break;
    }
    page = page === 1 ? Number(getMeta(key)) || 2 : page + 1;
    setMeta(key, String(page));
  }
}

interface AdzunaResult {
  id: string;
  title: string;
  description: string;
  redirect_url: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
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
  searches: BoardSearch[];
  radiusMiles: number;
  maxAgeDays: number;
  broad?: boolean;
  allowTerm?: (term: string) => boolean;
}): Promise<Found> {
  const found = collector<string>();
  const warning = await searchPlaces(opts.searches, async (search) => {
    const { location, relocation } = search;
    return searchPages("adzuna", search, !!opts.broad, 50, async (keyword, page) => {
      if (keyword && opts.allowTerm && !opts.allowTerm(keyword)) return 0;
      const params = new URLSearchParams({
        app_id: opts.appId,
        app_key: opts.appKey,
        results_per_page: "50",
        ...(keyword && { what: keyword }),
        where: location,
        distance: String(Math.round(opts.radiusMiles * 1.609)),
        max_days_old: String(opts.maxAgeDays),
        sort_by: "date",
        "content-type": "application/json",
      });
      const data = await getJSON<{ results: AdzunaResult[] }>(`https://api.adzuna.com/v1/api/jobs/gb/search/${page}?${params}`);
      for (const r of data.results ?? []) {
        if (found.repeat(String(r.id), search)) continue;
        const predicted = String(r.salary_is_predicted) === "1";
        const title = htmlToText(r.title);
        const description = htmlToText(r.description);
        found.jobs.set(String(r.id), {
          source: "adzuna",
          externalId: String(r.id),
          url: r.redirect_url,
          applyUrl: r.redirect_url,
          title,
          company: r.company?.display_name ?? null,
          location: r.location?.display_name ?? null,
          foundNear: relocation && location,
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
      return data.results?.length ?? 0;
    });
  });
  return { jobs: [...found.jobs.values()], duplicates: 0, warning };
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

/** Full descriptions fetched per run. Relocation places share a separate allowance, so they can't use up the home one. */
const REED_DETAILS = 30;
const REED_SHARED_DETAILS = 20;

/** Reed.co.uk Jobseeker API (free key). Search descriptions are truncated; details fetched for the first N new ones. */
export async function fetchReed(opts: {
  apiKey: string;
  searches: BoardSearch[];
  radiusMiles: number;
  maxAgeDays: number;
  broad?: boolean;
  allowTerm?: (term: string) => boolean;
  /** Already stored, so its full description isn't needed again. */
  known?: (id: string) => boolean;
}): Promise<Found> {
  const auth = { Authorization: `Basic ${Buffer.from(`${opts.apiKey}:`).toString("base64")}` };
  const found = collector<number>();
  const cutoff = Date.now() - opts.maxAgeDays * 86400_000;
  const places = opts.searches.filter((search) => search.relocation).length;
  let detailsRefused: string | undefined;
  const warning = await searchPlaces(opts.searches, async (search) => {
    const { location, relocation } = search;
    let details = !places ? REED_DETAILS : relocation ? Math.floor(REED_SHARED_DETAILS / places) : REED_SHARED_DETAILS;
    return searchPages("reed", search, !!opts.broad, 100, async (keyword, page) => {
      if (keyword && opts.allowTerm && !opts.allowTerm(keyword)) return 0;
      const params = new URLSearchParams({
        ...(keyword ? { keywords: keyword } : { resultsToSkip: String((page - 1) * 100) }),
        locationName: location,
        distanceFromLocation: String(opts.radiusMiles),
        resultsToTake: "100",
      });
      const data = await getJSON<{ results: ReedResult[] }>(`https://www.reed.co.uk/api/1.0/search?${params}`, { headers: auth });
      for (const r of data.results ?? []) {
        const posted = ukDate(r.date);
        if (found.repeat(r.jobId, search) || (posted && Date.parse(posted) < cutoff)) continue;
        let description = htmlToText(r.jobDescription);
        let truncated = true;
        let extra: ReedDetail | null = null;
        if (details > 0 && !detailsRefused && !opts.known?.(String(r.jobId))) {
          details--;
          try {
            extra = await getJSON<ReedDetail>(`https://www.reed.co.uk/api/1.0/jobs/${r.jobId}`, { headers: auth });
            if (extra.jobDescription) {
              description = htmlToText(extra.jobDescription);
              truncated = false;
            }
          } catch (err) {
            // Keep the truncated description.
            const message = messageOf(err);
            if (isRefused(message)) detailsRefused = `Couldn’t get full descriptions (${message})`;
          }
        }
        found.jobs.set(r.jobId, {
          source: "reed",
          externalId: String(r.jobId),
          url: r.jobUrl,
          applyUrl: extra?.externalUrl || r.jobUrl,
          title: r.jobTitle.trim(),
          company: r.employerName ?? null,
          location: r.locationName ?? null,
          foundNear: relocation && location,
          remote: inferRemote(r.jobTitle, description),
          salaryMin: extra?.yearlyMinimumSalary ?? r.minimumSalary ?? null,
          salaryMax: extra?.yearlyMaximumSalary ?? r.maximumSalary ?? null,
          salaryCurrency: r.currency ?? "GBP",
          salaryPeriod: extra?.yearlyMaximumSalary != null ? "year" : (extra?.salaryType ?? null),
          contractType: [extra?.contractType, extra?.fullTime ? "full time" : extra?.partTime ? "part time" : null].filter(Boolean).join(", ") || null,
          description,
          descriptionTruncated: truncated,
          postedAt: posted,
          closingDate: ukDate(r.expirationDate),
        });
      }
      return data.results?.length ?? 0;
    });
  });
  return { jobs: [...found.jobs.values()], duplicates: 0, warning: [warning, detailsRefused].filter(Boolean).join("; ") || undefined };
}
