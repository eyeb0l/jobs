import "server-only";
import { fetchRunning, lastRun, runFetch, searchKeywords } from "./sources";
import { getConfig } from "./settings";

const g = globalThis as unknown as { __jobsScheduler?: NodeJS.Timeout };

async function tick() {
  try {
    const { schedule, sources, search } = getConfig();
    if (!schedule.enabled || fetchRunning()) return;
    // The local NI lists can also match CV skills without a search term.
    const cvFeed = search.cvDiscovery && (
      (search.broadDiscovery && (sources.jobapplyni.enabled || sources.reed.enabled || sources.adzuna.enabled || (search.includeRemote && sources.himalayas.enabled))) ||
      (search.includeRemote && sources.remotive.enabled) ||
      [sources.greenhouse, sources.ashby, sources.lever].some(s => s.enabled && s.boards.length)
    );
    if (!cvFeed && !sources.nics.enabled && !sources.hscni.enabled && !searchKeywords().length) return;
    const last = lastRun();
    const lastAt = last ? Date.parse(last.started_at) : 0;
    if (Date.now() - lastAt < schedule.intervalHours * 3600_000) return;
    await runFetch("schedule");
  } catch (err) {
    console.error("[scheduler] fetch failed:", err instanceof Error ? err.message : err);
  }
}

export function startScheduler() {
  if (g.__jobsScheduler) return;
  // First check shortly after boot, then every 10 minutes.
  setTimeout(tick, 60_000).unref();
  g.__jobsScheduler = setInterval(tick, 10 * 60_000);
  g.__jobsScheduler.unref();
}
