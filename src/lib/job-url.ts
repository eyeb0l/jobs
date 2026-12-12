/** Query parameters that only track where a click came from. Anything else is kept, since some sites identify the job in the query (e.g. Indeed `jk`, Greenhouse `gh_jid`). */
const TRACKING = /^(utm_.*|gclid|gbraid|wbraid|fbclid|msclkid|mc_[ce]id|_ga|_gl|ref|refid|referrer|trk|trkinfo|trackingid|src|source|from|origin|campaign|cmp|sid|lipi|ebp|lever-(source|origin)|gh_src)$/i;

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

/**
 * A stable URL for a job advert: drops the fragment and tracking parameters, and maps the
 * two-pane search views of LinkedIn and Indeed to the advert's own page.
 */
export function canonicalJobUrl(input: string): string {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return input.trim();
  }
  u.hash = "";
  const host = u.hostname.toLowerCase();
  const advert = directListing(u.href);
  if (advert) return advert.url;
  // Preserve a rejected listing's query. Generic tracking cleanup could
  // otherwise erase a redirect and make the saved URL eligible to send.
  if (finderOrigins.includes(u.origin) && finderPath.test(u.pathname)) return u.href;
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = u.searchParams.get("currentJobId") ?? u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1];
    if (id && /^\d+$/.test(id)) return `https://www.linkedin.com/jobs/view/${id}/`;
  }
  if (/(^|\.)indeed\.[a-z.]+$/.test(host)) {
    const jk = u.searchParams.get("vjk") ?? u.searchParams.get("jk");
    if (jk && /^[\w-]+$/.test(jk)) return `https://${host}/viewjob?jk=${jk}`;
  }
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
