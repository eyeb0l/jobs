import { CalendarClock, Download, Phone, Search, X } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { SubmitButton } from "@/components/forms";
import { FollowUpBoard, FollowUpControls } from "@/components/followups";
import { ClosingDate, statusTone } from "@/components/job-bits";
import { StatusSelect } from "@/components/status-select";
import { Badge, EmptyState, Input, LinkButton, PageHeader, ScoreChip, Select, cx } from "@/components/ui";
import { followUpRevision, listApplications, recentApplicationCutoff, statusRevision, type ApplicationListItem } from "@/lib/applications";
import { requireAuth } from "@/lib/auth";
import { FOLLOW_UP_FILTERS, followUps, isFollowUpFilter, matchesApplication } from "@/lib/followups";
import { jobHref, param, withJobList, type SearchParams } from "@/lib/job-search";
import { isPreparationStage } from "@/lib/preparation";
import { dateInput, formatDate, relativeDays, ukDate } from "@/lib/text";
import { ACTIVE_STATUSES, APPLICATION_STATUSES, CLOSED_STATUSES } from "@/lib/types";

export const metadata = { title: "Applications" };

const filters = {
  all: "All applications",
  active: "Active",
  ...FOLLOW_UP_FILTERS,
  recent: "Applied in the last 7 days",
  interviews: "Screening and interviewing",
  closed: "Closed",
  ...APPLICATION_STATUSES,
};

function AppCard({ a, from, showStatus }: { a: ApplicationListItem; from: string; showStatus?: boolean }) {
  const today = ukDate();
  const due = a.nextActionAt;
  const revision = due && followUpRevision(a);
  const recorded = a.appliedAt ?? a.createdAt;
  const recordedDay = dateInput(recorded);
  const recordedLabel = recordedDay.slice(0, 4) === today.slice(0, 4) ? relativeDays(recorded) : formatDate(recorded);
  const href = jobHref(a.jobId, from);
  return (
    <li className="panel relative flex min-w-0 flex-col only:max-w-xl gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 wrap-anywhere">
          <Link href={href} className="text-[1.04rem] font-semibold leading-snug after:absolute after:inset-0 hover:text-accent hover:underline">
            {a.title}
          </Link>
          {a.company && <p className="mt-0.5 text-[0.92rem] text-ink-2">{a.company}</p>}
          {a.location && <p className="text-[0.86rem] text-muted">{a.location}</p>}
        </div>
        {a.matchScore !== null && <ScoreChip score={a.matchScore} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.84rem] text-muted">
        {showStatus && <Badge tone={statusTone(a.status)}>{APPLICATION_STATUSES[a.status]}</Badge>}
        {!a.appliedAt ? `Added ${recordedLabel}` : showStatus && a.status === "applied" ? recordedLabel : `Applied ${recordedLabel}`}
        {a.status === "preparing" && a.closingDate && <ClosingDate date={a.closingDate} />}
      </div>
      {isPreparationStage(a.status) && (
        <Link href={`${href}#preparation`} className="relative z-10 inline-flex min-h-7 w-fit items-center text-sm font-medium text-accent hover:underline">
          {a.status === "screening" ? "Prepare for call" : "Prepare for interview"}
        </Link>
      )}
      {(a.nextAction || due) && (
        <Link href={`${href}#application-settings`} className={cx(
          "relative z-10 flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:underline",
          due && due < today ? "bg-bad-soft text-bad" : due === today ? "bg-warn-soft text-warn" : "bg-sunken text-ink-2",
        )}>
          <CalendarClock size={16} className="shrink-0" aria-hidden />
          <span className="min-w-0 wrap-anywhere">
            {due && <strong className="mr-1.5 font-semibold">{due < today ? "Overdue · " : ""}{due === today ? "Today" : formatDate(due, due.slice(0, 4) === today.slice(0, 4) ? { day: "numeric", month: "short" } : undefined)}</strong>}
            {a.nextAction || "Follow up"}
          </span>
        </Link>
      )}
      {revision && <FollowUpControls key={revision} jobId={a.jobId} revision={revision} label={a.title} today={today} />}
      <div className="mt-auto border-t border-line pt-3">
        <StatusSelect key={a.status} jobId={a.jobId} status={a.status} revision={statusRevision(a)} label={a.title} />
      </div>
    </li>
  );
}

const grid = "grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))]";

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAuth();
  const params = await searchParams;
  const q = param(params.q).slice(0, 200);
  const stage = Object.hasOwn(filters, param(params.stage)) ? param(params.stage) : "all";
  const apps = listApplications();
  const activeCount = apps.filter(a => ACTIVE_STATUSES.includes(a.status)).length;
  const today = ukDate();
  const dueCount = apps.filter(a => a.nextActionAt && a.nextActionAt <= today).length;
  const since = recentApplicationCutoff();
  const reminders = isFollowUpFilter(stage);
  const matched = reminders ? followUps(apps, q, stage, today) : apps.filter(a => {
    if (!matchesApplication(a, q)) return false;
    switch (stage) {
      case "all": return true;
      case "active": return ACTIVE_STATUSES.includes(a.status);
      case "closed": return CLOSED_STATUSES.includes(a.status);
      case "interviews": return isPreparationStage(a.status);
      case "recent": return !!a.appliedAt && a.appliedAt >= since;
      default: return a.status === stage;
    }
  });
  const groups = ACTIVE_STATUSES.map(status => ({ status, items: matched.filter(a => a.status === status) })).filter(g => g.items.length);
  const closed = matched.filter(a => CLOSED_STATUSES.includes(a.status));
  const filtered = !!q || stage !== "all";
  const query = new URLSearchParams({ q, stage });
  const from = filtered ? `/applications?${query}` : "/applications";

  return (
    <div className="pb-16">
      <PageHeader
        title="Applications"
        description={apps.length ? <>
          {activeCount} active and {apps.length - activeCount} closed.{" "}
          <Link href="/applications?stage=followups" className="font-medium text-accent hover:underline">Follow-ups</Link>
          {dueCount > 0 && <> · <Link href="/applications?stage=due" className="font-medium text-accent hover:underline">{dueCount} due</Link></>}
        </> : "Track your applications and recruiter conversations."}
        actions={
          <>
            <LinkButton href="/jobs?view=saved">Saved jobs</LinkButton>
            <LinkButton href="/settings?tab=auto-apply">Auto-apply</LinkButton>
            <LinkButton href={withJobList("/jobs/new?method=agency", from)} variant="primary"><Phone size={16} aria-hidden /> Add recruiter call</LinkButton>
          </>
        }
      />
      {apps.length === 0 ? (
        <div className="mt-8">
          <EmptyState title="No applications yet"
            description="Open a job and choose “Track this application” when you start preparing or once you've applied."
            action={<LinkButton href="/jobs">Browse jobs</LinkButton>} />
        </div>
      ) : (
        <>
          <Form role="search" action="/applications" key={from} className="mt-6 grid grid-cols-[1fr_auto] gap-2 md:grid-cols-[minmax(14rem,28rem)_minmax(13rem,17rem)_auto] md:justify-start">
            <div className="relative col-span-full md:col-span-1">
              <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" aria-hidden />
              <Input type="search" name="q" defaultValue={q} aria-label="Search applications" maxLength={200} placeholder="Title, company or location" className="pl-10" />
            </div>
            <Select name="stage" aria-label="Filter applications" defaultValue={stage}>
              {Object.entries(filters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <SubmitButton variant="secondary" className="min-w-24">Apply</SubmitButton>
          </Form>
          {filtered && matched.length > 0 && (
            <div className="mt-3 flex items-center gap-4 text-sm">
              <span role="status">{matched.length} of {apps.length} applications</span>
              <Link href="/applications" className="inline-flex min-h-9 items-center gap-1 text-accent hover:underline"><X size={15} /> Clear filters</Link>
            </div>
          )}
          <FollowUpBoard key={`followups:${from}`}>
            {!matched.length && reminders && !q ? (
              <EmptyState title={stage === "overdue" ? "No overdue follow-ups" : stage === "due" ? "No follow-ups due" : "No scheduled follow-ups"}
                description="Set a next step and date on any application."
                action={<LinkButton href="/applications">All applications</LinkButton>} />
            ) : !matched.length ? (
              <EmptyState title="No matching applications" description="Try a different search or stage." action={<LinkButton href="/applications">Clear filters</LinkButton>} />
            ) : reminders ? (
              <section>
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                  <h2 className="text-lg font-semibold tracking-tight">{FOLLOW_UP_FILTERS[stage]}</h2>
                  <a href={`/api/followups?${query}`} download className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-accent hover:underline">
                    <Download size={16} aria-hidden /> Download calendar (.ics)
                  </a>
                </div>
                <p className="mt-1 mb-4 text-sm text-muted">The calendar includes these dates, job titles and employers. Changes won’t sync.</p>
                <ul className={grid}>
                  {matched.map(a => <AppCard key={a.id} a={a} from={from} showStatus />)}
                </ul>
              </section>
            ) : (
              <>
                {groups.length > 0 && (
                  <div className={grid}>
                    {groups.map(({ status, items }) => (
                      <section key={status} aria-labelledby={`col-${status}`}>
                        <h2 id={`col-${status}`} className="mb-3 flex items-center gap-2 text-lg font-semibold tracking-tight">
                          {APPLICATION_STATUSES[status]} <Badge tone={statusTone(status)}>{items.length}</Badge>
                        </h2>
                        <ul className={groups.length === 1 ? grid : "flex flex-col gap-4"}>
                          {items.map(a => <AppCard key={a.id} a={a} from={from} />)}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
                {closed.length > 0 && (
                  <section className="border-t border-line pt-6">
                    <h2 className="mb-4 text-lg font-semibold tracking-tight">Closed</h2>
                    <ul className="panel divide-y divide-line">
                      {closed.map(a => (
                        <li key={a.id} className="grid items-center gap-3 p-4 sm:grid-cols-[1fr_17rem]">
                          <div>
                            <Link href={jobHref(a.jobId, from)} className="font-medium hover:text-accent hover:underline">
                              {a.title}{a.company && <span className="text-muted"> · {a.company}</span>}
                            </Link>
                            <p className="mt-1 text-[0.84rem] text-muted">{APPLICATION_STATUSES[a.status]} · {formatDate(a.updatedAt)}</p>
                          </div>
                          <StatusSelect key={a.status} jobId={a.jobId} status={a.status} revision={statusRevision(a)} label={a.title} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </FollowUpBoard>
        </>
      )}
    </div>
  );
}
