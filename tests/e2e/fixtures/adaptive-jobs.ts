import path from "node:path";
const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data")) {
  throw new Error("Adaptive fixtures require this worktree's .data/e2e-<port> directory.");
}
const { run } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
const { setStatus } = await import("../../../src/lib/applications");
const source = "adaptive-fixture";
run("DELETE FROM jobs WHERE source = ?", source);
if (process.argv.includes("seed")) {
  for (const company of ["Harbour Studio", "Meadow Press"]) {
    for (let i = 0; i <= 10; i++) {
      const title = (i < 10 ? "Previous role " + i : "Research assistant") + " · " + company;
      const id = insertJob({ source, externalId: title, title, company, url: null, location: "Belfast", remote: "hybrid", description: "Research role" },
        { prescore: null, locationOk: true, filterReason: null, coverLetterRequested: null });
      run("UPDATE jobs SET match_score = ? WHERE id = ?", company === "Harbour Studio" ? 70 : 71, id);
      if (i < 10) setStatus(id, company === "Harbour Studio" ? "interviewing" : "no_response");
    }
  }
}
