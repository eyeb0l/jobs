/** Query parameters that only track where a click came from. Anything else is kept, since some sites identify the job in the query (e.g. Indeed `jk`, Greenhouse `gh_jid`). */
const TRACKING = /^(utm_.*|gclid|gbraid|wbraid|fbclid|msclkid|mc_[ce]id|_ga|_gl|ref|refid|referrer|trk|trkinfo|trackingid|src|source|from|origin|campaign|cmp|sid|lipi|ebp|lever-(source|origin)|gh_src)$/i;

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
