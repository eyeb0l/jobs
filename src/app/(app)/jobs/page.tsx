import { ChevronDown, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { BatchAssessment } from "@/components/batch-assessment";
import { AdaptiveSummary } from "@/components/adaptive-evidence";
import { BulkBar, SelectPage } from "@/components/bulk-select";
import { SubmitButton } from "@/components/forms";
import { FetchStatus } from "@/components/fetch-status";
import { JobActions, JobRow } from "@/components/job-bits";
import { Pages } from "@/components/pages";
import { SavedSearches } from "@/components/saved-searches";
import { Tabs } from "@/components/tabs";
import { TriageList } from "@/components/triage";
import { EmptyState, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { requireAuth } from "@/lib/auth";
import { bulkBlocker } from "@/lib/bulk-apply";
import { MAX_BULK_JOBS } from "@/lib/bulk-pack";
import { duplicateGroups } from "@/lib/duplicate-review";
import {
  ADDED, ASSESSMENTS, DEADLINES, JOBS_PER_PAGE, MAX_COMPARISON, SORT_LABELS, TRACKING, VIEW_LABELS,
  jobSearch, jobsHref, searchFilter, withJobList, type JobSearch, type SearchParams,
} from "@/lib/job-search";
import { LOCATION_FILTERS, countJobs, jobCounts, jobPlacer, listJobs } from "@/lib/jobs";
import { adaptiveEvidence } from "@/lib/matching/adaptive";
import { outdatedAssessments } from "@/lib/matching/assess";
import { assessmentLimit, canBatchAssess } from "@/lib/matching/assessment-batch";
import { discoveryMatcher } from "@/lib/matching/transfer";
import { getCv, getProfile } from "@/lib/profile";
import { getConfig } from "@/lib/settings";
import { SOURCE_LABELS, lastRun } from "@/lib/sources";
import { relativeDays } from "@/lib/text";
import { relocationMode } from "@/lib/types";

export const metadata = { title: "Jobs" };

function MoreFilters({ search }: { search: JobSearch }) {
  const { added, closing, assessment, tracking, inAdvert } = search;
  const active = [
    closing && DEADLINES[closing], added && ADDED[added], tracking && TRACKING[tracking],
    assessment && ASSESSMENTS[assessment], inAdvert && "Include advert text",
  ].filter(Boolean);
  return (
    <details className="group min-w-0 open:basis-full">
      <summary className="flex min-h-10 w-fit flex-wrap items-center gap-x-2 py-2 text-sm font-medium text-accent hover:underline">
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal size={15} aria-hidden /> More filters
          <ChevronDown size={15} className="group-open:rotate-180" aria-hidden />
        </span>
        {active.length > 0 && <span className="font-normal text-ink-2 group-open:hidden">{active.join(" · ")}</span>}
      </summary>
      <div className="panel mb-2 grid grid-cols-1 items-center gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select name="closing" defaultValue={closing ?? ""} aria-label="Closing date">
          <option value="">Any closing date</option>
          {Object.entries(DEADLINES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select name="added" defaultValue={added ?? ""} aria-label="Date added">
          <option value="">Added any time</option>
          {Object.entries(ADDED).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select name="tracking" defaultValue={tracking ?? ""} aria-label="Application tracking">
          <option value="">Any tracking status</option>
          {Object.entries(TRACKING).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select name="assessment" defaultValue={assessment ?? ""} aria-label="Fit assessment">
          <option value="">Any assessment</option>
          {Object.entries(ASSESSMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <label className="flex min-h-9 items-center gap-2 text-sm sm:col-span-full">
          <input type="checkbox" name="advert" value="1" defaultChecked={inAdvert} /> Search advert text too
        </label>
        <SubmitButton className="sm:hidden">Update results</SubmitButton>
      </div>
    </details>
  );
}

function Filters({ search }: { search: JobSearch }) {
  const { view, q, location, minScore, source, sort } = search;
  const scores = [50, 70, 85];
  if (minScore && !scores.includes(minScore)) scores.push(minScore);
  return (
    <div className="mt-4 flex flex-wrap items-start gap-x-5 gap-y-1">
      <Form key={jobsHref(search)} role="search" action="/jobs" className="contents">
        <div className="grid w-full grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:grid-cols-[1fr_10.5rem_11rem_7.5rem_10rem_auto]">
          <input type="hidden" name="view" value={view} />
          <div className="relative col-span-full lg:col-span-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" aria-hidden />
            <Input type="search" name="q" defaultValue={q} maxLength={200} placeholder={search.inAdvert ? "Title, company, location or advert" : "Title, company or location"} aria-label="Search jobs" className="pl-10" />
          </div>
          <Select name="location" defaultValue={location ?? ""} aria-label="Location">
            <option value="">All locations</option>
            {Object.entries(LOCATION_FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select name="source" defaultValue={source} aria-label="Source">
            <option value="">All sources</option>
            {source && !Object.hasOwn(SOURCE_LABELS, source) && <option value={source}>{source}</option>}
            {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          {/* On a phone these three share a row, so the results stay in view above the navigation bar. */}
          <div className="col-span-full grid grid-cols-[6rem_1fr_auto] gap-2 max-[365px]:grid-cols-[1fr_1.5fr] md:contents">
            <Select name="min" defaultValue={minScore ?? ""} aria-label="Minimum fit">
              <option value="">Any fit</option>
              {scores.map(score => <option key={score} value={score}>{score}+ fit</option>)}
            </Select>
            <Select name="sort" defaultValue={sort} aria-label="Sort">
              {Object.entries(SORT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
            <SubmitButton variant="secondary" className="max-[365px]:col-span-full max-sm:px-3 md:min-w-24">Apply</SubmitButton>
          </div>
        </div>
        <MoreFilters search={search} />
      </Form>
      <SavedSearches key={`saved-${jobsHref(search)}`} search={search} />
    </div>
  );
}

const empty = {
  new: ["Nothing new to review", "Fetch from your sources or add a job you’ve found elsewhere."],
  saved: ["No saved jobs yet", "Use the bookmark beside a job to keep it here for later."],
  dismissed: ["No dismissed jobs", "Jobs you dismiss will appear here. You can restore them at any time."],
  all: ["No jobs yet", "Fetch from your sources or add an advert to get started."],
};

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAuth();
  const config = getConfig();
  const requested = jobSearch(await searchParams, config.search.cvDiscovery);
  const { view, sort } = requested;
  const filter = searchFilter(requested);
  const evidence = sort === "adaptive" || sort === "cv" ? adaptiveEvidence(sort) : undefined;
  const counts = jobCounts();
  const filtered = !!(filter.q || filter.location || filter.source || filter.minScore || filter.closing || filter.added || filter.tracking || filter.assessment || filter.inAdvert);
  const total = filtered ? countJobs(filter) : counts[view];
  const pages = Math.max(1, Math.ceil(total / JOBS_PER_PAGE));
  const page = Math.min(pages, requested.page);
  const search = { ...requested, page };
  const offset = (page - 1) * JOBS_PER_PAGE;
  const jobs = listJobs({ ...filter, offset, limit: JOBS_PER_PAGE }, evidence);
  const duplicates = duplicateGroups().length;
  const outdated = outdatedAssessments(jobs);
  const placeOf = jobPlacer();
  const selectable = jobs.filter(job => job.hasVacancy).map(job => job.id);
  const last = lastRun();
  const canScore = aiAvailable("job_match");
  const clear = jobsHref({ view, sort, cvDefault: search.cvDefault });
  const stayingLocal = filter.location === "relocation" && relocationMode(getProfile()) === "no";
  const [title, description] = empty[view];

  return (
    <div className="pb-[calc(4rem+var(--bulk-bar,0px))]">
      <PageHeader
        title="Jobs"
        description={last
          ? `Last checked ${relativeDays(last.started_at)}${last.summary ? ` with ${last.summary.added} new` : ""}.`
          : undefined}
        actions={<JobActions from={jobsHref(search)} />}
      />
      <FetchStatus last={last} />

      <div className="mt-6">
        <Tabs active={view} items={(Object.keys(VIEW_LABELS) as JobSearch["view"][]).map(key => ({
          key, label: VIEW_LABELS[key], href: jobsHref({ ...search, view: key, page: 1 }), count: counts[key],
        }))} />
      </div>
      <Filters search={search} />
      {evidence && (sort === "cv" && !discoveryMatcher(getCv().cv).ready
        ? <p className="mt-4 text-sm">Add skills or experience to <Link href="/profile" className="text-accent underline">your CV</Link> to rank these jobs. Showing newest first.</p>
        : <AdaptiveSummary evidence={evidence} cv={sort === "cv"} discovery={search.cvDefault} />)}

      <div className="my-2 flex flex-wrap items-center justify-between gap-x-3 text-sm sm:my-3 sm:justify-start sm:gap-x-6">
        <div className="flex flex-wrap items-center gap-x-3 sm:mr-auto">
          <p role="status" className="font-medium tabular-nums text-ink-2">
            {pages > 1 && `${offset + 1}${jobs.length === 1 ? "" : `–${offset + jobs.length}`} of `}{total.toLocaleString("en-GB")} {total === 1 ? "job" : "jobs"}
          </p>
          {filtered && total > 0 && <Link href={clear} className="flex min-h-10 items-center gap-1 text-accent hover:underline"><X size={14} /> Clear filters</Link>}
        </div>
        {view === "new" && counts.hidden > 0 && (
          <Link href="/profile?tab=preferences#excludeTitles" className="inline-flex min-h-10 items-center font-medium text-accent hover:underline">
            {counts.hidden.toLocaleString("en-GB")} hidden by job title
          </Link>
        )}
        <Link href="/jobs/bulk" className="inline-flex min-h-10 items-center font-medium text-accent hover:underline">Bulk packs</Link>
        <Link href="/jobs/skipped" aria-label="Review skipped vacancies" className="inline-flex min-h-10 items-center font-medium text-accent hover:underline">
          <span className="sm:hidden">Skipped vacancies</span><span className="hidden sm:inline">Review skipped vacancies</span>
        </Link>
        {duplicates > 0 && (
          <Link href="/jobs/duplicates" aria-label={`Review possible duplicates (${duplicates})`} className="inline-flex min-h-10 items-center font-medium text-accent hover:underline">
            <span className="sm:hidden">Duplicates ({duplicates})</span><span className="hidden sm:inline">Review possible duplicates ({duplicates})</span>
          </Link>
        )}
        {canScore && <BatchAssessment key={jobsHref(requested)} ids={jobs.filter(canBatchAssess).map(job => job.id)}
          total={counts.unscored} limit={assessmentLimit(config.ai.maxAutoScorePerRun)} />}
      </div>

      <TriageList key={jobsHref(requested)} empty={!jobs.length}>
        {jobs.length ? (
          <div className="panel">
            {selectable.length > 0 && <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-line px-3 py-1 sm:px-5">
              <SelectPage jobs={selectable} />
              <span className="text-xs text-muted max-sm:hidden">Select 2–{MAX_COMPARISON} jobs to compare or up to {MAX_BULK_JOBS} for a CV pack</span>
            </div>}
            <ul className="divide-y divide-line">
              {jobs.map(job => (
                <JobRow key={job.id} job={job} outdated={outdated.has(job.id)} place={placeOf(job)} from={jobsHref(search)} bulk={selectable.length > 0}
                  advertQuery={search.inAdvert ? search.q : undefined} />
              ))}
            </ul>
          </div>
        ) : filtered ? (
          <EmptyState title="No jobs match these filters" description={stayingLocal
            ? "Jobs that would mean moving are skipped while your profile says you’re staying local."
            : `Try a different search or clear the filters in “${VIEW_LABELS[view]}”.`}
            action={<>
              <LinkButton href={clear}>Clear filters</LinkButton>
              {stayingLocal && <LinkButton href="/profile?tab=preferences#relocation" variant="ghost">Change relocation preferences</LinkButton>}
            </>} />
        ) : (
          <EmptyState title={title} description={description} action={
            view === "saved" || view === "dismissed" ? <LinkButton href="/jobs">Browse jobs</LinkButton> :
            <LinkButton href={withJobList("/jobs/new", jobsHref(search))}><Plus size={16} aria-hidden /> Add job</LinkButton>
          } />
        )}
      </TriageList>
      <Pages label="Job pages" page={page} pages={pages} href={page => jobsHref({ ...search, page })} />
      <BulkBar from={jobsHref(search)} blocker={bulkBlocker()} pageIds={jobs.map(job => job.id)} />
    </div>
  );
}
