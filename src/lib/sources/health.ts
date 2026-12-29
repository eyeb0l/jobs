import type { RunSummary, SourceSummary } from "./index";

// These values are also stored in older runs. Never display an arbitrary
// provider message or search term from the fetch history.
export const SKIP = {
  reed: "Missing Reed API key",
  adzuna: "Missing Adzuna app ID/key",
  keywords: "No search keywords",
  boards: "No company boards",
  interval: "Polled within the last 6 hours (Remotive's limit)",
};

export function sourceState(source: SourceSummary) {
  if (source.error) return "failed";
  if (source.warning) return "partial";
  switch (source.skipped) {
    case SKIP.reed: case SKIP.adzuna: return "credentials";
    case SKIP.keywords: return "keywords";
    case SKIP.boards: return "boards";
    case SKIP.interval: return "interval";
    default: return source.skipped ? "skipped" : "complete";
  }
}

export function aiFailures(summary: RunSummary) {
  // Earlier runs may only have recorded the errors, without a count.
  const screens = summary.screenFailed ?? summary.screenErrors?.length ?? 0;
  const assessments = summary.scoreFailed ?? summary.scoreErrors?.length ?? 0;
  return { screens, assessments };
}

/** The same safe summary for manual feedback and the latest scheduled run. */
export function fetchProblems(summary: RunSummary): string {
  const states = summary.sources.map(sourceState);
  const count = (...kinds: ReturnType<typeof sourceState>[]) => states.filter(s => kinds.includes(s)).length;
  const keys = count("credentials");
  const failed = count("failed");
  const partial = count("partial");
  const skipped = count("keywords", "boards", "skipped");
  const { screens, assessments } = aiFailures(summary);
  const failures = screens + assessments;
  return [
    !states.length && "No sources to check",
    keys && `${keys} ${keys === 1 ? "source" : "sources"} missing a key or app ID`,
    skipped && `${skipped} ${skipped === 1 ? "source" : "sources"} skipped`,
    failed && `${failed} ${failed === 1 ? "source" : "sources"} failed`,
    partial && `${partial} partial ${partial === 1 ? "feed" : "feeds"}`,
    (summary.screenKeyMissing || summary.scoreKeyMissing) && "AI key missing",
    failures && `${failures} AI ${failures === 1 ? "failure" : "failures"}`,
  ].filter(Boolean).join(" · ");
}
