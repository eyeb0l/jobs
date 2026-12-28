"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { aiAvailable } from "@/lib/ai/client";
import { addNote, getApplication, setStatus, updateApplicationDetails } from "@/lib/applications";
import { requireAuth } from "@/lib/auth";
import { saveImportedJob } from "@/lib/capture";
import { tailorCv, writeCoverLetter } from "@/lib/cv/generate";
import { changeCopies, copyRequest } from "@/lib/duplicate-review";
import { extractJobFromText, importFromUrl } from "@/lib/import";
import { jobBackLink, jobHref, withJobList } from "@/lib/job-search";
import { advertInput, DESCRIPTION_LIMIT, changeTriage, deleteJob, findByUrl, getJob, parseTriageChange, setTriage, unscoredCandidates, updateJobDetails } from "@/lib/jobs";
import { assessJob, assessMany } from "@/lib/matching/assess";
import { prepareConversation } from "@/lib/preparation";
import { getConfig } from "@/lib/settings";
import { fetchRunning, runFetch, SOURCE_LABELS } from "@/lib/sources";
import { inferRemote } from "@/lib/sources/http";
import { advertWords, dateInput, validDateInput } from "@/lib/text";
import { APPLICATION_STATUSES, type ApplicationStatus, type NormalisedJob, type RemoteType, type Triage } from "@/lib/types";
import { fastChoice } from "@/components/fast-mode";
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

export type TriageResult = { message: string; undo?: string; error?: boolean } | null;

export async function changeTriageAction(_: TriageResult, fd: FormData): Promise<TriageResult> {
  await requireAuth();
  const change = parseTriageChange(String(fd.get("change") ?? fd.get("undo") ?? ""));
  if (!change) return { message: "Invalid job change.", error: true };
  const { id, from, to, updatedAt } = change;
  const changed = changeTriage(id, from, to, updatedAt);
  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/");
  if (!changed) return { message: "This job changed elsewhere. Check its latest status.", error: true };
  if (fd.has("undo")) return { message: "Change undone." };
  const verb = to === "saved" ? "Saved" : to === "dismissed" ? "Dismissed" : from === "dismissed" ? "Restored" : "Unsaved";
  return { message: `${verb} “${changed.title}”`, undo: [id, to, from, changed.updated_at].join("|") };
}

/** Dismisses one copy, or every extra copy of the job named first. Undo restores them together. */
export async function dismissCopiesAction(_: TriageResult, fd: FormData): Promise<TriageResult> {
  await requireAuth();
  const request = copyRequest(fd);
  if (!request) return { message: "Invalid job change.", error: true };
  const { changes, keep, undoing } = request;
  const result = changeCopies(changes, keep);
  revalidatePath("/", "layout");
  if (!result) return { message: "These jobs changed elsewhere. Nothing was dismissed or restored. Check their latest status.", error: true };
  if (undoing) return { message: changes.length === 1 ? "Copy restored." : `${changes.length} copies restored.` };
  return {
    message: changes.length === 1 ? `Dismissed “${result.title}”` : `Dismissed ${changes.length} copies of “${result.title}”`,
    undo: result.undo.map(c => [c.id, c.from, c.to, c.updatedAt].join("|")).join(","),
  };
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
  if (!ids.length) return r(true, "There are no jobs ready for bulk assessment.");
  const res = await assessMany(ids);
  revalidatePath("/", "layout");
  return r(res.failed === 0, `${res.scored} assessed${res.failed ? `, ${res.failed} failed (${res.errors[0]})` : ""}.`);
}

function advertUrl(url: string) {
  return URL.canParse(url) && ["http:", "https:"].includes(new URL(url).protocol);
}

async function afterCreate({ id, duplicate }: ReturnType<typeof saveImportedJob>, fd: FormData): Promise<never> {
  const from = String(fd.get("from") ?? "");
  if (duplicate) redirect(withJobList(`/jobs/${id}?existing=1`, from));
  revalidatePath("/", "layout");
  if (aiAvailable("job_match")) await assessJob(id);
  redirect(withJobList(`/jobs/${id}?added=1`, from));
}

export async function importUrlAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const url = String(fd.get("url") ?? "").trim();
  if (!advertUrl(url)) return r(false, "Enter a full link starting with http:// or https://");
  const existing = findByUrl(url);
  if (existing) return afterCreate({ id: existing.id, duplicate: true }, fd);
  let result: ReturnType<typeof saveImportedJob>;
  try {
    result = saveImportedJob(await importFromUrl(url));
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Import failed.");
  }
  return afterCreate(result, fd);
}

export async function importTextAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const text = advertInput(String(fd.get("text") ?? ""));
  const url = String(fd.get("url") ?? "").trim() || null;
  if (text.trim().length < 80) return r(false, "Paste the full advert text.");
  if (url && !advertUrl(url)) return r(false, "Enter a full link starting with http:// or https://");
  const existing = url && findByUrl(url);
  if (existing) return afterCreate({ id: existing.id, duplicate: true }, fd);
  let result: ReturnType<typeof saveImportedJob>;
  try {
    result = saveImportedJob(await extractJobFromText(text, url, text));
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Couldn't read that advert.");
  }
  return afterCreate(result, fd);
}

function jobFromForm(fd: FormData): Partial<NormalisedJob> | null {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const remote = s("remote") as RemoteType;
  const closing = s("closingDate");
  if (closing && !validDateInput(closing)) return null;
  return {
    title: s("title"),
    company: s("company") || null,
    location: s("location") || null,
    remote: ["remote", "hybrid", "onsite"].includes(remote) ? remote : "unknown",
    url: s("url") || null,
    salaryText: s("salaryText") || null,
    contractType: s("contractType") || null,
    description: advertInput(String(fd.get("description") ?? "")),
    closingDate: closing ? new Date(closing).toISOString() : null,
  };
}

export async function addManualAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const f = jobFromForm(fd);
  if (!f) return r(false, "Enter a valid closing date.");
  if (!f.title) return r(false, "A job title is required.");
  if (f.url && !advertUrl(f.url)) return r(false, "Enter a full link starting with http:// or https://");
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
  return afterCreate(saveImportedJob(j), fd);
}

export async function updateJobAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const f = jobFromForm(fd);
  if (!f) return r(false, "Enter a valid closing date.");
  if (!f.title) return r(false, "A job title is required.");
  if (f.url && !advertUrl(f.url)) return r(false, "Enter a full link starting with http:// or https://");
  const job = getJob(id);
  if (!job) return r(false, "This job has been deleted.");
  // Older copies may share an advert. Their other details must stay editable.
  const other = f.url && f.url !== job.url && findByUrl(f.url);
  if (other && other.id !== id) return r(false, "Another job already uses that advert link.");
  if (dateInput(f.closingDate) === dateInput(job.closingDate)) delete f.closingDate;
  if (job.descriptionTruncated && fd.has("completeAdvert")) {
    if (!f.description?.trim() || f.description.length >= DESCRIPTION_LIMIT || advertWords(f.description) === advertWords(job.description)) {
      return r(false, "Replace the incomplete text with the full advert under 60,000 characters before marking it complete.");
    }
    f.descriptionTruncated = false;
  }
  updateJobDetails(id, f);
  revalidatePath("/", "layout");
  return r(true, "Job details saved. Re-run the assessment if the description changed.");
}

export async function deleteJobAction(fd: FormData) {
  await requireAuth();
  deleteJob(String(fd.get("id")));
  revalidatePath("/", "layout");
  redirect(jobBackLink(String(fd.get("from") ?? "")).href);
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

export async function quickStatusAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const status = String(fd.get("status")) as ApplicationStatus;
  if (!Object.hasOwn(APPLICATION_STATUSES, status)) return r(false, "Unknown status.");
  try {
    setStatus(id, status);
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Could not save the application.");
  }
  await prepareConversation(id);
  revalidatePath("/", "layout");
  return r(true, `Marked as ${APPLICATION_STATUSES[status].toLowerCase()}.`);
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
  const nextActionAt = s("nextActionAt");
  if ((applied && !validDateInput(applied)) || (nextActionAt && !validDateInput(nextActionAt))) {
    return r(false, "Check the application and follow-up dates.");
  }
  const id = String(fd.get("id"));
  const app = getApplication(id);
  if (!app) return r(false, "This application no longer exists.");
  updateApplicationDetails(id, {
    nextAction: s("nextAction"),
    nextActionAt,
    appliedAt: applied === dateInput(app.appliedAt) ? app.appliedAt : applied ? new Date(applied).toISOString() : null,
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
    docId = kind === "cover_letter"
      ? await writeCoverLetter(id, { fast: fastChoice(fd, "cover_letter") })
      : await tailorCv(id, { fast: fastChoice(fd, "cv") });
  } catch (err) {
    return r(false, err instanceof Error ? err.message : "Generation failed.");
  }
  revalidatePath(`/jobs/${id}`);
  redirect(withJobList(`/documents/${docId}`, String(fd.get("from") ?? "")));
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
  const { id } = saveImportedJob({ source: "recruiter", externalId: null, url: null, title, company: agency,
    location: null, remote: "unknown", description: "" });
  setStatus(id, "screening", { conversation: "agency", note: String(fd.get("note") ?? "").trim().slice(0, 5000) });
  await prepareConversation(id);
  revalidatePath("/", "layout");
  redirect(`${jobHref(id, String(fd.get("from") ?? ""))}#preparation`);
}
