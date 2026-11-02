import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteDocumentAction, refreshHeaderAction } from "@/app/actions/documents";
import { DocumentEditor } from "@/components/document-editor";
import { Button, PageHeader } from "@/components/ui";
import { getDocument } from "@/lib/documents";
import { getJob } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { formatDate } from "@/lib/text";

export const metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = getDocument(id);
  if (!doc) notFound();
  const job = getJob(doc.jobId);
  const { cv } = getCv();
  const profile = getProfile();

  // Plain fact text for the "based on" panels.
  const sources: Record<string, string> = {};
  if (cv.headline) sources.headline = cv.headline;
  if (cv.summary) sources.summary = cv.summary;
  for (const e of cv.experience) {
    sources[e.id] = `${e.title}, ${e.employer} (${[e.start, e.end].filter(Boolean).join(" – ")})`;
    for (const b of e.bullets) sources[b.id] = b.text;
  }
  for (const p of cv.projects) {
    sources[p.id] = p.name;
    for (const b of p.bullets) sources[b.id] = b.text;
  }
  for (const e of cv.education) sources[e.id] = [e.qualification, e.institution, e.grade].filter(Boolean).join(", ");
  for (const c of cv.certifications) sources[c.id] = [c.name, c.issuer].filter(Boolean).join(", ");
  for (const s of cv.skills) sources[s.id] = s.name;
  for (const f of cv.facts) sources[f.id] = f.text;
  for (const l of cv.languages) sources[l.id] = `${l.name} ${l.level}`.trim();
  if (cv.interests) sources.interests = cv.interests;
  if (profile.goals) sources.goals = profile.goals;
  if (doc.content.kind === "cv")
    for (const c of doc.content.clarifications ?? []) sources[c.id] = `You told the writer${c.about ? ` (about “${c.about}”)` : ""}: ${c.text}`;
  const draft = doc.content.kind === "cv" ? (doc.content.draft ?? 1) : 1;

  const quotable = [
    ...(cv.summary ? ["summary"] : []),
    ...(cv.headline ? ["headline"] : []),
    ...cv.experience.flatMap((e) => e.bullets.map((b) => b.id)),
    ...cv.projects.flatMap((p) => p.bullets.map((b) => b.id)),
    ...cv.facts.map((f) => f.id),
  ];

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow={
          job ? (
            <Link href={`/jobs/${job.id}`} className="hover:text-ink">
              ← {job.title}
              {job.company ? ` · ${job.company}` : ""}
            </Link>
          ) : (
            "Document"
          )
        }
        title={doc.kind === "cv" ? `Tailored CV${draft > 1 ? ` · draft ${draft}` : ""}` : "Cover letter"}
        description={`Written by ${doc.model ?? "AI"} on ${formatDate(doc.createdAt)}${doc.content.verification.aiModel ? `, fact-checked by ${doc.content.verification.aiModel}` : ""}. Click any text to edit it.`}
        actions={
          <>
            <form action={refreshHeaderAction}>
              <input type="hidden" name="id" value={doc.id} />
              <Button size="sm" variant="ghost" title="Use the latest name and contact details from your profile">
                Refresh contact details
              </Button>
            </form>
            <form action={deleteDocumentAction}>
              <input type="hidden" name="id" value={doc.id} />
              <Button size="sm" variant="danger">
                Delete
              </Button>
            </form>
          </>
        }
      />
      <div className="mt-2">
        {/* Remount only when the server changed something the editor doesn't track (refreshed contact details).
            Keying on updatedAt would also remount after the editor's own saves, wiping half-typed answers. */}
        <DocumentEditor key={`${doc.id}:${JSON.stringify(doc.content.header)}`} id={doc.id} initial={doc.content} status={doc.status} sources={sources} quotable={quotable} />
      </div>
    </div>
  );
}
