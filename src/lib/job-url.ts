/** Query parameters that only track where a click came from. Anything else is kept, since some sites identify the job in the query (e.g. Indeed `jk`, Greenhouse `gh_jid`). */
const TRACKING = new RegExp("^(?:" + [
  "utm_.*", "gclid", "gclsrc", "gbraid", "wbraid", "gad_source", "gad_campaignid", "srsltid", "_ga", "_gl",
  "fbclid", "igshid", "msclkid", "yclid", "ttclid", "twclid", "li_fat_id", "mc_[ce]id", "mkt_tok", "_hsenc", "_hsmi", "hsctatracking",
  "ref", "refid", "referrer", "trk", "trkinfo", "trackingid", "src", "source", "from", "origin", "campaign", "cmp", "sid", "lipi", "ebp",
  "lever-(?:source|origin)(?:\\[\\])?", "gh_src",
].join("|") + ")$", "i");

/** NIJobs serves the same advert at /job/<id> and /job/<title>/<employer>-job<id>.
 * Only the advert path may be used for unattended navigation. */
export function niJobsListing(raw: string | null) {
  if (!raw || !URL.canParse(raw)) return null;
  const u = new URL(raw);
  if (!["https://www.nijobs.com", "https://nijobs.com"].includes(u.origin) || u.username || u.password) return null;
  const match = /^\/job\/(?:[a-z0-9-]+\/[a-z0-9-]+-job)?([1-9]\d{5,11})\/?$/i.exec(u.pathname);
  if (!match) return null;
  const listing = match[1]!;
  for (const [name, value] of u.searchParams) {
    if (/^(?:(?:job|listing|vacancy)[_-]?id|job)$/i.test(name) && value !== listing) return null;
  }
  return { listing, url: "https://www.nijobs.com" + u.pathname };
}

export const APPLY_SITES = ["NIJobs", "NIJobFinder"] as const;
export type ApplySite = (typeof APPLY_SITES)[number];
const finderOrigins = ["https://www.nijobfinder.co.uk", "https://nijobfinder.co.uk"];
const finderPath = /^\/job\/([1-9]\d{5,11})(?:\/[a-z0-9-]+)?\/?$/i;

/** Match capture.js by host. Even a query that disqualifies unattended
 * navigation can leave a board form outside the structured advert. */
export function advertBoard(raw: string | null): ApplySite | null {
  const url = raw && URL.parse(raw);
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/^www\./, "");
  if (host === "nijobs.com") return "NIJobs";
  if (host === "nijobfinder.co.uk") return "NIJobFinder";
  return null;
}

// Existing NIJobs keys are bare numbers. Keep them intact, including records
// retained after deletion, and namespace NIJobFinder's independent numbers.
export function listingSite(listing: string): ApplySite {
  return listing.startsWith("nijobfinder:") ? "NIJobFinder" : "NIJobs";
}

export function directListing(raw: string | null) {
  const niJobs = niJobsListing(raw);
  if (niJobs) return { ...niJobs, site: "NIJobs" as const };
  if (!raw || !URL.canParse(raw)) return null;
  const u = new URL(raw);
  if (!finderOrigins.includes(u.origin) || u.username || u.password) return null;
  const match = finderPath.exec(u.pathname);
  if (!match) return null;
  for (const [name, value] of u.searchParams) {
    if (/^(?:(?:job|listing|vacancy)[_-]?id|job|id)$/i.test(name) && value !== match[1]) return null;
    if (/url|redirect|return|destination|target/i.test(name) || /https?:|\/\//i.test(value)) return null;
  }
  return { site: "NIJobFinder" as const, listing: "nijobfinder:" + match[1], url: "https://www.nijobfinder.co.uk" + u.pathname };
}

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const UUID = new RegExp(`^${uuid}$`, "i");
// The advert's path, without the application form that sits below it.
const LEVER = new RegExp(`^(/[^/]+/(${uuid}))(?:/apply)?/?$`, "i");
const ASHBY = new RegExp(`^(/[^/]+/(${uuid}))(?:/application)?/?$`, "i");
// List the country domains. A pattern that allows any ending would also accept indeed.com.example.org.
const INDEED = /^(?:[a-z]+\.)?indeed\.(?:com|ie|de|fr|ca|nl|es|it|be|at|ch|pt|pl|se|jp|co\.(?:uk|in|za)|com\.(?:au|br|mx|sg))$/;

/**
 * The board and advert number a link identifies, however the link is written. `url` is the advert's
 * own page, for boards where the rest of the link is known to be noise.
 * This only recognises copies. Unattended navigation still depends on directListing above.
 */
export function jobListing(raw: string | null): { board: string; id: string; url?: string } | null {
  const direct = directListing(raw);
  if (direct) return { board: direct.site.toLowerCase(), id: direct.listing.split(":").at(-1)!, url: direct.url };
  if (!raw || !URL.canParse(raw)) return null;
  const u = new URL(raw);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
  const { hostname: host, pathname: path } = u;
  const param = (name: string) => [...u.searchParams].find(([key]) => key.toLowerCase() === name)?.[1] ?? "";
  let match: RegExpExecArray | null;

  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = u.searchParams.get("currentJobId") ?? /\/jobs\/view\/(?:[^/]*-)?(\d+)/.exec(path)?.[1];
    return id && /^\d+$/.test(id) ? { board: "linkedin", id, url: `https://www.linkedin.com/jobs/view/${id}/` } : null;
  }
  if (INDEED.test(host)) {
    const id = u.searchParams.get("vjk") ?? u.searchParams.get("jk");
    return id && /^[\w-]+$/.test(id) ? { board: "indeed", id, url: `https://${host}/viewjob?jk=${id}` } : null;
  }
  // Greenhouse redirects its older boards.* links to job-boards.*, and keeps the EU service separate.
  const greenhouse = /^(?:job-)?boards\.((?:eu\.)?greenhouse\.io)$/.exec(host);
  if (greenhouse) {
    match = /^\/([^/]+)\/jobs\/(\d+)\/?$/.exec(path);
    const embedded = /^\/embed\/job_app\/?$/.test(path);
    const slug = match?.[1] ?? (embedded ? param("for") : "");
    const id = match?.[2] ?? (embedded ? param("token") : "");
    if (/^[\w-]+$/.test(slug) && /^\d+$/.test(id)) {
      return { board: "greenhouse", id, url: `https://job-boards.${greenhouse[1]}/${slug}/jobs/${id}` };
    }
  }
  if (/^jobs\.(?:eu\.)?lever\.co$/.test(host) && (match = LEVER.exec(path))) {
    return { board: "lever", id: match[2]!.toLowerCase(), url: `https://${host}${match[1]}` };
  }
  if (host === "jobs.ashbyhq.com" && (match = ASHBY.exec(path))) {
    return { board: "ashby", id: match[2]!.toLowerCase(), url: `https://${host}${match[1]}` };
  }
  if (/^(?:www\.)?reed\.co\.uk$/.test(host) && (match = /^(\/jobs\/(?:[^/]+\/)*(\d{5,}))\/?$/.exec(path))) {
    return { board: "reed", id: match[2]!, url: `https://www.reed.co.uk${match[1]}` };
  }
  // Adzuna's landing links carry parameters its redirect may need, so only the number is used.
  if (/^(?:www\.)?adzuna\.co\.uk$/.test(host) && (match = /^\/jobs\/(?:land\/ad|details)\/(\d+)\/?$/.exec(path))) {
    return { board: "adzuna", id: match[1]! };
  }
  if (/^(?:www\.)?jobapplyni\.com$/.test(host) && /^\/vacancy\/vacancydetail\/?$/i.test(path) && /^\d+$/.test(param("id"))) {
    return { board: "jobapplyni", id: param("id"), url: `https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=${param("id")}` };
  }
  if (host === "jobs.hscni.net" && (match = /^(\/Job\/(\d+)(?:\/[^/]+)?)\/?$/i.exec(path))) {
    return { board: "hscni", id: match[2]!, url: `https://${host}${match[1]}` };
  }
  if (host === "irecruit-ext.hrconnect.nigov.net" && /^\/jobs\/vacancies-details\.aspx$/i.test(path) && UUID.test(param("id"))) {
    return { board: "nics", id: param("id").toLowerCase() };
  }
  // Employers embed Greenhouse and Ashby adverts on their own careers pages.
  if (/^\d+$/.test(param("gh_jid"))) return { board: "greenhouse", id: param("gh_jid") };
  if (UUID.test(param("ashby_jid"))) return { board: "ashby", id: param("ashby_jid").toLowerCase() };
  return null;
}

/**
 * A stable URL for a job advert: drops the fragment and tracking parameters, and maps search views,
 * application pages and alternative hosts of the boards above to the advert's own page.
 */
export function canonicalJobUrl(input: string): string {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return input.trim();
  }
  u.hash = "";
  const listing = jobListing(u.href);
  if (listing?.url) return listing.url;
  // Preserve a rejected listing's query. Generic tracking cleanup could
  // otherwise erase a redirect and make the saved URL eligible to send.
  if (finderOrigins.includes(u.origin) && finderPath.test(u.pathname)) return u.href;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.toString();
}

/** Dedupe key for a job identified by its advert URL (jobs without a source ID). */
export function urlDedupeKey(url: string): string {
  const u = canonicalJobUrl(url);
  const q = u.indexOf("?");
  const base = (q < 0 ? u : u.slice(0, q)).replace(/\/$/, "").toLowerCase();
  return `url:${base}${q < 0 ? "" : u.slice(q)}`;
}

/** Compares two links: the same board and advert number, or otherwise the same cleaned URL. */
export function linkKey(url: string): string {
  const listing = jobListing(url);
  return listing ? `${listing.board}:${listing.id}` : urlDedupeKey(url);
}
