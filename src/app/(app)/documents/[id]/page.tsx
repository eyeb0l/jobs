import { requireAuth } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentEditor } from "@/components/document-editor";
import { getDocument } from "@/lib/documents";
import { jobBackLink, jobHref } from "@/lib/job-search";
import { getJob } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { getConfig } from "@/lib/settings";
import { formatDate } from "@/lib/text";

export const metadata = { title: "Document" };

export default async function DocumentPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  await requireAuth();
  const { id } = await params;
  const back = jobBackLink((await searchParams).from);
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
  // As they were when the letter was written, even if the profile has changed since.
  if (doc.content.kind === "cover_letter" && doc.content.relocationEvidence) sources.preferences = doc.content.relocationEvidence.replaceAll("\n", " · ");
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
    <DocumentEditor
      key={doc.id}
      id={doc.id}
      from={back.href}
      initial={doc.content}
      initialRevision={doc.updatedAt}
      status={doc.status}
      sources={sources}
      quotable={quotable}
      cvRoute={getConfig().ai.routes.cv_tailor}
      heading={{
        eyebrow: (
          <div className="flex flex-wrap gap-x-5">
            {back.href.startsWith("/jobs/bulk") && (
              <Link href={back.href} className="inline-flex min-h-9 items-center text-accent hover:underline">← {back.label}</Link>
            )}
            {job ? (
              <Link href={jobHref(job.id, back.href)} className="inline-flex min-h-9 items-center text-accent hover:underline">
                ← {job.title}{job.company ? ` · ${job.company}` : ""}
              </Link>
            ) : "Document"}
          </div>
        ),
        title: doc.kind === "cv" ? `Tailored CV${draft > 1 ? ` · draft ${draft}` : ""}` : "Cover letter",
        description: `Written by ${doc.model ?? "AI"}${doc.content.fastMode ? " (fast mode)" : ""} on ${formatDate(doc.createdAt)}${doc.content.verification.aiModel ? `, fact-checked by ${doc.content.verification.aiModel}` : ""}.`,
      }}
      deleteDescription={`This permanently removes ${doc.kind === "cv" ? `CV draft ${draft}` : "this cover letter"}${job ? ` for ${job.title}` : ""}. You can’t undo this.`}
    />
  );
}
