import { MapPin, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { fetchNowAction } from "@/app/actions/jobs";
import { advertExcerpt, jobHref, withJobList } from "@/lib/job-search";
import { documentCheck, type Job, type RankedJob } from "@/lib/jobs";
import { detectsRelocationSupport, needsMove, type JobLocation } from "@/lib/location";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatGBP, relativeDays } from "@/lib/text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { SelectJob } from "./bulk-select";
import { ActionForm, SubmitButton } from "./forms";
import { ClosingDate, DocumentBadges, statusTone } from "./job-meta";
import { TriageButtons } from "./triage";
import { Badge, LinkButton, ScoreChip } from "./ui";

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

export { ClosingDate, statusTone };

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

/** `bulk` adds a checkbox for bulk apply, or matching space on a recruiter call with no advert. */
export function JobRow({ job, place, from, bulk, advertQuery, outdated }: {
  job: RankedJob; place: JobLocation; from: string; bulk?: boolean; advertQuery?: string; outdated?: boolean;
}) {
  const excerpt = advertExcerpt(job.description, advertQuery);
  const { rankShift, cvMatch, deprioritised } = job;
  const salary = salaryLabel(job);
  const score = job.matchScore ?? job.screenScore ?? job.prescore;
  const workMode = REMOTE_LABEL[job.remote];
  return (
    <li className="group relative grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-2 p-3 hover:bg-accent-soft/35 has-checked:bg-accent-soft/60 last:rounded-b-[0.8rem] sm:gap-x-4 sm:px-5 sm:py-4">
      <div className="flex items-center gap-3 sm:row-span-2 sm:gap-4">
        {bulk && (job.hasVacancy ? <SelectJob id={job.id} title={job.title} /> : <span className="size-5" aria-hidden />)}
        {cvMatch ? (
          <div title="CV overlap" className="flex size-12 shrink-0 flex-col items-center justify-center rounded-[0.7rem] bg-accent-soft font-semibold leading-tight tabular-nums text-accent">
            <span className="sr-only">CV overlap </span>
            <span className="text-lg">{cvMatch.score}</span>
            <span aria-hidden className="text-[0.68rem]">CV</span>
          </div>
        ) : <ScoreChip score={score} estimated={job.matchScore === null && score !== null} />}
      </div>
      <div className="min-w-0 max-sm:col-span-2">
        <Link href={jobHref(job.id, from)} className="text-[1.05rem] font-semibold leading-snug tracking-[-0.01em] after:absolute after:inset-0 hover:text-accent hover:underline">
          <span className="max-sm:line-clamp-3">{job.title}</span>
        </Link>
        {job.company && <div className="mt-0.5 text-[0.92rem] text-ink-2">{job.company}</div>}
        {excerpt && <p className="mt-1 break-words text-sm text-muted">
          <span className="sr-only">Advert excerpt </span>
          {excerpt.before}<mark className="rounded-sm bg-accent-soft font-medium text-accent">{excerpt.term}</mark>{excerpt.after}
        </p>}
        {cvMatch && <div className="mt-1 break-words text-sm">
          {deprioritised ? <span className="text-muted">{deprioritised}</span>
            : cvMatch.hits.length ? <span className="font-medium text-accent">{cvMatch.hits.slice(0, 3).map(h => h.semanticEvidence ? `Similar duty · ${h.advert.length > 90 ? h.advert.slice(0, 90) + "…" : h.advert}` : h.transferEvidence ? `Transferable · ${h.term}` : h.term).join(" · ")}
              {cvMatch.hits.length > 3 && ` +${cvMatch.hits.length - 3} more`}</span>
            : <span className="text-muted">No shared terms in {job.descriptionTruncated ? "this excerpt" : "the advert"}</span>}
        </div>}
      </div>
      <div className="max-sm:col-start-3 max-sm:row-start-2 sm:row-span-2">
        <TriageButtons id={job.id} title={job.title} triage={job.triage} updatedAt={job.updatedAt} tracked={!!job.applicationStatus} />
      </div>
      <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.855rem] text-muted max-sm:col-start-1 max-sm:row-start-2 max-sm:self-center sm:col-span-1">
        {job.location && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{job.location}</span>}
        {workMode && !job.location?.toLowerCase().includes(workMode.toLowerCase()) && <span>{workMode}</span>}
        {cvMatch && score !== null && <span>{job.matchScore === null ? "Estimated fit" : "Assessed fit"} {Math.round(score)}</span>}
        {outdated && <Badge tone="warn" title="Open this job to reassess the current advert, CV and preferences">Check previous fit</Badge>}
        {job.matchError && <Badge tone="warn">Last assessment failed</Badge>}
        {salary && <span className="font-medium text-ink-2">{salary}</span>}
        <RelocationBadges place={place} description={job.description} />
        {job.applicationStatus && <Badge tone={statusTone(job.applicationStatus)}>{APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus]}</Badge>}
        <DocumentBadges requested={job.documentPolicy.requested} check={documentCheck(job.documentPolicy, job.documentWarning)} />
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
