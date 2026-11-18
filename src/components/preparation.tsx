import Link from "next/link";
import { refreshPreparationAction } from "@/app/actions/jobs";
import type { getApplication } from "@/lib/applications";
import { renderHtml } from "@/lib/cv/render";
import type { Job } from "@/lib/jobs";
import { getPreparation, isPreparationStage, preparationSources } from "@/lib/preparation";
import type { SubmittedDocument } from "@/lib/submissions";
import { formatDate, formatGBP } from "@/lib/text";
import { ActionForm, SubmitButton } from "./forms";
import { salaryLabel } from "./job-bits";
import { Notice } from "./ui";

function Points({ title, items }: { title: string; items: string[] }) {
  return <div>
    <h3 className="font-semibold">{title}</h3>
    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[0.92rem] text-ink-2 marker:text-faint">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  </div>;
}

export function Preparation({ job, app, documents }: {
  job: Job; app: NonNullable<ReturnType<typeof getApplication>>; documents: SubmittedDocument[];
}) {
  if (!isPreparationStage(app.status)) return null;
  const agency = app.conversation === "agency";
  const sources = preparationSources(job, app, documents);
  const saved = getPreparation(job.id, app.status, app.conversation);
  const brief = saved?.result && "brief" in saved.result ? saved.result.brief : null;
  const error = saved?.result && "error" in saved.result ? saved.result.error : null;
  const stale = saved && sources.fingerprint !== saved.fingerprint;
  const { profile } = sources;
  const salary = salaryLabel(job);
  const heading = app.status === "interviewing" ? "Interview preparation" : agency ? "Recruiter call preparation" : "Screening call preparation";
  return (
    <section id="preparation" aria-labelledby="preparation-heading" className="mb-9 scroll-mt-20 break-words rounded-[8px] border border-line bg-surface">
      <header className="border-b border-line p-5 sm:p-6">
        <div className="eyebrow mb-2">{agency ? "Recruitment agency" : "Employer conversation"}</div>
        <h2 id="preparation-heading" className="text-[1.4rem] font-semibold tracking-tight">{heading}</h2>
        {brief && <p className="mt-2 text-ink-2">{brief.focus}</p>}
      </header>
      <div className="space-y-5 p-5 sm:p-6">
        {stale && <Notice tone="warn">Your briefing sources have changed. Refresh to use the latest details.</Notice>}
        {error && <Notice tone="warn">{error} <Link href="/settings" className="underline">Settings</Link></Notice>}
        {!saved && <p className="text-sm text-muted">Prepare a briefing from the records below.</p>}
        {saved && !saved.result && <p role="status" className="text-sm text-muted">Preparation is pending. Refresh to retrieve or retry the briefing.</p>}
        {brief && <div className="grid gap-5 sm:grid-cols-2">
          <Points title="Likely questions" items={brief.likelyQuestions} />
          <Points title="Questions to ask" items={brief.questionsToAsk} />
          <div className="sm:col-span-2">
            <Points title={agency ? "Transferable skills and experience" : "Examples from your CV"} items={brief.examples.length ? brief.examples.map(e => e.sourceId.startsWith("submitted-cv:") ? `${e.text} (submitted CV)` : e.text) : ["Choose a relevant example from your own experience before the conversation."]} />
          </div>
        </div>}
        <dl className="grid gap-x-5 gap-y-3 border-y border-line py-4 text-[0.9rem] sm:grid-cols-2">
          <div><dt className="font-medium">Salary expectations</dt><dd className="mt-1 text-muted">{profile.salaryMin === null ? "Decide your target before the call." : `Your minimum is ${formatGBP(profile.salaryMin)} per annum.`}</dd></div>
          <div><dt className="font-medium">Advertised pay</dt><dd className="mt-1 text-muted">{salary ?? "Ask what range is budgeted."}</dd></div>
          {agency && <>
            <div><dt className="font-medium">Availability</dt><dd className="mt-1 text-muted">{profile.noticePeriod ? `Notice period: ${profile.noticePeriod}` : "Confirm your earliest start date."}</dd></div>
            <div><dt className="font-medium">Preferred roles</dt><dd className="mt-1 text-muted">{profile.targetTitles.join(", ") || "Agree which job titles to search for."}</dd></div>
            <div className="sm:col-span-2"><dt className="font-medium">What to look for</dt>
              <dd className="mt-1 text-muted">{[profile.goals, profile.locations.join(", "), profile.workModes.join(" / "), profile.contractTypes.map(c => c.replace("_", "-")).join(" / ")].filter(Boolean).join(" · ") || "Discuss your priorities for the search."}</dd></div>
          </>}
        </dl>
        <details className="text-[0.88rem]">
          <summary className="cursor-pointer font-medium">Briefing sources</summary>
          <div className="mt-3 space-y-3 text-ink-2">
            <p>{job.company || "Organisation unspecified"} · {job.description ? <a href="#advert-h" className="underline">Saved vacancy</a> : "No vacancy text recorded"}</p>
            <p><Link className="underline" href="/profile">Your profile and CV facts</Link></p>
            {(["cv", "cover_letter"] as const).map(kind => {
              const doc = documents.find(d => d.kind === kind);
              const label = kind === "cv" ? "Submitted CV" : "Submitted cover letter";
              return doc ? <details key={kind}><summary className="cursor-pointer">{label} · view saved copy</summary>
                {doc.source === "pasted" ? <p className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap">{doc.text}</p> :
                <iframe loading="lazy" sandbox="" title={label} srcDoc={renderHtml(doc.content, { screen: true })} className="mt-2 h-80 w-full rounded border border-line" />}
              </details> : <p key={kind}>{label} · no copy recorded</p>;
            })}
            {sources.notes.length ? <details><summary className="cursor-pointer">Correspondence and notes ({sources.notes.length})</summary>
              <ul className="mt-2 space-y-2">{sources.notes.map((note, i) => <li key={i} className="whitespace-pre-wrap">{note}</li>)}</ul>
            </details> : <p>No correspondence recorded. Add a message under <a href="#application-notes" className="underline">Notes</a>.</p>}
            <a className="underline" href="#application-settings">Choose conversation type and submitted copies</a>
          </div>
        </details>
        <ActionForm action={refreshPreparationAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={job.id} />
          <SubmitButton variant="secondary" size="sm" pendingText="Preparing…">{brief ? "Refresh briefing" : error ? "Retry briefing" : "Prepare briefing"}</SubmitButton>
          {brief && <span className="text-xs text-faint">Prepared {formatDate(brief.generatedAt)}</span>}
        </ActionForm>
      </div>
    </section>
  );
}
