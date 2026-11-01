import { htmlToText } from "../text";
import type { NormalisedJob, RemoteType } from "../types";
import { getJSON, inferRemote, toISO } from "./http";

/** Board slugs are the part of the careers URL after the provider's domain. */
export function cleanSlug(s: string): string {
  return s.trim().replace(/^https?:\/\/[^/]+\//, "").replace(/\/.*$/, "").toLowerCase();
}

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  content?: string;
  updated_at?: string;
  first_published?: string;
  company_name?: string;
  application_deadline?: string | null;
}

export async function fetchGreenhouse(slug: string): Promise<NormalisedJob[]> {
  const s = cleanSlug(slug);
  const data = await getJSON<{ jobs: GreenhouseJob[] }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(s)}/jobs?content=true`);
  return data.jobs.map((j) => {
    const description = htmlToText(j.content);
    const location = j.location?.name ?? null;
    return {
      source: "greenhouse",
      externalId: `${s}:${j.id}`,
      url: j.absolute_url,
      applyUrl: j.absolute_url,
      title: j.title.trim(),
      company: j.company_name ?? s,
      location,
      remote: inferRemote(location, j.title),
      description,
      postedAt: toISO(j.first_published ?? j.updated_at),
      closingDate: toISO(j.application_deadline),
    };
  });
}

interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  categories?: { location?: string; commitment?: string; team?: string; allLocations?: string[] };
  workplaceType?: string;
  country?: string;
  descriptionPlain?: string;
  lists?: { text: string; content: string }[];
  additionalPlain?: string;
  createdAt?: number;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
}

export async function fetchLever(slugInput: string): Promise<NormalisedJob[]> {
  // "eu:slug" uses Lever's EU instance.
  const eu = slugInput.trim().toLowerCase().startsWith("eu:");
  const s = cleanSlug(slugInput.replace(/^eu:/i, ""));
  const host = eu ? "api.eu.lever.co" : "api.lever.co";
  const data = await getJSON<LeverJob[]>(`https://${host}/v0/postings/${encodeURIComponent(s)}?mode=json`);
  return data.map((j) => {
    const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n\n");
    const description = [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n").trim();
    const wt = (j.workplaceType ?? "").toLowerCase();
    const remote: RemoteType = wt === "remote" ? "remote" : wt === "hybrid" ? "hybrid" : wt === "on-site" || wt === "onsite" ? "onsite" : inferRemote(j.categories?.location);
    const loc = j.categories?.allLocations?.join(" / ") || j.categories?.location || null;
    return {
      source: "lever",
      externalId: `${s}:${j.id}`,
      url: j.hostedUrl,
      applyUrl: j.applyUrl ?? j.hostedUrl,
      title: j.text.trim(),
      company: s,
      location: loc,
      remote,
      remoteRegions: remote === "remote" ? [loc ?? "", j.country ?? ""].filter(Boolean) : undefined,
      salaryMin: j.salaryRange?.min ?? null,
      salaryMax: j.salaryRange?.max ?? null,
      salaryCurrency: j.salaryRange?.currency ?? null,
      salaryPeriod: j.salaryRange?.interval ?? null,
      contractType: j.categories?.commitment ?? null,
      description,
      postedAt: toISO(j.createdAt),
    };
  });
}

interface AshbyJob {
  id: string;
  title: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  isRemote?: boolean;
  workplaceType?: string;
  employmentType?: string;
  descriptionPlain?: string;
  publishedAt?: string;
  jobUrl: string;
  applyUrl?: string;
  isListed?: boolean;
  compensation?: { compensationTierSummary?: string };
}

export async function fetchAshby(slug: string): Promise<NormalisedJob[]> {
  const s = cleanSlug(slug);
  const data = await getJSON<{ jobs: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(s)}?includeCompensation=true`,
  );
  return data.jobs
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const locs = [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean) as string[];
      const wt = (j.workplaceType ?? "").toLowerCase();
      const remote: RemoteType = wt === "remote" || (j.isRemote && wt !== "hybrid" && wt !== "onsite") ? "remote" : wt === "hybrid" ? "hybrid" : wt === "onsite" ? "onsite" : "unknown";
      return {
        source: "ashby",
        externalId: `${s}:${j.id}`,
        url: j.jobUrl,
        applyUrl: j.applyUrl ?? j.jobUrl,
        title: j.title.trim(),
        company: s,
        location: locs.join(" / ") || null,
        remote,
        remoteRegions: remote === "remote" ? locs : undefined,
        salaryText: j.compensation?.compensationTierSummary ?? null,
        contractType: j.employmentType ?? null,
        description: j.descriptionPlain ?? "",
        postedAt: toISO(j.publishedAt),
      };
    });
}
