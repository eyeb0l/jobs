import { aiAvailable } from "@/lib/ai/client";
import { json, preflight, requireToken } from "@/lib/extension-api";
import { canonicalJobUrl, niJobsListing } from "@/lib/job-url";
import { findByUrl } from "@/lib/jobs";
import { getConfig } from "@/lib/settings";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Checks the connection and whether the page being viewed is already saved. */
export async function GET(req: Request) {
  const token = requireToken(req);
  if (token instanceof Response) return token;
  const url = new URL(req.url).searchParams.get("url");
  let existing = null;
  if (url && url.length < 4000) {
    const job = findByUrl(canonicalJobUrl(url));
    if (job) existing = { id: job.id, title: job.title, company: job.company, status: job.applicationStatus ? (APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus] ?? job.applicationStatus) : job.triage === "saved" ? "Saved" : null, path: `/jobs/${job.id}` };
  }
  const rule = getConfig().autoApply;
  const autoApply = token.autofill && rule.browserId === token.id ? rule.mode : "off";
  // Saving from a second browser can make a vacancy eligible on the selected one.
  const autoApplyOnSave = rule.mode === "send" && !!niJobsListing(url);
  return json(req, { ok: true, app: "jobs", connection: token.name, autofill: token.autofill, autoApply, autoApplyOnSave, aiExtraction: aiAvailable("job_extract"), existing });
}
