import Link from "next/link";
import { estimateBacklogAction, screenBacklogAction } from "@/app/actions/backlog";
import { triageAction } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/forms";
import { REMOTE_LABEL } from "@/components/job-bits";
import { Badge, Button, EmptyState, Field, Input, Notice, PageHeader, Section } from "@/components/ui";
import { decisionsAvailable, monthSpendUsd } from "@/lib/ai/client";
import { DECISIONS_MODEL } from "@/lib/ai/models";
import { requireAuth } from "@/lib/auth";
import { isMockAI } from "@/lib/env";
import { jobHref } from "@/lib/job-search";
import { SCREEN_BLOCKER_CUTOFF } from "@/lib/jobs";
import { MAX_BACKLOG_BATCH, backlogBatchJobs, getBacklogBatch, recentBacklogBatches, skippedJobs } from "@/lib/matching/backlog";
import { getConfig } from "@/lib/settings";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatDate } from "@/lib/text";

export const metadata = { title: "Review skipped vacancies" };

export default async function SkippedJobsPage({ searchParams }: { searchParams: Promise<{ batch?: string; results?: string }> }) {
  await requireAuth();
  const sp = await searchParams;
  const config = getConfig();
  const recent = recentBacklogBatches();
  const batch = typeof sp.batch === "string" && sp.batch ? getBacklogBatch(sp.batch) : recent[0] ?? null;
  const jobs = batch ? backlogBatchJobs(batch) : [];
  const quoted = batch?.status === "quoted";
  const allResults = sp.results === "all";
  const from = batch ? `/jobs/skipped?batch=${batch.id}${allResults ? "&results=all" : ""}` : "/jobs/skipped";
  const promising = jobs.filter((j) => j.screenScore !== null && j.screenScore >= config.ai.screen.minScore && (j.screenBlocker ?? 0) < SCREEN_BLOCKER_CUTOFF);
  const shown = quoted || allResults ? jobs : promising;
  const candidates = skippedJobs({ limit: MAX_BACKLOG_BATCH, q: "", includeClosed: false }).length;

  return (
    <div className="pb-16">
      <Link href="/jobs" className="mb-3 inline-flex min-h-9 items-center text-sm font-medium text-accent hover:underline">← Jobs</Link>
      <PageHeader title="Review skipped vacancies" description="Review jobs that fell below your keyword threshold. Choose a batch and see the estimated cost before you confirm." />
      <Notice className="mt-6">
        These are estimated suitability scores, not confirmed matches or verified qualifications. Vacancy availability has not been checked.
        Review the original advert and your documented eligibility before deciding to apply. Screening saves results here; full assessment is a separate manual action on each job.
      </Notice>

      <details open={!batch} className="panel my-6 px-5 py-4 [&_section]:pb-1">
        <summary className="cursor-pointer text-[1.15rem] font-semibold">{batch ? "Choose another batch" : "Choose a batch"}</summary>
        <Section>
          <p className="mb-4 text-[0.9rem] text-muted">{candidates}{candidates === MAX_BACKLOG_BATCH ? "+" : ""} unscreened {candidates === 1 ? "job" : "jobs"} without a past closing date {candidates === 1 ? "is" : "are"} ready to review.</p>
          <details className="mb-4 max-w-3xl text-[0.9rem] text-muted"><summary className="cursor-pointer">Which jobs are included?</summary><p className="mt-2">
            Uses stored keyword scores below today’s gate ({config.ai.minPrescoreForAI}). Historical gate settings were not recorded, so this identifies likely skips.
            Only fetched jobs still marked new, within the stored location filter, without an assessment or application are included.
            Failed screens can be retried with a new estimate. Listings discarded before being stored cannot be recovered here.
          </p></details>
          <ActionForm action={estimateBacklogAction} className="flex max-w-3xl flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <Field label="Batch size" htmlFor="limit" hint={`1–${MAX_BACKLOG_BATCH}, newest first`}>
                <Input id="limit" name="limit" type="number" min={1} max={MAX_BACKLOG_BATCH} defaultValue={10} required />
              </Field>
              <Field label="Title, employer or location" htmlFor="q" hint="Optional: narrow the batch before estimating.">
                <Input id="q" name="q" maxLength={200} placeholder="e.g. Bangor" />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-[0.9rem]"><input type="checkbox" name="includeClosed" /> Include adverts with past closing dates</label>
            <div><SubmitButton variant="secondary" pendingText="Estimating…">Estimate batch cost</SubmitButton></div>
          </ActionForm>
        </Section>
      </details>

      {sp.batch && !batch && <Notice tone="bad">That batch no longer exists. Request a new estimate.</Notice>}
      {batch && (
        <Section title={quoted ? "Review before screening" : "Batch results"} description={`${formatDate(batch.created_at)} · ${jobs.length} stored vacancies · keyword gate ${batch.keyword_threshold}`} className="border-t border-line">
          {quoted ? (
            <div className="mb-6 space-y-4">
              <Notice tone="accent">
                Estimated screening cost: <strong>US ${batch.estimated_usd.toFixed(4)}</strong> for {jobs.length} jobs
                {isMockAI() ? " (mock AI; no charge)." : ` with ${DECISIONS_MODEL.label}.`}
                {" "}About {batch.estimated_tokens.toLocaleString("en-GB")} input tokens, including questions and a safety margin,
                at US ${DECISIONS_MODEL.inputPerM.toFixed(2)} per million input tokens, without cache discounts.
                This is an estimate, not a price cap. Actual usage is recorded against your monthly AI budget.
                {" "}Spent this month: US ${monthSpendUsd().toFixed(4)}; {config.ai.monthlyBudgetUsd > 0 ? `budget US $${config.ai.monthlyBudgetUsd.toFixed(2)}.` : "no monthly budget set."}
              </Notice>
              <p className="text-[0.88rem] text-muted">The jobs listed below are the exact batch. The estimate expires after 15 minutes. Your CV facts, preferences and these adverts will be sent to OpenAI when you confirm.</p>
              <ActionForm action={screenBacklogAction} className="flex flex-col items-start gap-3">
                <input type="hidden" name="batch" value={batch.id} />
                <label className="flex items-start gap-2 text-[0.92rem]"><input className="mt-1" name="confirmed" type="checkbox" required /> I confirm screening this batch at the estimated cost shown above.</label>
                <SubmitButton pendingText="Screening batch…" disabled={!decisionsAvailable()}>Confirm and screen {jobs.length} jobs</SubmitButton>
                {!decisionsAvailable() && <p className="text-muted">Add an OpenAI API key in <Link href="/settings?tab=ai" className="underline">Settings</Link> before screening.</p>}
                <Link href="/jobs/skipped" className="text-[0.88rem] underline">Cancel estimate</Link>
              </ActionForm>
            </div>
          ) : (
            <div className="mb-5 space-y-3">
              {batch.status === "running" && <Notice>Screening is running. Refresh this page to see saved results. Do not submit another batch yet.</Notice>}
              {batch.status === "interrupted" && <Notice tone="warn">This batch was interrupted. Some calls may have been charged. Saved results remain below; request a fresh estimate to retry unscreened jobs.</Notice>}
              {batch.summary && <Notice>{(() => {
                const s = JSON.parse(batch.summary) as { screened: number; failed: number; unattempted: number; errors: string[] };
                return `${s.screened} screened, ${s.failed} failed, ${s.unattempted} not attempted.${s.errors.length ? ` ${s.errors.join("; ")}` : ""}`;
              })()}</Notice>}
              <p className="text-[0.9rem]">{promising.length} candidate{promising.length === 1 ? "" : "s"} at {config.ai.screen.minScore}+ without a high blocker estimate. These are candidates for further assessment.</p>
              <div className="flex flex-wrap gap-4 text-[0.9rem]">
                <Link href={`/jobs/skipped?batch=${batch.id}`} className="underline" aria-current={!allResults ? "page" : undefined}>Promising results</Link>
                <Link href={`/jobs/skipped?batch=${batch.id}&results=all`} className="underline" aria-current={allResults ? "page" : undefined}>All batch jobs, failures and flags</Link>
              </div>
            </div>
          )}
          {shown.length ? (
            <ul className="divide-y divide-line">
              {[...shown].sort((a, b) => (b.screenScore ?? -1) - (a.screenScore ?? -1)).map((job) => (
                <li key={job.id} className="py-6" data-testid="backlog-job">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={jobHref(job.id, from)} className="text-[1.05rem] font-semibold hover:underline">{job.title}</Link>
                      <p className="mt-1 text-[0.9rem] text-muted">{job.company ?? "Employer not recorded"} · {job.location ?? "Location not recorded"} · {REMOTE_LABEL[job.remote] ?? "Work mode unknown"}{job.contractType ? ` · ${job.contractType}` : ""}</p>
                    </div>
                    <Badge tone={job.screenScore === null ? "outline" : "accent"}>{job.screenScore === null ? "Not screened" : `AI screen estimate ${job.screenScore}/100`}</Badge>
                  </div>
                  <p className="mt-2 text-[0.82rem] text-muted">
                    {SOURCE_LABELS[job.source] ?? job.source} · keyword score {job.prescore ?? "unknown"} · posted {job.postedAt ? formatDate(job.postedAt) : "date unknown"} · added {formatDate(job.createdAt)}
                    {" · "}{job.closingDate ? `Closing date: ${formatDate(job.closingDate)}` : "Closing date unknown"}
                  </p>
                  <p className="mt-2 text-[0.86rem] text-muted">
                    Availability unverified{job.closingDate && Date.parse(job.closingDate.slice(0, 10) + "T23:59:59Z") < Date.now() ? "; recorded closing date has passed" : ""}.
                    {" "}{job.screenBlocker === null ? "Legal/licensing eligibility unknown." : `Possible legal/licensing blocker: ${Math.round(job.screenBlocker * 100)}% (AI estimate; verify requirements).`}
                    {" "}Qualifications have not been independently verified.
                  </p>
                  {job.screenError && <p className="mt-2 text-[0.88rem] text-bad">Screen failed: {job.screenError}</p>}
                  {job.screenedAt && <p className="mt-1 text-[0.8rem] text-faint">Screened {formatDate(job.screenedAt)} · {job.screenModel}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.88rem]">
                    <Link href={jobHref(job.id, from)} className="underline">Review details and assess fit</Link>
                    {job.url ? <a href={job.url} target="_blank" rel="noopener noreferrer" className="underline">Original advert ↗</a> : <span className="text-muted">Original link not recorded</span>}
                    {!quoted && <form action={triageAction}><input type="hidden" name="id" value={job.id} /><input type="hidden" name="triage" value={job.triage === "saved" ? "new" : "saved"} /><Button variant="secondary" size="sm">{job.triage === "saved" ? "Saved" : "Save"}</Button></form>}
                  </div>
                  <details className="mt-3 text-[0.9rem]"><summary className="cursor-pointer text-muted">Stored advert and eligibility requirements{job.descriptionTruncated ? " (snippet only)" : ""}</summary><p className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-[6px] border border-line p-4">{job.description || "No description recorded."}</p></details>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No promising results yet" description="Open all batch jobs to review lower scores, blocker flags, failures and jobs not attempted." />}
        </Section>
      )}
      {recent.length > 0 && <Section title="Previous batches" className="border-t border-line"><ul className="flex flex-col gap-3 text-[0.9rem]">{recent.map((b) => <li key={b.id}><Link href={`/jobs/skipped?batch=${b.id}&results=all`} className="underline">{formatDate(b.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })} · {(JSON.parse(b.job_ids) as string[]).length} jobs · {b.status}</Link></li>)}</ul></Section>}
    </div>
  );
}
