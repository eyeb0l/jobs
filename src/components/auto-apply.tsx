import Link from "next/link";
import { reviewAutoApplyAction, stopAutoApplyAction } from "@/app/actions/settings";
import { listApiTokens } from "@/lib/api-tokens";
import { inputs, setupIssue } from "@/lib/auto-apply/eligibility";
import { queuePreview, recentAttempts, states, usedToday, type Attempt } from "@/lib/auto-apply/queue";
import { listingSite } from "@/lib/job-url";
import type { AutoApplyRule } from "@/lib/settings";
import { formatDate } from "@/lib/text";
import { AutoApplyControls } from "./auto-apply-controls";
import { ActionForm, SubmitButton } from "./forms";
import { Badge, Notice, ScoreChip, Section } from "./ui";

export function AttemptBadge({ state, listing }: Pick<Attempt, "state" | "listing">) {
  return <Badge tone={state === "sent" ? "good" : state === "unknown" || state === "review" ? "warn" : "accent"}>
    {state === "unknown" ? "Check " + listingSite(listing) : states[state]}
  </Badge>;
}

export function ReviewAttempt({ attempt, rule }: { attempt: Pick<Attempt, "id" | "state" | "listing">; rule: AutoApplyRule }) {
  const unknown = attempt.state === "unknown";
  const site = listingSite(attempt.listing);
  if (!unknown && (attempt.state !== "review" || rule.mode === "off" || !rule.sites.includes(site))) return null;
  const sending = rule.mode === "send";
  return (
    <ActionForm action={reviewAutoApplyAction} confirmMessage={unknown
      ? `Have you confirmed the application was sent via ${site}? This records the submitted documents without applying again.`
      : sending ? "Retry this job under the current rule? Jobs may write new documents and send an application automatically." : undefined}>
      <input type="hidden" name="id" value={attempt.id} />
      <input type="hidden" name="revision" value={rule.revision} />
      <input type="hidden" name="operation" value={unknown ? "confirm" : "retry"} />
      <SubmitButton size="sm" variant="secondary">{unknown ? "I confirmed it was sent" : sending ? "Retry auto-apply" : "Recheck form"}</SubmitButton>
    </ActionForm>
  );
}

export function AutoApplySettings() {
  const context = inputs();
  const { rule } = context;
  const browsers = listApiTokens().filter(t => t.autofill).map(({ id, name }) => ({ id, name }));
  const active = rule.mode !== "off";
  const issue = active && setupIssue(context);
  const recent = recentAttempts();
  const saved = Array.from(queuePreview(context));
  const waiting = saved.filter(c => c.waiting);
  const today = usedToday();
  const eligible = saved.filter(c => c.canSend).map(c => ({ site: c.site, score: c.job.matchScore!, title: c.job.title, company: c.job.company }));
  return (
    <>
      <Section id="rules" title="Direct applications"
        actions={active && (
          <form action={stopAutoApplyAction}>
            <SubmitButton variant="danger" pendingText="Stopping…">Stop auto-apply</SubmitButton>
          </form>
        )}>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Badge tone={issue ? "warn" : active ? "accent" : "outline"}>
            {issue ? "Paused" : rule.mode === "send" ? "Applying automatically" : rule.mode === "check" ? "Checking only" : "Off"}
          </Badge>
          <span className="text-sm text-muted">{today} of {rule.dailyLimit} attempts today{active && ` · ${waiting.length} waiting above ${rule.above}`}</span>
          {rule.mode === "send" && today >= rule.dailyLimit && <Badge tone="warn">Daily limit reached</Badge>}
        </div>
        {issue && <Notice tone="warn" className="mb-4">{issue}</Notice>}
        <p className="mb-4 max-w-[70ch] text-[0.93rem] text-ink-2">
          Save an advert and get a full fit assessment. The extension checks the highest scores first.
          Extra questions, declarations and flagged documents stay with you.
        </p>
        <p className="mb-6 max-w-[70ch] text-[0.9rem] text-muted">
          <Link className="font-medium text-accent underline" href="/settings?tab=extension">Connect or update the extension</Link>, then start checks for each selected site in extension options.
          Keep Chrome running. Start with Check forms only. Stopping can’t recall a submission.
        </p>
        <AutoApplyControls key={rule.revision} rule={rule} browsers={browsers} eligible={eligible} used={today} />
      </Section>
      <Section id="activity" className="border-t border-line" title="Recent activity" description="Only confirmed submissions appear as Applied. Refresh to see the latest browser checks.">
        {recent.length === 0 ? <p className="text-sm text-muted">No forms checked yet.</p> : (
          <ul className="divide-y divide-line">
            {recent.map(a => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-4">
                <div className="min-w-0 flex-[1_1_20rem]">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <AttemptBadge state={a.state} listing={a.listing} />
                    {a.state !== "unknown" && <span className="text-xs text-muted">{listingSite(a.listing)}</span>}
                    <span className="text-xs text-muted">{formatDate(a.updated_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <Link className="font-medium hover:underline" href={`/jobs/${a.job_id}`}>{a.title}</Link>
                  <p className="text-sm text-muted">{a.company}{!["review", "checking", "deferred"].includes(a.state) &&
                    (listingSite(a.listing) === "NIJobFinder" ? " · CV and cover message" : a.letter ? " · CV and cover letter" : " · CV only")}</p>
                  {a.reason && <p className="mt-1 text-sm text-ink-2">{a.reason}</p>}
                </div>
                <ReviewAttempt attempt={a} rule={rule} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="saved" className="border-t border-line" title="Saved listings" description="Highest fit first. Jobs already in your tracker are excluded. Unsave or dismiss a vacancy to take it out of the queue.">
        {saved.length === 0 ? <p className="text-sm text-muted">No untracked NIJobs or NIJobFinder listings saved.</p> : (
          <ul className="divide-y divide-line">
            {saved.map(c => {
              const status = !rule.sites.includes(c.site) ? "Site not selected" :
                c.waiting || (rule.mode === "off" && c.canSend) ? "Meets the fit rules" :
                c.previous ? states[c.previous.state] : "Another copy is already in the queue";
              return (
                <li key={c.job.id} className="flex items-center gap-3 py-3">
                  <ScoreChip score={c.job.matchScore} />
                  <div className="min-w-0">
                    <Link className="font-medium hover:underline" href={`/jobs/${c.job.id}`}>{c.job.title}</Link>
                    <p className="text-sm text-muted">{c.site} · {c.job.company} · {c.reason ?? status}</p>
                    {c.duplicateId && (
                      <Link className="text-sm font-medium text-accent underline" href={`/jobs/${c.duplicateId}`}>Review matching vacancy</Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
