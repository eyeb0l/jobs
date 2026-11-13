export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { cleanupStaleRuns } = await import("./lib/sources");
  cleanupStaleRuns();
  if (process.env.JOBS_SCHEDULER === "off") return;
  const { startScheduler } = await import("./lib/scheduler");
  startScheduler();
}
