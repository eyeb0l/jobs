"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import type { DocContent } from "@/lib/cv/doc-types";
import { headerFrom } from "@/lib/cv/generate";
import { deleteDocument, getDocument, updateDocument } from "@/lib/documents";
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

const DocSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("cv"),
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
    verification,
  }),
]);

export async function saveDocumentAction(id: string, json: string, status?: "draft" | "final"): Promise<{ ok: boolean; message: string }> {
  await requireAuth();
  const existing = getDocument(id);
  if (!existing) return { ok: false, message: "Document not found." };
  const parsed = DocSchema.safeParse(JSON.parse(json));
  if (!parsed.success || parsed.data.kind !== existing.kind) return { ok: false, message: "Couldn't save — the document looks malformed." };
  updateDocument(id, parsed.data as DocContent, status);
  revalidatePath(`/documents/${id}`);
  revalidatePath(`/jobs/${existing.jobId}`);
  return { ok: true, message: status === "final" ? "Marked as final." : "Saved." };
}

export async function refreshHeaderAction(fd: FormData) {
  await requireAuth();
  const id = String(fd.get("id"));
  const doc = getDocument(id);
  if (!doc) return;
  updateDocument(id, { ...doc.content, header: headerFrom(getProfile()) });
  revalidatePath(`/documents/${id}`);
}

export async function deleteDocumentAction(fd: FormData) {
  await requireAuth();
  const id = String(fd.get("id"));
  const doc = getDocument(id);
  if (!doc) redirect("/jobs");
  deleteDocument(id);
  revalidatePath(`/jobs/${doc.jobId}`);
  redirect(`/jobs/${doc.jobId}`);
}
