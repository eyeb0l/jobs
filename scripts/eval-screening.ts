/**
 * Would the Decisions quick screen pick the right jobs to assess?
 *
 * Screens (1) every job with a full AI assessment, (2) every job you saved, applied to or dismissed and
 * (3) a sample of the unassessed backlog, then reports:
 *   - agreement with the full assessment (rank correlation, and how well it finds jobs rated 50+),
 *   - a threshold table against that reference, next to today's keyword gate,
 *   - how many of the jobs you applied to each threshold would still have sent for assessment,
 *   - hard-blocker flags, your own triage labels (when there are enough dismissed jobs),
 *   - backlog jobs the screen would newly send for assessment, and the biggest disagreements.
 * It works on a private temporary copy of the database, so the source data directory is only read,
 * never written. Nothing is saved: the copy is deleted at the end.
 *
 *   pnpm eval:screening --from <data dir> [--key <master.key>] [--backlog 100] [--limit 600] [--dry-run] [--misses 6]
 *
 * --dry-run makes no API calls and estimates the cost. Real runs call /v1/decisions with gpt-6-luna,
 * using the OpenAI key saved in that data directory (or OPENAI_API_KEY), and respect its monthly budget.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";

const { values: args } = parseArgs({
  options: {
    from: { type: "string" },
    key: { type: "string" },
    limit: { type: "string", default: "600" },
    backlog: { type: "string", default: "100" },
    misses: { type: "string", default: "6" },
    "dry-run": { type: "boolean", default: false },
  },
});

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (!args.from) fail("Usage: pnpm eval:screening --from <data dir> [--key <master.key>] [--limit N] [--dry-run]");
const fromDir = path.resolve(args.from);
const sourceDb = path.join(fromDir, "jobs.db");
if (!fs.existsSync(sourceDb)) fail(`No jobs.db in ${fromDir}.`);
const keyPath = path.resolve(args.key ?? path.join(fromDir, "master.key"));
// crypto.ts creates a key when the file is missing; that must never happen here.
if (!fs.existsSync(keyPath)) fail(`Key file not found: ${keyPath}. Pass --key (production keeps it in ~/.config/jobs/master.key).`);
const limit = Math.max(1, Number(args.limit) || 600);
const backlogSize = Math.max(0, Number(args.backlog) || 0);
const dryRun = args["dry-run"];

// Snapshot the database into a private temp directory. VACUUM INTO works on a read-only connection
// and gives a consistent copy even while the app is running.
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-eval-screen-"));
fs.chmodSync(workDir, 0o700);
const cleanUp = () => fs.rmSync(workDir, { recursive: true, force: true });
process.on("exit", cleanUp);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => process.exit(130));
{
  const src = new DatabaseSync(sourceDb, { readOnly: true });
  src.prepare("VACUUM INTO ?").run(path.join(workDir, "jobs.db"));
  src.close();
}
process.env.JOBS_DATA_DIR = workDir;
process.env.JOBS_KEY_FILE = keyPath;
process.env.JOBS_SCHEDULER = "off";

const { all, get } = await import("../src/lib/db");
const { getJob } = await import("../src/lib/jobs");
const { getCv, getProfile } = await import("../src/lib/profile");
const { decisionsAvailable } = await import("../src/lib/ai/client");
const { DECISIONS_MODEL } = await import("../src/lib/ai/models");
const { screenInput, screenOne } = await import("../src/lib/matching/screen");
const { auc, mean, spearman, thresholdTable } = await import("../src/lib/matching/screen-eval");
const { SCREEN_BLOCKER_CUTOFF } = await import("../src/lib/jobs");
const { getConfig } = await import("../src/lib/settings");

type Group = "assessed" | "labelled" | "backlog";
const picked = new Map<string, Set<Group>>();
const pick = (ids: { id: string }[], g: Group) => {
  for (const { id } of ids) {
    if (!picked.has(id) && picked.size >= limit) continue;
    (picked.get(id) ?? picked.set(id, new Set()).get(id)!).add(g);
  }
};
pick(all<{ id: string }>("SELECT id FROM jobs WHERE match_score IS NOT NULL ORDER BY matched_at DESC"), "assessed");
pick(
  all<{ id: string }>(
    `SELECT j.id FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
      WHERE a.id IS NOT NULL OR j.triage IN ('saved', 'dismissed') ORDER BY j.updated_at DESC`,
  ),
  "labelled",
);
if (backlogSize) {
  pick(
    all<{ id: string }>(
      `SELECT j.id FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
        WHERE j.match_score IS NULL AND j.location_ok = 1 AND j.triage = 'new' AND a.id IS NULL
        ORDER BY j.created_at DESC LIMIT ?`,
      backlogSize,
    ),
    "backlog",
  );
}
const count = (g: Group) => [...picked.values()].filter((s) => s.has(g)).length;
console.log(`Jobs to screen: ${picked.size} (${count("assessed")} with a full assessment, ${count("labelled")} saved/applied/dismissed, ${count("backlog")} from the unassessed backlog)`);
if (!count("assessed")) fail("No assessed jobs to compare against.");

const profile = getProfile();
const { cv } = getCv();
const config = getConfig();

if (dryRun) {
  // Rough estimate: about 4 characters per token, every job paying full input price (no cache hits).
  let chars = 0;
  for (const id of picked.keys()) chars += JSON.stringify(screenInput(profile, cv, getJob(id)!)).length;
  const tokens = Math.round(chars / 4);
  console.log(`Dry run: about ${tokens.toLocaleString("en-GB")} input tokens, ≈ $${((tokens * DECISIONS_MODEL.inputPerM) / 1e6).toFixed(4)} at most.`);
  process.exit(0);
}

if (!decisionsAvailable()) fail("No OpenAI key in that data directory (or OPENAI_API_KEY).");
const startedAt = new Date().toISOString();

interface Row {
  id: string;
  title: string;
  groups: Set<Group>;
  triage: string;
  applied: boolean;
  screen: number | null;
  blocker: number | null;
  prescore: number | null;
  match: number | null;
  matchBlockers: number;
  error?: string;
}
const applied = new Set(all<{ job_id: string }>("SELECT job_id FROM applications").map((r) => r.job_id));
const results: Row[] = [];
const queue = [...picked.entries()];
let done = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const [id, groups] = queue.shift()!;
      const job = getJob(id)!;
      const row: Row = {
        id,
        title: `${job.title}${job.company ? ` — ${job.company}` : ""}`.slice(0, 80),
        groups,
        triage: job.triage,
        applied: applied.has(id),
        screen: null,
        blocker: null,
        prescore: job.prescore,
        match: job.matchScore,
        matchBlockers: job.match?.hardBlockers.length ?? 0,
      };
      try {
        const { screen } = await screenOne(job, profile, cv);
        row.screen = screen.score;
        row.blocker = screen.hardBlocker;
      } catch (err) {
        row.error = err instanceof Error ? err.message : String(err);
        if (/API key|budget|rate limit/i.test(row.error)) queue.length = 0;
      }
      results.push(row);
      done++;
      if (done % 50 === 0) console.log(`  screened ${done}/${picked.size}`);
    }
  }),
);

const failed = results.filter((r) => r.error);
if (failed.length) console.log(`\n${failed.length} failed, e.g. ${failed[0]!.error}`);
const ok = results.filter((r) => r.screen !== null);
const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(0)}%`);
const num = (x: number | null) => (x === null ? "–" : x.toFixed(1));
const f3 = (x: number | null) => (x === null ? "–" : x.toFixed(2));
const THRESHOLDS = [30, 40, 50, 60, 70];
const WORTH = 50;
const keywordMin = config.ai.minPrescoreForAI;

// 1. Agreement with the full assessment.
const assessed = ok.filter((r) => r.match !== null);
const worth = (r: Row) => r.match! >= WORTH;
console.log(`\n1. Agreement with the full AI assessment (${assessed.length} jobs; ${assessed.filter(worth).length} rated ${WORTH}+)`);
const withPre = assessed.filter((r) => r.prescore !== null);
console.log(`   Rank correlation with the fit score:  screen ${f3(spearman(assessed.map((r) => [r.screen!, r.match!])))}   keyword prescore ${f3(spearman(withPre.map((r) => [r.prescore!, r.match!])))}`);
console.log(`   Finds jobs rated ${WORTH}+ (AUC, 0.5 = chance):  screen ${f3(auc(assessed.map((r) => ({ positive: worth(r), score: r.screen! }))))}   keyword prescore ${f3(auc(withPre.map((r) => ({ positive: worth(r), score: r.prescore! }))))}`);
console.log("   Average screen score by the full assessment's verdict:");
const bands: [string, number, number][] = [["excellent", 85, 101], ["strong", 70, 85], ["worth considering", 50, 70], ["long shot", 30, 50], ["poor", 0, 30]];
for (const [label, lo, hi] of bands) {
  const xs = assessed.filter((r) => r.match! >= lo && r.match! < hi).map((r) => r.screen!);
  if (xs.length) console.log(`     ${label.padEnd(18)} ${num(mean(xs)).padStart(5)}  (n=${xs.length})`);
}

// 2. Threshold table against that reference, with today's keyword gate for comparison.
console.log(`\n2. As a gate, against the full assessment (worth assessing = rated ${WORTH}+):`);
console.log("   gate                 worth-assessing kept   below-50 skipped   precision");
const gateRow = (label: string, rows: { positive: boolean; score: number }[], t: number) => {
  const [r] = thresholdTable(rows, [t]);
  console.log(`   ${label.padEnd(20)} ${pct(r!.keptPositives).padStart(20)}   ${pct(r!.droppedNegatives).padStart(16)}   ${pct(r!.precision).padStart(9)}`);
};
for (const t of THRESHOLDS) gateRow(`screen ≥ ${t}`, assessed.map((r) => ({ positive: worth(r), score: r.screen! })), t);
gateRow(`keyword ≥ ${keywordMin} (today)`, withPre.map((r) => ({ positive: worth(r), score: r.prescore! })), keywordMin);

// 3. Recall on the jobs you actually applied to.
const appliedRows = ok.filter((r) => r.applied);
console.log(`\n3. Jobs you applied to (${appliedRows.length}) that each gate would still send for assessment:`);
const share = (rows: Row[], f: (r: Row) => boolean) => (rows.length ? rows.filter(f).length / rows.length : null);
console.log(`   ${THRESHOLDS.map((t) => `screen ≥ ${t}: ${pct(share(appliedRows, (r) => r.screen! >= t))}`).join("   ")}`);
console.log(`   keyword ≥ ${keywordMin} (today): ${pct(share(appliedRows.filter((r) => r.prescore !== null), (r) => r.prescore! >= keywordMin))}`);

// 4. Hard blockers.
const flagged = ok.filter((r) => (r.blocker ?? 0) >= SCREEN_BLOCKER_CUTOFF);
console.log(`\n4. Hard-blocker flags (probability ≥ ${SCREEN_BLOCKER_CUTOFF}): ${flagged.length} jobs, ${flagged.filter((r) => r.applied).length} of them ones you applied to.`);
const agreeBlock = assessed.filter((r) => r.matchBlockers > 0);
console.log(`   The full assessment listed a hard blocker on ${agreeBlock.length} jobs; the screen flagged ${agreeBlock.filter((r) => (r.blocker ?? 0) >= SCREEN_BLOCKER_CUTOFF).length} of those.`);
for (const r of flagged.filter((r) => r.applied).slice(0, 3)) console.log(`   applied but flagged: ${r.title}`);

// 5. Your own triage labels, when there are enough of both.
const wanted = ok.filter((r) => r.applied || r.triage === "saved");
const dismissed = ok.filter((r) => !r.applied && r.triage === "dismissed");
if (dismissed.length >= 5 && wanted.length >= 5) {
  const items = [...wanted, ...dismissed].map((r) => ({ positive: r.applied || r.triage === "saved", score: r.screen! }));
  console.log(`\n5. Your labels: saved/applied vs dismissed AUC ${f3(auc(items))} (${wanted.length} vs ${dismissed.length})`);
} else {
  console.log(`\n5. Your labels: skipped (${dismissed.length} dismissed job${dismissed.length === 1 ? "" : "s"}; need at least 5 to compare).`);
}

// 6. The backlog: what the screen would newly send for assessment.
const backlog = ok.filter((r) => r.groups.has("backlog"));
if (backlog.length) {
  console.log(`\n6. Unassessed backlog sample (${backlog.length} jobs):`);
  for (const t of THRESHOLDS) {
    const pass = backlog.filter((r) => r.screen! >= t && (r.blocker ?? 0) < SCREEN_BLOCKER_CUTOFF);
    const skippedToday = pass.filter((r) => (r.prescore ?? 0) < keywordMin);
    console.log(`   screen ≥ ${t}: ${String(pass.length).padStart(3)} would be assessed, ${String(skippedToday.length).padStart(3)} of them below today's keyword gate`);
  }
  const top = [...backlog].sort((a, b) => b.screen! - a.screen!).slice(0, Math.max(0, Number(args.misses) || 0));
  if (top.length) console.log("   Highest-screened backlog jobs (screen / keyword):");
  for (const r of top) console.log(`     ${num(r.screen).padStart(5)} / ${num(r.prescore).padStart(5)}  ${r.title}`);
}

// 7. Biggest disagreements with the full assessment.
const misses = Math.max(0, Number(args.misses) || 0);
if (misses && assessed.length) {
  const gap = (r: Row) => r.screen! - r.match!;
  const sorted = [...assessed].sort((a, b) => gap(a) - gap(b));
  console.log(`\n7. Screen much lower than the full assessment (screen / assessment):`);
  for (const r of sorted.slice(0, misses)) console.log(`     ${num(r.screen).padStart(5)} / ${String(r.match).padStart(3)}${r.applied ? "  applied" : "         "}  ${r.title}`);
  console.log(`   Screen much higher than the full assessment:`);
  for (const r of sorted.reverse().slice(0, misses)) console.log(`     ${num(r.screen).padStart(5)} / ${String(r.match).padStart(3)}${r.applied ? "  applied" : "         "}  ${r.title}`);
}

const spend = get<{ cost: number | null; inp: number | null }>(
  "SELECT SUM(cost_usd) AS cost, SUM(input_tokens) AS inp FROM ai_usage WHERE task = 'job_screen' AND created_at >= ?",
  startedAt,
);
console.log(`\nCost: ${(spend?.inp ?? 0).toLocaleString("en-GB")} input tokens, ≈ $${(spend?.cost ?? 0).toFixed(4)} (cache discounts not counted). Not added to the app's spend ledger.`);
