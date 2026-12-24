"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { followRevision } from "@/lib/bulk-apply";
import { fastChoice } from "@/components/fast-mode";
import type { ActionResult } from "@/components/forms";
import { keepEvidence, unresolvedFlags, type DocContent } from "@/lib/cv/doc-types";
import { reviseCv } from "@/lib/cv/generate";
import { headerFrom } from "@/lib/cv/master";
import { deleteDocument, getDocument, updateDocument } from "@/lib/documents";
import { jobBackLink, jobHref, withJobList } from "@/lib/job-search";
import { getProfile } from "@/lib/profile";

const flag = z.object({ kind: z.string(), severity: z.enum(["error", "warning"]), message: z.string() });
const statement = z.object({
  id: z.string(),
  text: z.string().max(5000),
  sourceIds: z.array(z.string()),
  origin: z.enum(["ai", "user", "source"]),
  flags: z.array(flag),
  acknowledged: z.boolean().optional(),
});
const header = z.object({ name: z.string(), email: z.string(), phone: z.string(), location: z.string(), links: z.array(z.string()) });
const verification = z.object({ deterministic: z.boolean(), aiModel: z.string().nullable(), aiError: z.string().nullable(), checkedAt: z.string() });

const clarifications = z.array(z.object({ id: z.string(), about: z.string().nullable(), text: z.string(), savedToProfile: z.boolean().optional() })).optional();

const DocSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("cv"),
    draft: z.number().int().positive().optional(),
    gaps: z.array(z.string()).optional(),
    clarifications,
    header,
    headline: statement,
    summary: statement,
    experience: z.array(z.object({ experienceId: z.string(), employer: z.string(), title: z.string(), location: z.string(), start: z.string(), end: z.string(), bullets: z.array(statement) })),
    projects: z.array(z.object({ projectId: z.string(), name: z.string(), url: z.string(), bullets: z.array(statement) })),
    skills: z.array(z.string()),
    education: z.array(z.object({ qualification: z.string(), institution: z.string(), start: z.string(), end: z.string(), grade: z.string(), details: z.string() })),
    certifications: z.array(z.object({ name: z.string(), issuer: z.string(), date: z.string() })),
    languages: z.array(z.object({ name: z.string(), level: z.string() })),
    interests: z.string(),
    notes: z.array(z.string()),
    verification,
  }),
  z.object({
    kind: z.literal("cover_letter"),
    header,
    date: z.string(),
    recipient: z.string(),
    company: z.string(),
    salutation: z.string(),
    paragraphs: z.array(statement),
    signOff: z.string(),
    notes: z.array(z.string()),
    clarifications,
    relocationEvidence: z.string().optional(),
    verification,
  }),
]);

const conflict = { ok: false, message: "Document changed elsewhere. Copy your edits before reloading the latest version." } as const;

export async function saveDocumentAction(id: string, json: string, revision: string, status?: "draft" | "final") {
  await requireAuth();
  const existing = getDocument(id);
  if (!existing) return { ok: false as const, message: "Document not found." };
  let content: DocContent;
  try {
    content = DocSchema.parse(JSON.parse(json)) as DocContent;
  } catch {
    return { ok: false as const, message: "Check your edits. Each statement can have up to 5,000 characters." };
  }
  if (content.kind !== existing.kind || (status !== undefined && status !== "draft" && status !== "final")) {
    return { ok: false as const, message: "Invalid document or status." };
  }
  // How the document was written isn't the editor's to change, so ignore what it sent.
  content.fastMode = existing.content.fastMode;
  if (status === "final" && unresolvedFlags(content)) return { ok: false as const, message: "Resolve all errors before marking this document final." };
  const updated = updateDocument(id, keepEvidence(content, existing.content), status, revision);
  if (!updated) return conflict;
  revalidatePath(`/documents/${id}`);
  revalidatePath(`/jobs/${existing.jobId}`);
  return { ok: true as const, revision: updated, message: status === "final" ? "Marked as final." : "Saved." };
}

export async function refreshHeaderAction(id: string, revision: string) {
  await requireAuth();
  const doc = getDocument(id);
  if (!doc || doc.updatedAt !== revision) return conflict;
  const header = headerFrom(getProfile());
  const updated = updateDocument(id, { ...doc.content, header }, undefined, revision);
  if (!updated) return conflict;
  revalidatePath(`/documents/${id}`);
  return { ok: true as const, header, revision: updated, message: "Contact details refreshed." };
}

export async function deleteDocumentAction(fd: FormData) {
  await requireAuth();
  const id = String(fd.get("id"));
  const doc = getDocument(id);
  const from = jobBackLink(String(fd.get("from") ?? "")).href;
  if (!doc) redirect(from);
  deleteDocument(id);
  revalidatePath(`/jobs/${doc.jobId}`);
  redirect(jobHref(doc.jobId, from));
}

const MAX_ANSWER = 2000;

/** "You do meet this": collect the candidate's answers to the writer's gaps and write the next draft. */
export async function reviseCvAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const id = String(fd.get("id"));
  const doc = getDocument(id);
  if (!doc || doc.content.kind !== "cv") return { ok: false, message: "Document not found.", at: Date.now() };
  if (doc.updatedAt !== fd.get("revision")) return { ...conflict, at: Date.now() };
  const answer = (k: string) => String(fd.get(k) ?? "").trim().slice(0, MAX_ANSWER);
  const save = (k: string) => fd.get(k) === "on";
  const answers = [
    ...(doc.content.gaps ?? []).map((about, i) => ({ about, text: answer(`gap-${i}`), saveToProfile: save(`save-gap-${i}`) })),
    { about: null, text: answer("extra"), saveToProfile: save("save-extra") },
  ].filter((a) => a.text);
  if (!answers.length) return { ok: false, message: "Answer at least one gap, or add something under “Anything else”.", at: Date.now() };
  let next: string;
  try {
    next = await reviseCv(id, answers, { fast: fastChoice(fd, "cv") });
    followRevision(id, next);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Couldn't write the new draft.", at: Date.now() };
  }
  revalidatePath(`/jobs/${doc.jobId}`);
  if (answers.some((a) => a.saveToProfile)) revalidatePath("/profile");
  redirect(withJobList(`/documents/${next}`, String(fd.get("from") ?? "")));
}
