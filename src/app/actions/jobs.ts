"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { aiAvailable } from "@/lib/ai/client";
import { addNote, setStatus, updateApplicationDetails } from "@/lib/applications";
import { requireAuth } from "@/lib/auth";
import { saveImportedJob } from "@/lib/capture";
import { tailorCv, writeCoverLetter } from "@/lib/cv/generate";
import { extractJobFromText, importFromUrl } from "@/lib/import";
import { deleteJob, getJob, setTriage, unscoredCandidates, updateJobDetails } from "@/lib/jobs";
import { assessJob, assessMany } from "@/lib/matching/assess";
import { prepareConversation } from "@/lib/preparation";
import { getConfig } from "@/lib/settings";
import { fetchRunning, runFetch, SOURCE_LABELS } from "@/lib/sources";
import { inferRemote } from "@/lib/sources/http";
import { APPLICATION_STATUSES, type ApplicationStatus, type NormalisedJob, type RemoteType, type Triage } from "@/lib/types";
import type { ActionResult } from "@/components/forms";

const r = (ok: boolean, message: string): ActionResult => ({ ok, message, at: Date.now() });

export async function fetchNowAction(_: ActionResult): Promise<ActionResult> {
  await requireAuth();
  if (fetchRunning()) return r(false, "A fetch is already running.");
  try {
    const s = await runFetch("manual");
    revalidatePath("/", "layout");
    const errors = s.sources.filter((x) => x.error).map((x) => `${SOURCE_LABELS[x.source] ?? x.source}: ${x.error}`);
    if (!s.sources.length) return r(false, "No sources are enabled. Turn some on in Settings → Job sources.");
    const parts = [`${s.added} new job${s.added === 1 ? "" : "s"} added`];
    if (s.screened) parts.push(`${s.screened} screened`);
    if (s.screenErrors?.length) parts.push(`screening problem: ${s.screenErrors[0]}`);
    if (s.scored) parts.push(`${s.scored} assessed`);
    if (s.scoreErrors.length) parts.push(`assessment problem: ${s.scoreErrors[0]}`);
    if (errors.length) parts.push(`errors — ${errors.join("; ")}`);
    return r(errors.length === 0 || s.added > 0, parts.join(" · ") + ".");
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Fetch failed.");
  }
}

export async function triageAction(fd: FormData) {
  await requireAuth();
  const id = String(fd.get("id"));
  const triage = String(fd.get("triage")) as Triage;
  if (!["new", "saved", "dismissed"].includes(triage)) return;
  setTriage(id, triage);
  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/");
}

export async function assessAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const res = await assessJob(id);
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/jobs");
  return res.ok ? r(true, "Assessment updated.") : r(false, res.error);
}

export async function assessBatchAction(_: ActionResult): Promise<ActionResult> {
  await requireAuth();
  if (!aiAvailable("job_match")) return r(false, "Add an API key for the matching model in Settings first.");
  const cfg = getConfig();
  const ids = unscoredCandidates(0, Math.max(5, cfg.ai.maxAutoScorePerRun)).map((j) => j.id);
  if (!ids.length) return r(true, "Everything is already assessed.");
  const res = await assessMany(ids);
  revalidatePath("/", "layout");
  return r(res.failed === 0, `${res.scored} assessed${res.failed ? `, ${res.failed} failed (${res.errors[0]})` : ""}.`);
}

const createJob = (j: NormalisedJob) => saveImportedJob(j).id;

async function afterCreate(id: string): Promise<never> {
  revalidatePath("/", "layout");
  if (aiAvailable("job_match") && !getJob(id)?.matchScore) await assessJob(id);
  redirect(`/jobs/${id}?added=1`);
}

export async function importUrlAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const url = String(fd.get("url") ?? "").trim();
  try {
    new URL(url);
  } catch {
    return r(false, "Enter a full link, starting with https://");
  }
  let id: string;
  try {
    id = createJob(await importFromUrl(url));
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Import failed.");
  }
  return afterCreate(id);
}

export async function importTextAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const text = String(fd.get("text") ?? "").trim();
  const url = String(fd.get("url") ?? "").trim() || null;
  if (text.length < 80) return r(false, "Paste the full advert text.");
  let id: string;
  try {
    id = createJob(await extractJobFromText(text.slice(0, 60_000), url));
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Couldn't read that advert.");
  }
  return afterCreate(id);
}

function jobFromForm(fd: FormData): Partial<NormalisedJob> {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const remote = s("remote") as RemoteType;
  const closing = s("closingDate");
  return {
    title: s("title"),
    company: s("company") || null,
    location: s("location") || null,
    remote: ["remote", "hybrid", "onsite"].includes(remote) ? remote : "unknown",
    url: s("url") || null,
    applyUrl: s("url") || null,
    salaryText: s("salaryText") || null,
    contractType: s("contractType") || null,
    description: s("description"),
    closingDate: closing ? new Date(closing).toISOString() : null,
  };
}

export async function addManualAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const f = jobFromForm(fd);
  if (!f.title) return r(false, "A job title is required.");
  const j: NormalisedJob = {
    source: "manual",
    externalId: null,
    url: f.url ?? null,
    applyUrl: f.url ?? null,
    title: f.title,
    company: f.company ?? null,
    location: f.location ?? null,
    remote: f.remote === "unknown" ? inferRemote(f.description) : (f.remote ?? "unknown"),
    salaryText: f.salaryText,
    contractType: f.contractType,
    description: f.description ?? "",
    closingDate: f.closingDate,
  };
  return afterCreate(createJob(j));
}

export async function updateJobAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const f = jobFromForm(fd);
  if (!f.title) return r(false, "A job title is required.");
  updateJobDetails(id, f);
  revalidatePath(`/jobs/${id}`);
  return r(true, "Job details saved. Re-run the assessment if the description changed.");
}

export async function deleteJobAction(fd: FormData) {
  await requireAuth();
  deleteJob(String(fd.get("id")));
  revalidatePath("/", "layout");
  redirect("/jobs");
}

export async function setStatusAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const status = String(fd.get("status")) as ApplicationStatus;
  if (!Object.hasOwn(APPLICATION_STATUSES, status)) return r(false, "Unknown status.");
  const conversation = fd.get("conversation");
  if (conversation && conversation !== "agency" && conversation !== "employer") return r(false, "Unknown conversation type.");
  try {
    setStatus(id, status, { note: String(fd.get("note") ?? "") || undefined,
      conversation: conversation === "agency" || conversation === "employer" ? conversation : undefined,
      submissions: {
        cv: { choice: String(fd.get("submitted_cv") ?? ""), text: String(fd.get("submitted_cv_text") ?? "") },
        cover_letter: { choice: String(fd.get("submitted_cover_letter") ?? ""), text: String(fd.get("submitted_cover_letter_text") ?? "") },
      },
    });
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Could not save the application.");
  }
  await prepareConversation(id);
  revalidatePath("/", "layout");
  return r(true, `Marked as ${APPLICATION_STATUSES[status].toLowerCase()}.`);
}

export async function quickStatusAction(fd: FormData) {
  await requireAuth();
  const id = String(fd.get("id"));
  const status = String(fd.get("status")) as ApplicationStatus;
  if (Object.hasOwn(APPLICATION_STATUSES, status)) {
    setStatus(id, status);
    await prepareConversation(id);
  }
  revalidatePath("/", "layout");
}

export async function addNoteAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const note = String(fd.get("note") ?? "").trim();
  if (!note) return r(false, "Write a note first.");
  addNote(String(fd.get("id")), note.slice(0, 5000));
  revalidatePath(`/jobs/${fd.get("id")}`);
  return r(true, "Note added.");
}

export async function updateAppDetailsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const s = (k: string) => String(fd.get(k) ?? "").trim() || null;
  const applied = s("appliedAt");
  updateApplicationDetails(String(fd.get("id")), {
    nextAction: s("nextAction"),
    nextActionAt: s("nextActionAt"),
    appliedAt: applied ? new Date(applied).toISOString() : null,
    method: s("method"),
  });
  revalidatePath("/", "layout");
  return r(true, "Saved.");
}

export async function generateAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const kind = String(fd.get("kind"));
  let docId: string;
  try {
    docId = kind === "cover_letter" ? await writeCoverLetter(id) : await tailorCv(id);
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Generation failed.");
  }
  revalidatePath(`/jobs/${id}`);
  redirect(`/documents/${docId}`);
}

export async function refreshPreparationAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  await prepareConversation(id, true);
  revalidatePath(`/jobs/${id}`);
  return null;
}

export async function startRecruiterCallAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const agency = String(fd.get("agency") ?? "").trim();
  if (!agency) return r(false, "Enter the agency name.");
  const title = String(fd.get("opportunity") ?? "").trim() || "Recruiter call";
  const id = createJob({ source: "recruiter", externalId: null, url: null, title, company: agency,
    location: null, remote: "unknown", description: "" });
  setStatus(id, "screening", { conversation: "agency", note: String(fd.get("note") ?? "").trim().slice(0, 5000) });
  await prepareConversation(id);
  revalidatePath("/", "layout");
  redirect(`/jobs/${id}#preparation`);
}
