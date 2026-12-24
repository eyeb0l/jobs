import { CalendarDays, MapPin, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { fetchNowAction } from "@/app/actions/jobs";
import { jobHref, withJobList } from "@/lib/job-search";
import type { Job } from "@/lib/jobs";
import { detectsRelocationSupport, needsMove, type JobLocation } from "@/lib/location";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatDate, formatGBP, relativeDays, ukDate } from "@/lib/text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { ActionForm, SubmitButton } from "./forms";
import { TriageButtons } from "./triage";
import { Badge, LinkButton, ScoreChip, cx } from "./ui";

export function salaryLabel(j: Pick<Job, "salaryMin" | "salaryMax" | "salaryText" | "salaryCurrency" | "salaryPeriod">): string | null {
  if (j.salaryText) return j.salaryText;
  if (!j.salaryMin && !j.salaryMax) return null;
  const gbp = !j.salaryCurrency || j.salaryCurrency === "GBP";
  const f = (n: number) => (gbp ? formatGBP(n) : `${j.salaryCurrency} ${Math.round(n).toLocaleString("en-GB")}`);
  const range = j.salaryMin && j.salaryMax && j.salaryMin !== j.salaryMax ? `${f(j.salaryMin)} – ${f(j.salaryMax)}` : f((j.salaryMin || j.salaryMax)!);
  const period = j.salaryPeriod && !/year|annum|annual/i.test(j.salaryPeriod) ? ` per ${j.salaryPeriod.replace(/ly$/, "")}` : "";
  return range + period;
}

export const REMOTE_LABEL: Record<string, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

export function statusTone(s: string | null) {
  if (!s) return "neutral" as const;
  if (s === "offer" || s === "accepted") return "good" as const;
  if (s === "interviewing" || s === "screening") return "accent" as const;
  if (s === "rejected" || s === "withdrawn" || s === "no_response") return "outline" as const;
  return "neutral" as const;
}

export function JobActions({ from }: { from: string }) {
  return (
    <>
      <LinkButton href={withJobList("/jobs/new", from)} className="max-sm:px-3"><Plus size={17} aria-hidden /> Add job</LinkButton>
      <ActionForm action={fetchNowAction} className="contents">
        <SubmitButton pendingText="Fetching…" className="max-sm:px-3"><RefreshCw size={16} aria-hidden /> Fetch new jobs</SubmitButton>
      </ActionForm>
    </>
  );
}

export function ClosingDate({ date }: { date: string }) {
  const closing = new Date(date);
  if (Number.isNaN(closing.getTime())) return null;
  const today = ukDate();
  const day = ukDate(closing);
  return (
    <span className={cx("inline-flex items-center gap-1", day <= today && "font-medium text-warn")}>
      <CalendarDays size={14} aria-hidden />
      {day === today ? "Closes today" : `${day < today ? "Closing date passed" : "Closes"} ${formatDate(date, { day: "numeric", month: "short" })}`}
    </span>
  );
}

/** Nothing for a job they could do from home, so the list stays quiet unless a move is involved. */
export function RelocationBadges({ place, description }: { place: JobLocation; description: string }) {
  if (!needsMove(place)) return null;
  return (
    <>
      {place.relocation === "target"
        ? <Badge tone="accent" title={place.target ? `In ${place.target}, one of your relocation places` : undefined}>Relocation · target</Badge>
        : <Badge title="Outside the area you can work in now">Relocation</Badge>}
      {detectsRelocationSupport(description) && <Badge tone="good" title="The advert mentions help with relocating">Relocation support</Badge>}
    </>
  );
}

export function JobRow({ job, place, rankShift, from }: { job: Job; place: JobLocation; rankShift?: number; from: string }) {
  const salary = salaryLabel(job);
  const score = job.matchScore ?? job.screenScore ?? job.prescore;
  const workMode = REMOTE_LABEL[job.remote];
  return (
    <li className="group relative grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-2 p-3 hover:bg-accent-soft/35 sm:gap-x-4 sm:px-5 sm:py-4">
      <div className="sm:row-span-2">
        <ScoreChip score={score} estimated={job.matchScore === null && score !== null} />
      </div>
      <div className="min-w-0 max-sm:col-span-2">
        <Link href={jobHref(job.id, from)} className="text-[1.05rem] font-semibold leading-snug tracking-[-0.01em] after:absolute after:inset-0 hover:text-accent hover:underline">
          <span className="max-sm:line-clamp-3">{job.title}</span>
        </Link>
        {job.company && <div className="mt-0.5 text-[0.92rem] text-ink-2">{job.company}</div>}
      </div>
      <div className="max-sm:col-start-3 max-sm:row-start-2 sm:row-span-2">
        <TriageButtons id={job.id} title={job.title} triage={job.triage} updatedAt={job.updatedAt} tracked={!!job.applicationStatus} />
      </div>
      <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.855rem] text-muted max-sm:col-start-1 max-sm:row-start-2 max-sm:self-center sm:col-span-1">
        {job.location && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{job.location}</span>}
        {workMode && !job.location?.toLowerCase().includes(workMode.toLowerCase()) && <span>{workMode}</span>}
        {salary && <span className="font-medium text-ink-2">{salary}</span>}
        <RelocationBadges place={place} description={job.description} />
        {job.applicationStatus && <Badge tone={statusTone(job.applicationStatus)}>{APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus]}</Badge>}
        {job.coverLetterRequested && <Badge tone="warn">Cover letter requested</Badge>}
        {job.triage === "dismissed" && <Badge>Dismissed</Badge>}
        {job.closingDate && <ClosingDate date={job.closingDate} />}
        {!!rankShift && <span className="text-accent">Adaptive {rankShift > 0 ? "+" : ""}{rankShift.toFixed(1)} pts</span>}
        <span className="text-[0.8rem] text-faint sm:ml-auto">
          {SOURCE_LABELS[job.source] ?? job.source} · {relativeDays(job.postedAt ?? job.createdAt)}
        </span>
      </div>
    </li>
  );
}
