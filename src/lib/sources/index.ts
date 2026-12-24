import "server-only";
import { aiAvailable, decisionsAvailable } from "../ai/client";
import { newId } from "../crypto";
import { all, get, now, run } from "../db";
import { findDuplicate, insertJob, unscoredCandidates, unscreenedCandidates } from "../jobs";
import { assessLocation } from "../location";
import { assessMany } from "../matching/assess";
import { detectsCoverLetterRequest, prescore } from "../matching/heuristic";
import { screenMany } from "../matching/screen";
import { getCv, getProfile } from "../profile";
import { getConfig, getMeta, getSecret, setMeta } from "../settings";
import type { NormalisedJob } from "../types";
import { fetchAshby, fetchGreenhouse, fetchLever } from "./ats";
import { fetchHscni, fetchJobApplyNI, fetchNics } from "./ni";
import { boardPlan } from "./plan";
import { fetchHimalayas, fetchRemotive } from "./remote";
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
  irrelevant: number;
  excluded: number;
  tooOld: number;
  error?: string;
  warning?: string;
  skipped?: string;
}

export interface RunSummary {
  sources: SourceSummary[];
  added: number;
  /** Jobs given a quick screen with the Decisions endpoint (0 when screening is off). */
  screened?: number;
  screenFailed?: number;
  screenErrors?: string[];
  scored: number;
  scoreFailed: number;
  scoreErrors: string[];
  keywords: string[];
}

export function searchKeywords(): string[] {
  const config = getConfig();
  const profile = getProfile();
  const { cv } = getCv();
  const kws = config.search.keywords.length
    ? config.search.keywords
    : profile.targetTitles.length
      ? profile.targetTitles
      : [cv.headline, cv.experience[0]?.title].filter((s): s is string => !!s && !!s.trim());
  return [...new Set(kws.map((k) => k.trim()).filter(Boolean))].slice(0, 6);
}

const g = globalThis as unknown as { __jobsFetchRunning?: boolean };
export const fetchRunning = () => !!g.__jobsFetchRunning;

export async function runFetch(trigger: "manual" | "schedule"): Promise<RunSummary> {
  if (g.__jobsFetchRunning) throw new Error("A fetch is already running.");
  g.__jobsFetchRunning = true;
  const runId = newId();
  run("INSERT INTO fetch_runs (id, trigger, started_at, status) VALUES (?, ?, ?, 'running')", runId, trigger, now());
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
    g.__jobsFetchRunning = false;
  }
}

async function doFetch(): Promise<RunSummary> {
  const config = getConfig();
  const profile = getProfile();
  const { cv } = getCv();
  const keywords = searchKeywords();
  const s = config.sources;
  const search = config.search;
  type Batch = { jobs: NormalisedJob[]; duplicates: number; warning?: string };
  const tasks: { source: string; run: () => Promise<NormalisedJob[] | Batch>; skip?: string }[] = [];

  const known = (source: string) => (id: string) =>
    !!get("SELECT 1 FROM jobs WHERE dedupe_key = ?", `${source}:${id}`);
  if (s.jobapplyni.enabled) {
    tasks.push({
      source: "jobapplyni",
      skip: !keywords.length ? "No search keywords" : undefined,
      run: () => {
        // A cross-post keeps its JobApplyNI URL but uses the Civil Service dedupe key.
        const saved = new Set(all<{ url: string }>(
          "SELECT url FROM jobs WHERE source = 'jobapplyni' AND dedupe_key LIKE 'nics:%'",
        ).map((row) => row.url));
        const byId = known("jobapplyni");
        const byCompetition = known("nics");
        return fetchJobApplyNI(keywords, (id, url, ref) => byId(id) || saved.has(url) || (!!ref && byCompetition(ref)));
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
      skip: !s.adzuna.appId || !appKey ? "Missing Adzuna app ID/key" : !keywords.length ? "No search keywords" : undefined,
      run: () => fetchAdzuna({ appId: s.adzuna.appId, appKey: appKey!, searches, radiusMiles: search.radiusMiles, maxAgeDays: search.maxAgeDays }),
    });
  }
  if (s.reed.enabled) {
    const apiKey = getSecret("reed_api_key");
    tasks.push({
      source: "reed",
      skip: !apiKey ? "Missing Reed API key" : !keywords.length ? "No search keywords" : undefined,
      run: () => fetchReed({ apiKey: apiKey!, searches, radiusMiles: search.radiusMiles, maxAgeDays: search.maxAgeDays, known: known("reed") }),
    });
  }
  for (const [name, fn] of [
    ["greenhouse", fetchGreenhouse],
    ["lever", fetchLever],
    ["ashby", fetchAshby],
  ] as const) {
    const cfg = s[name];
    if (cfg.enabled && cfg.boards.length) {
      tasks.push({
        source: name,
        run: async () => {
          const results = await Promise.allSettled(cfg.boards.map((b) => fn(b)));
          const ok = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
          const failed = results
            .map((r, i) => (r.status === "rejected" ? `${cfg.boards[i]}: ${String(r.reason?.message ?? r.reason)}` : null))
            .filter(Boolean);
          if (failed.length && !ok.length) throw new Error(failed.join("; "));
          return ok;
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
      skip: tooSoon ? "Polled within the last 6 hours (Remotive's limit)" : undefined,
      run: async () => {
        setMeta("remotive_last", now());
        return fetchRemotive();
      },
    });
  }
  if (search.includeRemote && s.himalayas.enabled) {
    tasks.push({ source: "himalayas", skip: !keywords.length ? "No search keywords" : undefined, run: () => fetchHimalayas(keywords) });
  }

  const cutoff = Date.now() - search.maxAgeDays * 86400_000;
  const titleSearches = keywords.map((term) => new RegExp(`(?:^|[^a-z0-9])${RegExp.escape(term)}(?:$|[^a-z0-9])`, "i"));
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

  for (const r of results) {
    const sum: SourceSummary = { source: r.t.source, fetched: r.jobs.length, added: 0, duplicates: 0, outOfArea: 0, irrelevant: 0, excluded: 0, tooOld: 0 };
    if ("duplicates" in r && r.duplicates) {
      sum.duplicates = r.duplicates;
      sum.fetched += r.duplicates;
    }
    if ("warning" in r && r.warning) sum.warning = r.warning;
    if ("error" in r && r.error) sum.error = r.error;
    if ("skipped" in r && r.skipped) sum.skipped = r.skipped;
    for (const job of r.jobs) {
      if (!job.title) continue;
      if (job.postedAt && Date.parse(job.postedAt) < cutoff) {
        sum.tooOld++;
        continue;
      }
      if (findDuplicate(job)) {
        sum.duplicates++;
        continue;
      }
      const loc = assessLocation(job, profile, { includeROI: search.includeROI });
      if (!loc.ok) {
        sum.outOfArea++;
        continue;
      }
      const p = prescore(job, profile, cv);
      if (p.excluded) {
        sum.excluded++;
        continue;
      }
      // The public NI boards publish full lists. Honour explicit title searches
      // locally even if they differ from the profile used to compute the score.
      const localMatch = (job.source === "nics" || job.source === "hscni") &&
        titleSearches.some((pattern) => pattern.test(job.title));
      if (!TARGETED.has(job.source) && !localMatch && p.titleScore < 0.2 && p.skillHits.length < 3) {
        sum.irrelevant++;
        continue;
      }
      insertJob(job, {
        locationOk: true,
        filterReason: null,
        prescore: p.score,
        coverLetterRequested: detectsCoverLetterRequest(job.description) || null,
      });
      sum.added++;
    }
    summaries.push(sum);
  }

  // Optional quick screen of every new job, which then replaces the keyword prescore as the gate below.
  const screening = config.ai.screen.enabled && decisionsAvailable();
  let screen = { screened: 0, failed: 0, errors: [] as string[] };
  if (screening && config.ai.screen.maxPerRun > 0) {
    screen = await screenMany(unscreenedCandidates(config.ai.screen.maxPerRun).map((j) => j.id));
  }

  let scored = 0;
  let scoreFailed = 0;
  let scoreErrors: string[] = [];
  if (config.ai.autoScore && config.ai.maxAutoScorePerRun > 0 && aiAvailable("job_match")) {
    const ids = unscoredCandidates(
      config.ai.minPrescoreForAI,
      config.ai.maxAutoScorePerRun,
      screening ? config.ai.screen.minScore : null,
      true,
    ).map((j) => j.id);
    const res = await assessMany(ids);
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
    scored,
    scoreFailed,
    scoreErrors,
    keywords,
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

export function hasAnyRun(): boolean {
  return !!get("SELECT 1 AS x FROM fetch_runs LIMIT 1");
}
