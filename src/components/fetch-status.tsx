import Link from "next/link";
import { SOURCE_LABELS, lastRun, recentRuns, type RunSummary, type SourceSummary } from "@/lib/sources";
import { aiFailures, fetchProblems, sourceState } from "@/lib/sources/health";
import { formatDate } from "@/lib/text";
import { Badge, Notice, Section } from "./ui";

type FetchRun = NonNullable<ReturnType<typeof lastRun>>;

function outcome(run: FetchRun) {
  if (run.status === "running") return { label: "Running", tone: "accent", problem: "" } as const;
  if (run.status === "interrupted") return { label: "Interrupted", tone: "bad", problem: "The fetch was interrupted" } as const;
  if (run.status !== "ok" || !run.summary) return { label: "Failed", tone: "bad", problem: "The fetch failed" } as const;
  const problem = fetchProblems(run.summary);
  if (problem) return { label: "Needs attention", tone: "warn", problem } as const;
  if (run.summary.sources.every(s => s.skipped)) return { label: "Deferred", tone: "neutral", problem } as const;
  return { label: "Complete", tone: "good", problem } as const;
}

export function FetchStatus({ last }: { last: ReturnType<typeof lastRun> }) {
  if (!last) return null;
  const { problem } = outcome(last);
  if (!problem) return null;
  return (
    <Notice tone="warn" className="mt-4">
      <strong className="font-semibold">Last fetch</strong> · {problem}.{" "}
      <Link href="/settings?tab=sources#fetches" className="font-medium underline">View fetch details</Link>
    </Notice>
  );
}

function sourceNote(s: SourceSummary) {
  switch (sourceState(s)) {
    case "credentials":
      return s.source === "adzuna"
        ? <>skipped. Check the <a className="underline" href="#uk">Adzuna app ID</a> and <a className="underline" href="#board-keys">app key</a>.</>
        : <>skipped. <a className="underline" href="#board-keys">Add the Reed API key</a>.</>;
    case "keywords": return <>skipped. <a className="underline" href="#search">Choose search terms</a>.</>;
    case "boards": return <>skipped. <a className="underline" href="#company">Add company boards</a>.</>;
    case "interval": return <>checked within the last 6 hours. Waiting for the next allowed check.</>;
    case "skipped": return <>skipped. <a className="underline" href="#search">Check search settings</a>.</>;
    case "failed": case "partial": {
      const problem = s.error || s.warning || "";
      if (s.failedBoards) return <>{s.failedBoards} company {s.failedBoards === 1 ? "board" : "boards"} unavailable. <a className="underline" href="#company">Check board names</a>.</>;
      if (/\bHTTP 429\b/.test(problem)) return <>Rate limit reached. Try again later.</>;
      if ((s.source === "reed" || s.source === "adzuna") && /\bHTTP (401|403)\b/.test(problem)) {
        return <>Access denied. <a className="underline" href="#board-keys">Check board keys</a>.</>;
      }
      return <>{s.error ? "Couldn’t read this source." : "Some results were unavailable."} Try again later.</>;
    }
  }
}

function sourceCounts(s: SourceSummary) {
  return [
    `${s.fetched} found`, `${s.added} new`, s.duplicates && `${s.duplicates} already seen`,
    s.outOfArea && `${s.outOfArea} outside your area`, s.irrelevant && `${s.irrelevant} not relevant`,
    s.belowMinimum && `${s.belowMinimum} below minimum pay`, s.closed && `${s.closed} closed`,
    s.excluded && `${s.excluded} excluded`, s.tooOld && `${s.tooOld} too old`,
  ].filter(Boolean).join(", ");
}

function AiProblems({ summary }: { summary: RunSummary }) {
  const { screens, assessments } = aiFailures(summary);
  const issues = [
    summary.screenKeyMissing && "No OpenAI key for screening",
    summary.scoreKeyMissing && "No key for automatic assessment",
    screens && `${screens} ${screens === 1 ? "screening" : "screenings"} failed`,
    assessments && `${assessments} ${assessments === 1 ? "assessment" : "assessments"} failed`,
  ].filter(Boolean);
  if (!issues.length) return null;
  const errors = [...summary.screenErrors ?? [], ...summary.scoreErrors ?? []];
  const budget = errors.some(e => /^Monthly AI budget/.test(e));
  const keys = summary.screenKeyMissing || summary.scoreKeyMissing || errors.some(e => /API key/i.test(e));
  return (
    <p className="mt-2 text-sm text-warn">
      {issues.join(" · ")}.{" "}
      {keys && <Link className="underline" href="/settings?tab=ai#keys">Check AI keys</Link>}
      {keys && budget && " · "}
      {budget && <>Monthly budget reached. <Link className="underline" href="/settings?tab=ai#spend">Review spending</Link></>}
      {!keys && !budget && <Link className="underline" href="/settings?tab=ai#models">Check AI settings</Link>}
    </p>
  );
}

export function RecentFetches() {
  const runs = recentRuns(6);
  return (
    <Section id="fetches" title="Recent fetches" className="border-t border-line">
      {!runs.length && <p className="text-sm text-muted">No fetches yet.</p>}
      <ul className="divide-y divide-line text-sm">
        {runs.map(run => {
          const { summary } = run;
          const { label, tone } = outcome(run);
          return (
            <li key={run.id} className="py-4 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{formatDate(run.started_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                <Badge tone={tone}>{label}</Badge>
                <span className="text-muted">{run.trigger === "schedule" ? "Scheduled" : "Manual"}</span>
                {summary?.cvDiscovery && <Badge tone="accent">{summary.broadDiscovery ? "All vacancies" : "CV discovery"}</Badge>}
                {summary && <span className="text-muted">{summary.added} added · {summary.screened ?? 0} screened · {summary.scored} assessed</span>}
              </div>
              {tone === "bad" && <p className="mt-2 text-bad">This fetch didn’t finish. <Link className="underline" href="/jobs">Go to Jobs</Link> to try again.</p>}
              {summary && (
                <>
                  <AiProblems summary={summary} />
                  {!summary.sources.length && <p className="mt-2 text-warn">No sources to check. <a className="underline" href="#search">Review job sources</a>.</p>}
                  <ul className="mt-2 grid gap-1.5 text-muted">
                    {summary.sources.map(s => (
                      <li key={s.source}>
                        <span className="font-medium text-ink-2">{Object.hasOwn(SOURCE_LABELS, s.source) ? SOURCE_LABELS[s.source] : "Job source"}</span>:{" "}
                        {!s.skipped && !s.error && sourceCounts(s)}
                        {s.warning && " · "}
                        <span className={s.error || s.warning || (s.skipped && sourceState(s) !== "interval") ? "text-warn" : undefined}>{sourceNote(s)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
