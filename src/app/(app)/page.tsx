import { ArrowRight, Check, Circle } from "lucide-react";
import Link from "next/link";
import { fetchNowAction } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/forms";
import { statusTone } from "@/components/job-bits";
import { Badge, LinkButton, PageHeader, ScoreChip, Section, Stat, cx } from "@/components/ui";
import { aiStatus } from "@/lib/ai/client";
import { applicationStats, recentEvents, upcomingActions } from "@/lib/applications";
import { jobCounts, listJobs } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { getConfig } from "@/lib/settings";
import { lastRun } from "@/lib/sources";
import { formatDate, relativeDays } from "@/lib/text";
import { ACTIVE_STATUSES, APPLICATION_STATUSES, cvIsEmpty } from "@/lib/types";

export const metadata = { title: "Overview" };

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function Dashboard() {
  const profile = getProfile();
  const { cv } = getCv();
  const counts = jobCounts();
  const stats = applicationStats();
  const top = listJobs({ view: "new", limit: 5 });
  const actions = upcomingActions();
  const events = recentEvents(6);
  const ai = aiStatus();
  const cfg = getConfig();
  const last = lastRun();
  const firstName = profile.fullName.split(/\s+/)[0];
  const interviewing = (stats.byStatus.screening ?? 0) + (stats.byStatus.interviewing ?? 0);
  const anySource = Object.values(cfg.sources).some((s) => s.enabled);

  const setup = [
    { done: !cvIsEmpty(cv), label: "Add your CV", href: "/profile?tab=cv" },
    { done: !!profile.fullName && !!profile.email, label: "Add your contact details", href: "/profile?tab=details" },
    { done: profile.targetTitles.length > 0, label: "Say what roles you're after", href: "/profile?tab=preferences" },
    { done: ai.openai || ai.anthropic || ai.mock, label: "Add an AI API key", href: "/settings?tab=ai" },
    { done: anySource && !!last, label: "Fetch your first jobs", href: "/settings?tab=sources" },
  ];
  const setupDone = setup.filter((s) => s.done).length;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow={today}
        title={firstName ? `${greeting()}, ${firstName}` : greeting()}
        description={
          counts.new
            ? `${counts.new} job${counts.new === 1 ? "" : "s"} waiting for review${actions.length ? ` and ${actions.length} follow-up${actions.length === 1 ? "" : "s"} coming up` : ""}.`
            : "You're all caught up."
        }
        actions={
          <ActionForm action={fetchNowAction} className="flex flex-col items-end gap-2">
            <SubmitButton pendingText="Fetching…">Fetch new jobs</SubmitButton>
          </ActionForm>
        }
      />

      {setupDone < setup.length && (
        <Section title="Get set up" description={`${setupDone} of ${setup.length} done. Each step makes matching and writing better.`}>
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {setup.map((s) => (
              <li key={s.label}>
                <Link
                  href={s.href}
                  className={cx(
                    "flex h-full items-center gap-2.5 rounded-[8px] border px-4 py-3 text-[0.9rem] transition-colors",
                    s.done ? "border-line text-muted" : "border-line-strong bg-surface hover:border-ink",
                  )}
                >
                  {s.done ? <Check size={16} className="shrink-0 text-good" aria-label="Done" /> : <Circle size={16} className="shrink-0 text-faint" aria-label="To do" />}
                  <span className={cx(s.done && "line-through decoration-faint")}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Section>
      )}

      <section className="grid grid-cols-2 gap-3 py-8 lg:grid-cols-4" aria-label="Summary">
        <Stat label="To review" value={counts.new} hint={last ? `Checked ${relativeDays(last.started_at)}` : "Not fetched yet"} href="/jobs" />
        <Stat label="Saved" value={counts.saved} hint="Jobs you're considering" href="/jobs?view=saved" />
        <Stat label="Applied this week" value={stats.appliedThisWeek} hint={`${stats.totalApplied} in total`} href="/applications" />
        <Stat label="Interviews" value={interviewing} hint={stats.byStatus.offer ? `${stats.byStatus.offer} offer${stats.byStatus.offer === 1 ? "" : "s"}` : "Screening and interviewing"} href="/applications" />
      </section>

      <div className="grid gap-x-10 lg:grid-cols-[1fr_360px]">
        <Section
          title="Best new matches"
          className="border-t border-line"
          actions={
            <Link href="/jobs" className="inline-flex items-center gap-1 text-[0.88rem] text-muted hover:text-ink">
              All jobs <ArrowRight size={14} aria-hidden />
            </Link>
          }
        >
          {top.length ? (
            <ul className="divide-y divide-line">
              {top.map((j) => (
                <li key={j.id} className="relative flex items-center gap-4 py-4">
                  <ScoreChip score={j.matchScore ?? j.screenScore ?? j.prescore} estimated={j.matchScore === null && (j.screenScore ?? j.prescore) !== null} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/jobs/${j.id}`} className="font-semibold after:absolute after:inset-0 hover:underline">
                      {j.title}
                    </Link>
                    <div className="truncate text-[0.86rem] text-muted">{[j.company, j.location].filter(Boolean).join(" · ")}</div>
                  </div>
                  {j.coverLetterRequested && <Badge tone="warn" className="hidden sm:inline-flex">Cover letter</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[0.92rem] text-muted">No new jobs to review. Fetch from your sources or add one manually.</p>
          )}
        </Section>

        <div className="lg:border-t lg:border-line">
          <Section title="Coming up">
            {actions.length ? (
              <ul className="flex flex-col gap-2">
                {actions.map((a) => {
                  const overdue = a.next_action_at < new Date().toISOString().slice(0, 10);
                  return (
                    <li key={a.job_id}>
                      <Link href={`/jobs/${a.job_id}`} className="block rounded-[8px] border border-line bg-surface px-4 py-3 hover:border-line-strong">
                        <div className={cx("text-[0.78rem] font-medium", overdue ? "text-bad" : "text-muted")}>
                          {overdue ? "Overdue · " : ""}
                          {formatDate(a.next_action_at, { weekday: "short", day: "numeric", month: "short" })}
                        </div>
                        <div className="mt-0.5 text-[0.92rem]">{a.next_action}</div>
                        <div className="truncate text-[0.82rem] text-muted">
                          {a.title}
                          {a.company ? ` · ${a.company}` : ""}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[0.92rem] text-muted">Nothing scheduled. Follow-ups are added a week after you apply.</p>
            )}
          </Section>

          <Section title="Pipeline" className="border-t border-line">
            <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-[0.92rem]">
              {ACTIVE_STATUSES.map((s) => (
                <div key={s} className="contents">
                  <dt className="text-ink-2">{APPLICATION_STATUSES[s]}</dt>
                  <dd className="text-right tabular-nums">{stats.byStatus[s] ?? 0}</dd>
                </div>
              ))}
            </dl>
            <LinkButton href="/applications" variant="ghost" size="sm" className="mt-4 -ml-3">
              Open applications <ArrowRight size={14} aria-hidden />
            </LinkButton>
          </Section>

          {events.length > 0 && (
            <Section title="Recent activity" className="border-t border-line">
              <ul className="flex flex-col gap-3">
                {events.map((e) => (
                  <li key={e.id} className="text-[0.88rem]">
                    <Link href={`/jobs/${e.job_id}`} className="hover:underline">
                      {e.title}
                    </Link>{" "}
                    {e.status && e.kind !== "document" ? <Badge tone={statusTone(e.status)}>{APPLICATION_STATUSES[e.status]}</Badge> : <span className="text-muted">· document created</span>}
                    <div className="text-[0.76rem] text-faint">{relativeDays(e.created_at)}</div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
