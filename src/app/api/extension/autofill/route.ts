import { aiAvailable } from "@/lib/ai/client";
import { AutofillRequestSchema, answerForm, jobSummary } from "@/lib/autofill";
import { json, preflight, requireAutofillToken } from "@/lib/extension-api";
import { findForApplicationPage, getJob, recentSavedJobs } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { cvIsEmpty } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_BYTES = 512 * 1024;

export const OPTIONS = preflight;

/** Which saved job this application page is probably for, and the saved jobs to choose from. */
export async function GET(req: Request) {
  const token = requireAutofillToken(req);
  if (token instanceof Response) return token;
  const url = new URL(req.url).searchParams.get("url");
  const match = url && url.length < 4000 ? findForApplicationPage(url) : null;
  const jobs = recentSavedJobs(25).map(jobSummary);
  if (match && !jobs.some((j) => j.id === match.id)) jobs.unshift(jobSummary(match));
  return json(req, {
    ok: true,
    job: match ? jobSummary(match) : null,
    jobs,
    profileReady: !!getProfile().fullName.trim(),
    cvReady: !cvIsEmpty(getCv().cv),
    ai: aiAvailable("form_answer"),
  });
}

/**
 * Prepares values for the form fields the extension found: profile fields by code, open questions
 * answered from your CV facts. Returns them for you to review in the extension; nothing is stored.
 */
export async function POST(req: Request) {
  const token = requireAutofillToken(req);
  if (token instanceof Response) return token;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return json(req, { ok: false, error: "That form is too large to send." }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return json(req, { ok: false, error: "That form is too large to send." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(req, { ok: false, error: "Invalid request." }, 400);
  }
  const parsed = AutofillRequestSchema.safeParse(body);
  if (!parsed.success) return json(req, { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
  const job = parsed.data.jobId ? getJob(parsed.data.jobId) : null;
  if (parsed.data.jobId && !job) return json(req, { ok: false, error: "That job is no longer in Jobs. Pick another." }, 404);
  const result = await answerForm(parsed.data, job);
  return json(req, { ok: true, job: job ? jobSummary(job) : null, ...result });
}
