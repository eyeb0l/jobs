import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { aiAvailable } from "@/lib/ai/client";
import { CaptureSchema, jobFromCapture, saveImportedJob } from "@/lib/capture";
import { json, preflight, requireToken } from "@/lib/extension-api";
import { getJob } from "@/lib/jobs";
import { assessJob } from "@/lib/matching/assess";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2 * 1024 * 1024;

export const OPTIONS = preflight;

/** Saves the job advert captured from the page you're viewing. */
export async function POST(req: Request) {
  const token = requireToken(req);
  if (token instanceof Response) return token;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return json(req, { ok: false, error: "That page is too large to send." }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return json(req, { ok: false, error: "That page is too large to send." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(req, { ok: false, error: "Invalid request." }, 400);
  }
  const parsed = CaptureSchema.safeParse(body);
  if (!parsed.success) return json(req, { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);

  let saved: { id: string; duplicate: boolean };
  try {
    saved = saveImportedJob(await jobFromCapture(parsed.data));
  } catch (err) {
    return json(req, { ok: false, error: err instanceof Error ? err.message : "Couldn't read that advert." }, 422);
  }
  const job = getJob(saved.id)!;
  revalidatePath("/", "layout");
  // The fit assessment can take a while with a real model, so it runs after the response.
  if (!saved.duplicate && aiAvailable("job_match") && job.matchScore === null) {
    after(async () => {
      await assessJob(saved.id);
      revalidatePath("/", "layout");
    });
  }
  return json(req, {
    ok: true,
    duplicate: saved.duplicate,
    id: job.id,
    path: `/jobs/${job.id}`,
    title: job.title,
    company: job.company,
    location: job.location,
  });
}
