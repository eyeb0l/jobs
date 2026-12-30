import { aiAvailable } from "@/lib/ai/client";
import { ADVERT_CHECKS, json, preflight, requireToken } from "@/lib/extension-api";
import { canonicalJobUrl, directListing } from "@/lib/job-url";
import { findByUrl } from "@/lib/jobs";
import { getConfig } from "@/lib/settings";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Checks the connection and whether the page being viewed is already saved. */
export async function GET(req: Request) {
  const token = requireToken(req);
  if (token instanceof Response) return token;
  const raw = new URL(req.url).searchParams.get("url");
  const url = raw && raw.length <= 4000 ? raw : null;
  let existing = null;
  if (url) {
    const job = findByUrl(canonicalJobUrl(url));
    if (job) existing = { id: job.id, title: job.title, company: job.company, status: job.applicationStatus ? (APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus] ?? job.applicationStatus) : job.triage === "saved" ? "Saved" : null, path: `/jobs/${job.id}` };
  }
  const rule = getConfig().autoApply;
  const autoApply = token.autofill && rule.browserId === token.id ? rule.mode : "off";
  // Saving from a second browser can make a vacancy eligible on the selected one.
  const site = directListing(url)?.site;
  const autoApplyOnSave = rule.mode === "send" && !!site && rule.sites.includes(site);
  return json(req, { ok: true, app: "jobs", advertChecks: ADVERT_CHECKS, connection: token.name, autofill: token.autofill, autoApply,
    autoApplySites: autoApply === "off" ? [] : rule.sites, autoApplyOnSave, site, aiExtraction: aiAvailable("job_extract"), existing });
}
