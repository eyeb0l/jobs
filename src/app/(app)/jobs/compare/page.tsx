import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ClosingDate, REMOTE_LABEL, RelocationBadges, salaryLabel } from "@/components/job-bits";
import { JobComparison } from "@/components/job-comparison";
import { Badge, EmptyState, Notice, PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/auth";
import { comparison, comparisonHref, jobHref, type SearchParams } from "@/lib/job-search";
import { getJob, jobPlacer, type Job } from "@/lib/jobs";
import { outdatedAssessments } from "@/lib/matching/assess";
import { discoveryMatcher } from "@/lib/matching/transfer";
import { getCv } from "@/lib/profile";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";

export const metadata = { title: "Compare jobs" };

function instructions(job: Job) {
  if (job.documentWarning) return <span className="text-warn">{job.documentWarning}</span>;
  if (job.documentPolicy.letterRefused) return "No cover letter accepted";
  if (job.documentPolicy.requested) return "Cover letter or statement requested";
  return "Check the original advert";
}

export default async function ComparePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAuth();
  const { ids, from } = comparison(await searchParams);
  const jobs = ids.map(getJob).filter(job => job !== null).filter(job => job.hasVacancy);
  const back = (
    <Link href={from} className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
      <ArrowLeft size={16} aria-hidden /> Back to results
    </Link>
  );
  if (jobs.length < 2) {
    return <>{back}<EmptyState title="Choose jobs to compare" description="Select two to four different vacancies in Jobs. A job you chose may have been removed." /></>;
  }
  const here = comparisonHref(ids, from);
  const place = jobPlacer();
  const matcher = discoveryMatcher(getCv().cv);
  const outdated = outdatedAssessments(jobs);
  const forJobs = (render: (job: typeof jobs[number]) => ReactNode) =>
    jobs.map(job => <Fragment key={job.id}>{render(job)}</Fragment>);
  const columns = jobs.map(({ id, title, company }) => ({ id, title, company, href: jobHref(id, here) }));
  return (
    <div className="pb-12">
      {back}
      <PageHeader title="Compare jobs" description="CV matches use your current CV locally. Fit scores come from previous checks. Comparing jobs uses no AI credits." />
      {jobs.length < ids.length && <Notice tone="warn" className="mt-4">One or more selected vacancies are no longer available.</Notice>}
      <JobComparison key={jobs.map(j => j.id).join(",")} jobs={columns} rows={[
        { label: "Closing date", cells: forJobs(j => j.closingDate
          ? <ClosingDate date={j.closingDate} />
          : "No date recorded") },
        { label: "Pay and contract", cells: forJobs(j => <>
          <div className="font-medium">{salaryLabel(j) ?? "Pay not stated"}</div>
          {j.contractType && <span className="text-muted">{j.contractType}</span>}
        </>) },
        { label: "Location and working pattern", cells: forJobs(j => <>
          <div>{[j.location, REMOTE_LABEL[j.remote]].filter(Boolean).join(" · ") || "Not stated"}</div>
          <RelocationBadges place={place(j)} description={j.description} />
        </>) },
        { label: "Application", cells: forJobs(j => <>
          {j.applicationStatus ? APPLICATION_STATUSES[j.applicationStatus as ApplicationStatus] : "Untracked"}
          {j.triage === "dismissed" && <span className="ml-1"><Badge>Dismissed</Badge></span>}
          <p className="mt-1 text-muted">{instructions(j)}</p>
        </>) },
        { label: "CV match", cells: forJobs(j => {
          if (!matcher.ready) return "Add skills or experience to your CV to compare";
          const { hits, score } = matcher.match(j.description);
          return <>
            <span className="font-semibold tabular-nums text-accent">{score} / 100</span>
            {hits.length ? <ul className="mt-1 space-y-1 text-muted">
              {hits.slice(0, 3).map((hit, i) => <li key={i}>{hit.semanticEvidence ? "Similar duty · " : hit.transferEvidence ? "Transferable · " : ""}
                {hit.semanticEvidence ? hit.advert.slice(0, 140) + (hit.advert.length > 140 ? "…" : "") : hit.term}</li>)}
            </ul> : <p className="mt-1 text-muted">No matching evidence found</p>}
          </>;
        }) },
        { label: "Fit assessment", cells: forJobs(j => <>
          {j.matchScore !== null ? <span className="font-semibold tabular-nums">{j.matchScore} / 100</span>
            : j.screenScore !== null ? `Quick screen · ${j.screenScore} / 100` : "Not assessed"}
          {outdated.has(j.id) ? <p className="mt-1 text-warn">Assessment may be out of date</p>
            : j.match && <p className="mt-1 text-muted">{j.match.headline}</p>}
          {j.matchError && <p className="mt-1 text-warn">Last assessment failed</p>}
        </>) },
        { label: "Requirements to check", cells: forJobs(j => {
          const m = j.match;
          if (!m || outdated.has(j.id)) return "No current assessment";
          const essentials = m.gaps.filter(g => g.importance === "essential").map(g => g.requirement);
          const checks = [...new Set([...m.hardBlockers, ...essentials])];
          return checks.length ? <ul className="list-disc space-y-1 pl-4">
            {checks.slice(0, 4).map(item => <li key={item}>{item}</li>)}
            {checks.length > 4 && <li>{checks.length - 4} more on the job page</li>}
          </ul> : "No essential gaps flagged";
        }) },
      ]} />
    </div>
  );
}
