import { Plus } from "lucide-react";
import { assessBatchAction, fetchNowAction } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/forms";
import { AdaptiveSummary } from "@/components/adaptive-evidence";
import { JobRow } from "@/components/job-bits";
import { Tabs } from "@/components/tabs";
import { EmptyState, Input, LinkButton, PageHeader, Select, buttonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { jobCounts, listJobs } from "@/lib/jobs";
import { adaptiveEvidence } from "@/lib/matching/adaptive";
import { SOURCE_LABELS, lastRun } from "@/lib/sources";
import { relativeDays } from "@/lib/text";

export const metadata = { title: "Jobs" };

type SP = { view?: string; q?: string; source?: string; min?: string; sort?: string };

export default async function JobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const view = (["new", "saved", "dismissed", "all"].includes(sp.view ?? "") ? sp.view : "new") as "new" | "saved" | "dismissed" | "all";
  const evidence = sp.sort === "adaptive" ? adaptiveEvidence() : undefined;
  const jobs = listJobs({ view, q: sp.q, source: sp.source, minScore: sp.min ? Number(sp.min) : undefined, sort: sp.sort === "recent" ? "recent" : "score" }, evidence);
  const counts = jobCounts();
  const last = lastRun();
  const canScore = aiAvailable("job_match");
  const qs = (v: string) => {
    const p = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.source ? { source: sp.source } : {}), ...(sp.min ? { min: sp.min } : {}), ...(sp.sort ? { sort: sp.sort } : {}), view: v });
    return `/jobs?${p}`;
  };

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow={`${counts.new} to review`}
        title="Jobs"
        description={
          last
            ? `Last checked ${relativeDays(last.started_at)}${last.summary ? ` · ${last.summary.added} new` : ""}${last.status === "error" ? " · failed" : ""}.`
            : "Pull in listings from your sources, or add one you found elsewhere."
        }
        actions={
          <>
            <LinkButton href="/jobs/skipped" variant="ghost">Review skipped vacancies</LinkButton>
            <LinkButton href="/jobs/new" variant="secondary">
              <Plus size={16} aria-hidden /> Add job
            </LinkButton>
            <ActionForm action={fetchNowAction} className="contents">
              <SubmitButton pendingText="Fetching…">Fetch new jobs</SubmitButton>
            </ActionForm>
          </>
        }
      />

      <div className="mt-6">
        <Tabs
          active={view}
          items={[
            { key: "new", label: "To review", href: qs("new"), count: counts.new },
            { key: "saved", label: "Saved", href: qs("saved"), count: counts.saved },
            { key: "dismissed", label: "Dismissed", href: qs("dismissed"), count: counts.dismissed },
            { key: "all", label: "All", href: qs("all"), count: counts.all },
          ]}
        />
      </div>

      <form className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" action="/jobs">
        <input type="hidden" name="view" value={view} />
        <Input name="q" defaultValue={sp.q} placeholder="Search title, company, location" aria-label="Search jobs" className="col-span-2 sm:w-72" />
        <Select name="min" defaultValue={sp.min ?? ""} aria-label="Minimum fit" className="sm:w-40">
          <option value="">Any fit</option>
          <option value="50">50+ fit</option>
          <option value="70">70+ fit</option>
          <option value="85">85+ fit</option>
        </Select>
        <Select name="source" defaultValue={sp.source ?? ""} aria-label="Source" className="sm:w-40">
          <option value="">All sources</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select name="sort" defaultValue={sp.sort ?? "score"} aria-label="Sort" className="sm:w-36">
          <option value="score">Best fit</option>
          <option value="adaptive">Adaptive fit</option>
          <option value="recent">Newest</option>
        </Select>
        <button className={buttonClass("secondary")}>Apply</button>
      </form>

      {evidence && <AdaptiveSummary evidence={evidence} />}

      {canScore && counts.unscored > 0 && (
        <ActionForm action={assessBatchAction} className="mt-4 flex flex-wrap items-center gap-3 text-[0.88rem] text-muted">
          <span>{counts.unscored} job{counts.unscored === 1 ? " hasn't" : "s haven't"} had a full AI assessment yet (scores marked “est” are keyword or quick-screen estimates).</span>
          <SubmitButton variant="ghost" size="sm" pendingText="Assessing…">
            Assess now
          </SubmitButton>
        </ActionForm>
      )}

      <div className="mt-4">
        {jobs.length ? (
          <ul>
            {jobs.map((j) => (
              <JobRow key={j.id} job={j} rankShift={j.rankShift} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title={view === "new" ? "Nothing new to review" : view === "saved" ? "No saved jobs yet" : "No jobs here"}
            description={
              view === "new"
                ? "Fetch from your sources, or add a job you found elsewhere. Make sure your target roles are set on your profile."
                : "Save jobs you're interested in to keep them here."
            }
            action={
              <LinkButton href="/jobs/new" variant="secondary">
                <Plus size={16} aria-hidden /> Add job
              </LinkButton>
            }
          />
        )}
      </div>
    </div>
  );
}
