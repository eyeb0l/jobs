import "server-only";
import { aiAvailable, decisionsAvailable } from "../ai/client";
import { newId } from "../crypto";
import { all, get, now, run } from "../db";
import { broadCandidates, findDuplicate, insertJob, stillPending, unscoredCandidates, unscreenedCandidates } from "../jobs";
import { assessLocation } from "../location";
import { assessmentBatch, assessMany } from "../matching/assess";
import { belowSalary } from "../matching/salary";
import { dateInput, ukDate } from "../text";
import { discoveryMatcher } from "../matching/transfer";
import { keywordExclusion, prescore, titleExcluded } from "../matching/heuristic";
import { screenMany } from "../matching/screen";
import { getCv, getProfile } from "../profile";
import { getConfig, getMeta, getSecret, setMeta } from "../settings";
import type { NormalisedJob } from "../types";
import { fetchAshby, fetchGreenhouse, fetchLever } from "./ats";
import { cvTerms } from "./cv-terms";
import { SKIP } from "./health";
import { fetchHscni, fetchJobApplyNI, fetchNics } from "./ni";
import { boardPlan } from "./plan";
import { himalayasPages, fetchRemotive } from "./remote";
import { fetchAdzuna, fetchReed } from "./uk";

export const SOURCE_LABELS: Record<string, string> = {
  recruiter: "Recruiter introduction",
  jobapplyni: "JobApplyNI",
  nics: "Northern Ireland Civil Service",
  hscni: "HSCNI Jobs",
  adzuna: "Adzuna",
  reed: "Reed",
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  remotive: "Remotive",
  himalayas: "Himalayas",
  manual: "Added by you",
};

/** Sources that search by keyword server-side; others return broad feeds we filter for relevance. */
const TARGETED = new Set(["adzuna", "reed", "jobapplyni"]);

export interface SourceSummary {
  source: string;
  fetched: number;
  added: number;
  duplicates: number;
  outOfArea: number;
  belowMinimum?: number;
  closed?: number;
  irrelevant: number;
  excluded: number;
  tooOld: number;
  error?: string;
  warning?: string;
  skipped?: string;
  failedBoards?: number;
}

export interface RunSummary {
  sources: SourceSummary[];
  added: number;
  /** Jobs given a quick screen with the Decisions endpoint (0 when screening is off). */
  screened?: number;
  screenFailed?: number;
  screenErrors?: string[];
  screenKeyMissing?: boolean;
  scored: number;
  scoreFailed: number;
  scoreErrors: string[];
  scoreKeyMissing?: boolean;
  keywords: string[];
  cvDiscovery?: boolean;
  broadDiscovery?: boolean;
}

export function searchKeywords(config = getConfig(), profile = getProfile(), cv = getCv().cv): string[] {
  if (config.search.cvDiscovery) {
    if (config.search.broadDiscovery) return [];
    const terms = new Map(cvTerms(cv).map(({ id, term }) => [id, term]));
    return config.search.cvTermIds.flatMap(id => terms.get(id) ?? []);
  }
  const kws = config.search.keywords.length
    ? config.search.keywords
    : profile.targetTitles.length
      ? profile.targetTitles
      : [cv.headline, cv.experience[0]?.title].filter((s): s is string => !!s && !!s.trim());
  return [...new Set(kws.map((k) => k.trim()).filter(Boolean))].slice(0, 6);
}

export const fetchRunning = () => assessmentBatch.owner === "fetch";

export function fetchBlocker() {
  if (fetchRunning()) return "A fetch is already running.";
  return assessmentBatch.owner === "review" ? "An assessment batch is running. Wait for it to finish before fetching." : null;
}

export async function runFetch(trigger: "manual" | "schedule"): Promise<RunSummary> {
  const problem = fetchBlocker();
  if (problem) throw new Error(problem);
  const runId = newId();
  run("INSERT INTO fetch_runs (id, trigger, started_at, status) VALUES (?, ?, ?, 'running')", runId, trigger, now());
  assessmentBatch.owner = "fetch";
  try {
    const summary = await doFetch();
    run(
      "UPDATE fetch_runs SET finished_at = ?, status = 'ok', summary = ? WHERE id = ?",
      now(),
      JSON.stringify(summary),
      runId,
    );
    setMeta("last_fetch_ok", now());
    return summary;
  } catch (err) {
    run("UPDATE fetch_runs SET finished_at = ?, status = 'error', error = ? WHERE id = ?", now(), String(err), runId);
    throw err;
  } finally {
    assessmentBatch.owner = null;
  }
}

async function doFetch(): Promise<RunSummary> {
  const config = getConfig();
  const profile = getProfile();
  const { cv } = getCv();
  const keywords = searchKeywords(config, profile, cv);
  const matcher = config.search.cvDiscovery ? discoveryMatcher(cv) : null;
  const s = config.sources;
  const search = config.search;
  const broad = search.cvDiscovery && search.broadDiscovery;
  type Batch = { jobs: NormalisedJob[]; duplicates: number; warning?: string; error?: string; failedBoards?: number };
  const tasks: { source: string; run: () => Promise<NormalisedJob[] | Batch>; skip?: string }[] = [];

  // One fetch can take several minutes. Re-resolve consent before sending
  // each CV term, including repeated requests for relocation places.
  function termGuard(board: "jobapplyni" | "adzuna" | "reed" | "himalayas") {
    if (!search.cvDiscovery || broad) return;
    return (term: string) => {
      const current = getConfig();
      return current.search.cvDiscovery && current.sources[board].enabled &&
        (board !== "himalayas" || current.search.includeRemote) && searchKeywords(current).includes(term);
    };
  }
  const known = (source: string) => (id: string) =>
    !!get("SELECT 1 FROM jobs WHERE dedupe_key = ?", `${source}:${id}`);
  if (s.jobapplyni.enabled) {
    tasks.push({
      source: "jobapplyni",
      skip: !broad && !keywords.length ? SKIP.keywords : undefined,
      run: () => {
        // A cross-post keeps its JobApplyNI URL but uses the Civil Service dedupe key.
        const saved = new Set(all<{ url: string }>(
          "SELECT url FROM jobs WHERE source = 'jobapplyni' AND dedupe_key LIKE 'nics:%'",
        ).map((row) => row.url));
        const byId = known("jobapplyni");
        const byCompetition = known("nics");
        return fetchJobApplyNI(keywords, (id, url, ref) => byId(id) || saved.has(url) || (!!ref && byCompetition(ref)), broad, termGuard("jobapplyni"));
      },
    });
  }
  if (s.nics.enabled) tasks.push({ source: "nics", run: () => fetchNics(known("nics")) });
  if (s.hscni.enabled) tasks.push({ source: "hscni", run: fetchHscni });

  const { searches } = boardPlan(keywords, search, profile);
  if (s.adzuna.enabled) {
    const appKey = getSecret("adzuna_app_key");
    tasks.push({
      source: "adzuna",
      skip: !s.adzuna.appId || !appKey ? SKIP.adzuna : !broad && !keywords.length ? SKIP.keywords : undefined,
      run: () => fetchAdzuna({ appId: s.adzuna.appId, appKey: appKey!, searches, radiusMiles: search.radiusMiles, maxAgeDays: search.maxAgeDays, broad, allowTerm: termGuard("adzuna") }),
    });
  }
  if (s.reed.enabled) {
    const apiKey = getSecret("reed_api_key");
    tasks.push({
      source: "reed",
      skip: !apiKey ? SKIP.reed : !broad && !keywords.length ? SKIP.keywords : undefined,
      run: () => fetchReed({ apiKey: apiKey!, searches, radiusMiles: search.radiusMiles, maxAgeDays: search.maxAgeDays, broad, known: known("reed"), allowTerm: termGuard("reed") }),
    });
  }
  for (const [name, fn] of [
    ["greenhouse", fetchGreenhouse],
    ["lever", fetchLever],
    ["ashby", fetchAshby],
  ] as const) {
    const cfg = s[name];
    if (cfg.enabled) {
      tasks.push({
        source: name,
        skip: cfg.boards.length ? undefined : SKIP.boards,
        run: async () => {
          const results = await Promise.allSettled(cfg.boards.map((b) => fn(b)));
          const jobs = results.flatMap(r => r.status === "fulfilled" ? r.value : []);
          const failedBoards = results.filter(r => r.status === "rejected").length;
          if (!failedBoards) return jobs;
          // A successful board can be empty. Keep its result and any good
          // vacancies without copying private board names or errors to history.
          const issue = failedBoards === results.length
            ? { error: "No company boards could be read." }
            : { warning: "Some company boards could not be read." };
          return { jobs, duplicates: 0, failedBoards, ...issue };
        },
      });
    }
  }
  if (search.includeRemote && s.remotive.enabled) {
    // Remotive asks API users to poll at most ~4 times a day.
    const last = getMeta("remotive_last");
    const tooSoon = last && Date.now() - Date.parse(last) < 6 * 3600_000 - 60_000;
    tasks.push({
      source: "remotive",
      skip: tooSoon ? SKIP.interval : undefined,
      run: async () => {
        setMeta("remotive_last", now());
        return fetchRemotive();
      },
    });
  }
  if (search.includeRemote && s.himalayas.enabled) {
    tasks.push({ source: "himalayas", skip: !broad && !keywords.length ? SKIP.keywords : undefined, run: () => himalayasPages(broad ? undefined : keywords, termGuard("himalayas")) });
  }

  const cutoff = Date.now() - search.maxAgeDays * 86400_000;
  const titleSearches = matcher ? [] : keywords.map((term) => new RegExp(`(?:^|[^a-z0-9])${RegExp.escape(term)}(?:$|[^a-z0-9])`, "i"));
  const summaries: SourceSummary[] = [];
  const results = await Promise.all(
    tasks.map(async (t) => {
      if (t.skip) return { t, jobs: [] as NormalisedJob[], skipped: t.skip };
      try {
        const batch = await t.run();
        return Array.isArray(batch) ? { t, jobs: batch } : { t, ...batch };
      } catch (err) {
        return { t, jobs: [] as NormalisedJob[], error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );

  const today = ukDate();
  for (const r of results) {
    const sum: SourceSummary = { source: r.t.source, fetched: r.jobs.length, added: 0, duplicates: 0, outOfArea: 0, irrelevant: 0, excluded: 0, tooOld: 0 };
    if ("duplicates" in r && r.duplicates) {
      sum.duplicates = r.duplicates;
      sum.fetched += r.duplicates;
    }
    if ("warning" in r && r.warning) sum.warning = r.warning;
    if ("failedBoards" in r && r.failedBoards) sum.failedBoards = r.failedBoards;
    if ("error" in r && r.error) sum.error = r.error;
    if ("skipped" in r && r.skipped) sum.skipped = r.skipped;
    for (const job of r.jobs) {
      if (!job.title) continue;
      if (job.postedAt && Date.parse(job.postedAt) < cutoff) {
        sum.tooOld++;
        continue;
      }
      const closing = dateInput(job.closingDate);
      if (broad && closing && closing < today) {
        sum.closed = (sum.closed ?? 0) + 1;
        continue;
      }
      if (broad && belowSalary(job, profile.salaryMin)) {
        sum.belowMinimum = (sum.belowMinimum ?? 0) + 1;
        continue;
      }
      if (findDuplicate(job)) {
        sum.duplicates++;
        continue;
      }
      const loc = assessLocation(job, profile, { includeROI: search.includeROI });
      if (!loc.ok || (broad && job.remote === "remote" && !search.includeRemote)) {
        sum.outOfArea++;
        continue;
      }
      if (titleExcluded(job.title, profile)) {
        sum.excluded++;
        continue;
      }
      const p = matcher
        ? { score: matcher.score(job.description), excluded: keywordExclusion(job, profile) }
        : prescore(job, profile, cv);
      if (p.excluded) {
        sum.excluded++;
        continue;
      }
      if (!("titleScore" in p)) {
        // Search results can be snippets without the queried skill. Broad
        // feeds need evidence in the advert itself before we keep them.
        if (!broad && !TARGETED.has(job.source) && job.source !== "himalayas" && p.score < 20) {
          sum.irrelevant++;
          continue;
        }
      } else {
        const localMatch = (job.source === "nics" || job.source === "hscni") &&
          titleSearches.some((pattern) => pattern.test(job.title));
        if (!TARGETED.has(job.source) && !localMatch && p.titleScore < 0.2 && p.skillHits.length < 3) {
          sum.irrelevant++;
          continue;
        }
      }
      insertJob(job, {
        locationOk: true,
        filterReason: null,
        prescore: p.score,
        coverLetterRequested: null,
      });
      sum.added++;
    }
    summaries.push(sum);
  }

  // Optional quick screen of every new job, which then replaces the keyword prescore as the gate below.
  const screening = config.ai.screen.enabled && decisionsAvailable();
  // Fetches and AI queues span multiple requests. A changed search or AI
  // configuration takes effect before the next request, never mid-batch
  // with the old limits. Broad matches must still qualify when dispatched.
  const initial = JSON.stringify([search, config.ai]);
  const eligible = (stage: "screen" | "assess") => (id: string) => {
    const current = getConfig();
    return initial === JSON.stringify([current.search, current.ai]) &&
      (broad ? broadCandidates(1, stage, screening, id).length > 0 : stillPending(id, stage, true));
  };
  let screen = { screened: 0, failed: 0, errors: [] as string[] };
  if (screening && config.ai.screen.maxPerRun > 0) {
    const limit = config.ai.screen.maxPerRun;
    const pending = broad ? broadCandidates(limit, "screen", screening) : unscreenedCandidates(limit);
    screen = await screenMany(pending.map(j => j.id), undefined, undefined, eligible("screen"));
  }

  let scored = 0;
  let scoreFailed = 0;
  let scoreErrors: string[] = [];
  const autoScore = config.ai.autoScore && config.ai.maxAutoScorePerRun > 0;
  const scoring = autoScore && aiAvailable("job_match");
  if (scoring) {
    const pending = broad ? broadCandidates(config.ai.maxAutoScorePerRun, "assess", screening) : unscoredCandidates(
      config.ai.minPrescoreForAI,
      config.ai.maxAutoScorePerRun,
      screening ? config.ai.screen.minScore : null,
      true,
    );
    const res = await assessMany(pending.map(j => j.id), undefined, eligible("assess"));
    scored = res.scored;
    scoreFailed = res.failed;
    scoreErrors = res.errors;
  }

  return {
    sources: summaries,
    added: summaries.reduce((a, b) => a + b.added, 0),
    screened: screen.screened,
    screenFailed: screen.failed,
    screenErrors: screen.errors,
    screenKeyMissing: config.ai.screen.enabled && config.ai.screen.maxPerRun > 0 && !screening,
    scored,
    scoreFailed,
    scoreErrors,
    scoreKeyMissing: autoScore && !scoring,
    // Fetch history is plain JSON. Don't copy CV skills into it.
    keywords: matcher ? [] : keywords,
    cvDiscovery: !!matcher,
    broadDiscovery: broad,
  };
}

export interface FetchRunRow {
  id: string;
  trigger: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  summary: string | null;
  error: string | null;
}

export function recentRuns(limit = 5): (Omit<FetchRunRow, "summary"> & { summary: RunSummary | null })[] {
  return all<FetchRunRow>("SELECT * FROM fetch_runs ORDER BY started_at DESC LIMIT ?", limit).map((r) => ({
    ...r,
    summary: r.summary ? (JSON.parse(r.summary) as RunSummary) : null,
  }));
}

export function lastRun() {
  return recentRuns(1)[0] ?? null;
}

/** Mark runs left "running" by a crash/restart as interrupted. */
export function cleanupStaleRuns() {
  run("UPDATE fetch_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'", now());
  run("UPDATE skipped_screen_batches SET status = 'interrupted', finished_at = ? WHERE status = 'running'", now());
  run(`UPDATE bulk_apply_items SET status = 'interrupted', error = 'Jobs restarted before this CV was written.', finished_at = ?
    WHERE status IN ('queued', 'running')`, now());
}
