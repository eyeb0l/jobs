import { ArrowRight, Bookmark, CalendarDays, Check, Circle, Inbox, MessagesSquare, Send } from "lucide-react";
import Link from "next/link";
import { FetchStatus } from "@/components/fetch-status";
import { ClosingDate, JobActions, JobRow, statusTone } from "@/components/job-bits";
import { TriageList } from "@/components/triage";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Section, Stat, cx } from "@/components/ui";
import { aiStatus } from "@/lib/ai/client";
import { applicationStats, recentEvents, upcomingActions } from "@/lib/applications";
import { requireAuth } from "@/lib/auth";
import { jobHref, jobsHref } from "@/lib/job-search";
import { CLOSING_SOON, jobCounts, jobPlacer, listJobs, savedDeadlines } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { adaptiveEvidence } from "@/lib/matching/adaptive";
import { outdatedAssessments } from "@/lib/matching/assess";
import { getConfig } from "@/lib/settings";
import { lastRun } from "@/lib/sources";
import { formatDate, relativeDays, ukDate } from "@/lib/text";
import { ACTIVE_STATUSES, APPLICATION_STATUSES, cvIsEmpty } from "@/lib/types";

export const metadata = { title: "Overview" };

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Setup({ steps }: { steps: { done: boolean; label: string; href: string }[] }) {
  const next = steps.find(s => !s.done);
  if (!next) return null;
  const completed = steps.filter(s => s.done).length;
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-accent-soft px-4 py-2 sm:px-5">
      <details open={completed < 2} className="peer open:w-full">
        <summary className="min-h-10 py-2 text-sm font-medium text-accent">
          <span className="ml-1">Get set up</span>
          <span className="ml-3 inline-flex gap-1 align-middle" aria-hidden>
            {steps.map((s, i) => <span key={s.href} className={cx("h-1.5 w-4 rounded-full sm:w-6", i < completed ? "bg-accent" : "bg-accent/20")} />)}
          </span>
          <span className="ml-2 tabular-nums">{completed} of {steps.length}</span>
        </summary>
        <ol className="grid gap-x-5 pb-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {steps.map(s => (
            <li key={s.href}>
              <Link href={s.href} className="flex min-h-10 items-center gap-2 hover:underline">
                {s.done ? <Check size={16} className="text-good" aria-label="Done" /> : <Circle size={15} className="text-accent" aria-label="To do" />}
                <span className={s.done ? "text-muted" : "font-medium"}>{s.label}</span>
              </Link>
            </li>
          ))}
        </ol>
      </details>
      <Link href={next.href} className="inline-flex min-h-9 items-center gap-2 text-sm font-medium text-accent hover:underline peer-open:hidden">
        {next.label} <ArrowRight size={15} aria-hidden />
      </Link>
    </div>
  );
}

function Agenda({ actions }: { actions: ReturnType<typeof upcomingActions> }) {
  const today = ukDate();
  return (
    <Section title="Coming up" className={actions[0]?.next_action_at <= today ? "max-lg:order-first" : ""} actions={actions.length > 0 && (
      <Link href="/applications?stage=followups" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-accent hover:underline">
        All follow-ups <ArrowRight size={15} aria-hidden />
      </Link>
    )}>
      <Card>
        {actions.length > 0 ? (
          <ul className="divide-y divide-line">
            {actions.map(a => {
              const day = a.next_action_at;
              const overdue = day < today;
              return (
                <li key={a.job_id}>
                  <Link href={`${jobHref(a.job_id, "/")}#application-settings`} className="flex items-start gap-3 rounded-xl p-4 hover:bg-accent-soft/40">
                    <time dateTime={day} className={cx(
                      "flex size-12 shrink-0 flex-col items-center justify-center rounded-lg text-xs font-medium leading-tight",
                      overdue ? "bg-bad-soft text-bad" : day === today ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent",
                    )}>
                      <span className="text-lg font-semibold leading-tight">{formatDate(day, { day: "numeric" })}</span>
                      {formatDate(day, { month: "short" })}
                    </time>
                    <div className="min-w-0">
                      <p className="text-[0.94rem] font-semibold">{a.next_action || "Follow up"}</p>
                      <p className="mt-0.5 text-sm text-muted">{a.title}{a.company && ` · ${a.company}`}</p>
                      <p className={cx("mt-1 text-[0.82rem] font-medium", overdue ? "text-bad" : "text-muted")}>
                        {overdue ? "Overdue" : day === today ? "Due today" : formatDate(day, { weekday: "long" })}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-5 text-[0.92rem] text-muted">Nothing scheduled. Set a next step on any application or use the automatic reminder a week after you apply.</p>
        )}
      </Card>
    </Section>
  );
}

function SavedDeadlines() {
  const jobs = savedDeadlines();
  if (!jobs.length) return null;
  return (
    <Section title="Closing soon" className="max-lg:order-first" actions={
      <Link href={jobsHref(CLOSING_SOON)} className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-accent hover:underline">
        All deadlines <ArrowRight size={15} aria-hidden />
      </Link>
    }>
      <Card>
        <p className="border-b border-line px-4 py-3 text-sm text-muted">{jobs.length} saved {jobs.length === 1 ? "job closes" : "jobs close"} in the next 7 days, including today.</p>
        <ul className="divide-y divide-line">
          {jobs.slice(0, 3).map(job => (
            <li key={job.id}>
              <Link href={jobHref(job.id, "/")} className="block rounded-xl p-4 text-sm hover:bg-accent-soft/40">
                <div className="flex flex-wrap items-center justify-between gap-2 text-muted">
                  <ClosingDate date={job.closingDate} />
                  {!!job.preparing && <Badge>Preparing</Badge>}
                </div>
                <div className="mt-1 text-[0.94rem] font-semibold">{job.title}</div>
                {job.company && <p className="mt-0.5 text-muted">{job.company}</p>}
              </Link>
            </li>
          ))}
        </ul>
        <details className="border-t border-line px-4 text-sm">
          <summary className="w-fit py-3 font-medium text-accent">Add deadlines to your calendar</summary>
          <p className="text-muted">Download this week’s job titles, employers and dates as all-day events. Check the advert for closing times. Changes won’t sync.</p>
          <a download href="/api/deadlines" className="inline-flex min-h-11 items-center font-medium text-accent underline">Download deadlines (.ics)</a>
        </details>
      </Card>
    </Section>
  );
}

function Pipeline({ stats }: { stats: ReturnType<typeof applicationStats> }) {
  const stages = ACTIVE_STATUSES.filter(status => stats.byStatus[status]);
  const total = stages.reduce((sum, status) => sum + stats.byStatus[status]!, 0);
  return (
    <Section title="Pipeline" className="border-t border-line">
      {total > 0 ? (
        <ul className="space-y-1">
          {stages.map(status => {
            const count = stats.byStatus[status]!;
            return (
              <li key={status}>
                <Link className="group grid min-h-10 grid-cols-[minmax(7rem,1fr)_1fr_auto] items-center gap-4 text-sm hover:text-accent" href={`/applications?stage=${status}`}>
                  <span>{APPLICATION_STATUSES[status]}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${100 * count / total}%` }} />
                  </span>
                  <strong className="min-w-6 text-right font-semibold tabular-nums">{count}</strong>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-muted">No active applications. Start tracking from a job’s page.</p>}
      <LinkButton href="/applications" variant="ghost" size="sm" className="mt-2 -ml-3">
        Open applications <ArrowRight size={14} aria-hidden />
      </LinkButton>
    </Section>
  );
}

export default async function Dashboard() {
  await requireAuth();
  const profile = getProfile();
  const { cv } = getCv();
  const counts = jobCounts();
  const stats = applicationStats();
  const cfg = getConfig();
  const byCv = cfg.search.cvDiscovery;
  const top = listJobs({ view: "new", limit: 5, closing: "current", sort: byCv ? "cv" : "score" },
    byCv ? adaptiveEvidence("cv") : undefined);
  const outdated = outdatedAssessments(top);
  const placeOf = jobPlacer();
  const actions = upcomingActions();
  const events = recentEvents(6);
  const ai = aiStatus();
  const last = lastRun();
  const firstName = profile.fullName.trim().split(/\s+/)[0];
  const interviewing = (stats.byStatus.screening ?? 0) + (stats.byStatus.interviewing ?? 0);
  const anySource = Object.values(cfg.sources).some(s => s.enabled);
  const followups = actions[0]?.total ?? 0;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow={<span className="inline-flex items-center gap-2"><CalendarDays size={16} aria-hidden />{today}</span>}
        title={firstName ? `${greeting()}, ${firstName}` : greeting()}
        description={followups
          ? <Link href={actions[0].next_action_at < ukDate() ? "/applications?stage=overdue" : "/applications?stage=followups"} className="font-medium text-accent hover:underline">
              {actions[0].next_action_at < ukDate() ? "Review overdue follow-ups." : `You have ${followups} follow-up${followups === 1 ? "" : "s"} scheduled.`}
            </Link>
          : top.length ? "Your latest matches are ready to review." : undefined}
        actions={<JobActions from="/" />}
      />
      <FetchStatus last={last} />

      <Setup steps={[
        { done: !cvIsEmpty(cv), label: "Add your CV", href: "/profile?tab=cv" },
        { done: !!profile.fullName && !!profile.email, label: "Add your contact details", href: "/profile?tab=details" },
        { done: byCv || profile.targetTitles.length > 0, label: "Choose target roles", href: "/profile?tab=preferences" },
        { done: ai.openai || ai.anthropic || ai.mock, label: "Add an AI API key", href: "/settings?tab=ai" },
        { done: anySource && !!last, label: "Check your job sources", href: "/settings?tab=sources" },
      ]} />

      <section className="panel mt-6 grid grid-cols-2 overflow-hidden lg:grid-cols-4" aria-label="Summary">
        <Stat icon={<Inbox size={17} aria-hidden />} label="To review" value={counts.new} hint={last ? `Checked ${relativeDays(last.started_at)}` : "New matches"} href="/jobs" />
        <Stat icon={<Bookmark size={17} aria-hidden />} label="Saved" value={counts.saved} hint="Bookmarked jobs" href="/jobs?view=saved" />
        <Stat icon={<Send size={17} aria-hidden />} label="Applied" value={stats.appliedThisWeek} hint="In the last 7 days" href="/applications?stage=recent" />
        <Stat icon={<MessagesSquare size={17} aria-hidden />} label="Interviews" value={interviewing} hint="Including screening" href="/applications?stage=interviews" />
      </section>

      <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="contents min-w-0 lg:block">
          <Section title={byCv ? "New CV matches" : "Best new matches"} actions={
            <Link href="/jobs" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-accent hover:underline">
              Review jobs <ArrowRight size={15} aria-hidden />
            </Link>
          }>
            <TriageList empty={!top.length}>
              {top.length ? (
                <ul className="panel divide-y divide-line">
                  {top.map(job => <JobRow key={job.id} job={job} outdated={outdated.has(job.id)} place={placeOf(job)} from="/" />)}
                </ul>
              ) : counts.new ? (
                <EmptyState title="All new jobs are past their closing date"
                  description="These adverts are still in your review list. Check the original adverts for any extensions."
                  action={<LinkButton href="/jobs">Review jobs</LinkButton>} />
              ) : (
                <EmptyState title="No new jobs to review"
                  description="Fetch new jobs or add an advert you’ve found elsewhere."
                  action={<LinkButton href={counts.saved ? "/jobs?view=saved" : "/settings?tab=sources"}>{counts.saved ? "See saved jobs" : "Check job sources"}</LinkButton>} />
              )}
            </TriageList>
          </Section>
          {events.length > 0 && (
            <Section title="Recent activity" className="border-t border-line max-lg:order-last">
              <ul className="divide-y divide-line">
                {events.map(e => (
                  <li key={e.id}>
                    <Link href={`${jobHref(e.job_id, "/")}#application-notes`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm hover:text-accent">
                      <span className="min-w-0 flex-[1_1_12rem] font-medium">{e.title}{e.company && <span className="font-normal text-muted"> · {e.company}</span>}</span>
                      {e.status && e.kind !== "document" ? <Badge tone={statusTone(e.status)}>{APPLICATION_STATUSES[e.status]}</Badge> : <span className="text-muted">Document created</span>}
                      <time dateTime={e.created_at} className="text-[0.82rem] text-faint">{relativeDays(e.created_at)}</time>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div className="contents min-w-0 lg:block">
          <Agenda actions={actions} />
          <SavedDeadlines />
          <Pipeline stats={stats} />
        </div>
      </div>
    </div>
  );
}
