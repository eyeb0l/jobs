// Run only from the browser test against its explicit, isolated data directory.
import path from "node:path";
const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data")) {
  throw new Error("Skipped-job fixtures require this worktree's .data/e2e-<port> directory.");
}
const { all, get, run } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
if (process.argv.includes("seed")) {
  run("DELETE FROM jobs WHERE source = 'backlog-fixture'");
  for (const [title, score, description, closingDate] of [
    ["Part-time Data Analyst", 5, "Data Analyst using SQL, Power BI, Python and Excel. 16 hours per week. UK right to work required; verify qualifications with the employer.", null],
    ["Kitchen Supervisor", 4, "Run a busy kitchen. Food safety licence required.", null],
    ["Expired Administrator", 5, "Administrative work.", "2001-01-01"],
    ["Above keyword gate", 80, "Already eligible for the old gate.", null],
  ] as const) {
    insertJob({ source: "backlog-fixture", externalId: title, url: `https://example.com/jobs/${encodeURIComponent(title)}`, title, company: "Harbour Example", location: "Bangor, Northern Ireland", remote: "onsite", description, postedAt: "2026-11-01", closingDate, contractType: "Part-time" }, { prescore: score, locationOk: true, filterReason: null, coverLetterRequested: null });
  }
}
console.log(JSON.stringify({
  jobs: all("SELECT id, title, triage, match_score, screened_at, screen_review_only FROM jobs WHERE source = 'backlog-fixture'"),
  calls: get<{ n: number }>("SELECT COUNT(*) n FROM ai_usage WHERE task = 'job_screen'")!.n,
  applications: get<{ n: number }>("SELECT COUNT(*) n FROM applications a JOIN jobs j ON a.job_id = j.id WHERE j.source = 'backlog-fixture'")!.n,
}));
