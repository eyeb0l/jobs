import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { StatusSelect } from "@/components/status-select";
import { EmptyState, LinkButton, PageHeader, ScoreChip, cx } from "@/components/ui";
import { listApplications, type ApplicationListItem } from "@/lib/applications";
import { isPreparationStage } from "@/lib/preparation";
import { formatDate, relativeDays } from "@/lib/text";
import { ACTIVE_STATUSES, APPLICATION_STATUSES, CLOSED_STATUSES } from "@/lib/types";

export const metadata = { title: "Applications" };

function AppCard({ a }: { a: ApplicationListItem }) {
  const overdue = a.nextActionAt && a.nextActionAt < new Date().toISOString().slice(0, 10);
  return (
    <li className="relative rounded-[8px] border border-line bg-surface p-4 transition-colors hover:border-line-strong">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link href={`/jobs/${a.jobId}`} className="block font-semibold leading-snug after:absolute after:inset-0 hover:underline">
            {a.title}
          </Link>
          <div className="mt-0.5 truncate text-[0.84rem] text-muted">{[a.company, a.location].filter(Boolean).join(" · ")}</div>
        </div>
        {a.matchScore !== null && (
          <div className="scale-[0.8] origin-top-right">
            <ScoreChip score={a.matchScore} />
          </div>
        )}
      </div>
      {isPreparationStage(a.status) && (
        <Link href={`/jobs/${a.jobId}#preparation`} className="relative z-10 mt-3 inline-block text-[0.84rem] font-medium text-accent underline">
          {a.status === "screening" ? "Prepare for call" : "Prepare for interview"}
        </Link>
      )}
      {a.nextAction && a.nextActionAt && (
        <div className={cx("mt-3 flex items-center gap-1.5 text-[0.8rem]", overdue ? "text-bad" : "text-ink-2")}>
          <CalendarClock size={13} aria-hidden />
          {a.nextAction} · {formatDate(a.nextActionAt, { day: "numeric", month: "short" })}
        </div>
      )}
      <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[0.76rem] text-faint">{a.appliedAt ? `Applied ${relativeDays(a.appliedAt)}` : `Added ${relativeDays(a.createdAt)}`}</span>
        <StatusSelect jobId={a.jobId} status={a.status} label={a.title} />
      </div>
    </li>
  );
}

export default function ApplicationsPage() {
  const apps = listApplications();
  const active = apps.filter((a) => ACTIVE_STATUSES.includes(a.status));
  const columns = ACTIVE_STATUSES.filter((s) => (s !== "agency_contact" && s !== "employer_contact") || active.some((a) => a.status === s));
  const closed = apps.filter((a) => CLOSED_STATUSES.includes(a.status));

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow={`${active.length} active`}
        title="Applications"
        description="Everything you've applied for or are preparing, and where it's at."
        actions={
          <>
            <LinkButton href="/jobs/new?method=agency">Add recruiter call</LinkButton>
            <LinkButton href="/jobs?view=saved" variant="secondary">Saved jobs</LinkButton>
          </>
        }
      />
      {apps.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="No applications yet"
            description="Open a job and choose “Track this application” when you start preparing or once you've applied."
            action={<LinkButton href="/jobs">Browse jobs</LinkButton>}
          />
        </div>
      ) : (
        <>
          <div className="-mx-5 mt-8 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8">
            <div className="grid min-w-0 gap-6 md:grid-flow-col md:auto-cols-[minmax(185px,1fr)] md:gap-4">
              {columns.map((s) => {
                const items = active.filter((a) => a.status === s);
                return (
                  <section key={s} aria-labelledby={`col-${s}`} className={cx(!items.length && "hidden md:block")}>
                    <h2 id={`col-${s}`} className="mb-3 flex items-center justify-between border-b border-line pb-2">
                      <span className="eyebrow !text-ink-2">{APPLICATION_STATUSES[s]}</span>
                      <span className="text-[0.78rem] tabular-nums text-faint">{items.length}</span>
                    </h2>
                    <ul className="flex flex-col gap-3">
                      {items.map((a) => (
                        <AppCard key={a.id} a={a} />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </div>
          {closed.length > 0 && (
            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-[1.15rem] font-semibold">Closed</h2>
              <ul className="mt-4 divide-y divide-line">
                {closed.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <Link href={`/jobs/${a.jobId}`} className="min-w-0 hover:underline">
                      <span className="font-medium">{a.title}</span>
                      <span className="text-muted"> · {a.company}</span>
                    </Link>
                    <div className="flex items-center gap-3">
                      <span className="text-[0.8rem] text-faint">{formatDate(a.updatedAt)}</span>
                      <StatusSelect jobId={a.jobId} status={a.status} label={a.title} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
