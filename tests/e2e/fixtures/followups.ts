import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Follow-up fixtures require the Playwright-managed mock database.");
}

const { get, run } = await import("../../../src/lib/db");
const { setStatus, updateApplicationDetails } = await import("../../../src/lib/applications");
const { insertJob } = await import("../../../src/lib/jobs");
const { ukDate } = await import("../../../src/lib/text");

const source = "followups-fixture";
run("DELETE FROM jobs WHERE source = ?", source);
if (process.argv[2] === "seed" || process.argv[2] === "preparing") {
  for (const [title, company, nextAction, nextActionAt] of [
    ["Wren service manager", "Coastal Trust", "Phone the recruiter", "2020-01-15"],
    ["Wren programme officer", "Mourne Partners", "Check for a reply", ukDate()],
    ["Wren planning assistant", "Pine Housing", "Confirm interview time", "2099-04-10"],
    ["Unrelated application", "Other employer", "Collect references", "2099-04-20"],
  ]) {
    const id = insertJob({ source, externalId: title, title, company, location: "Belfast", remote: "hybrid", url: null,
      description: "Synthetic job for reminder checks." }, { prescore: 75, locationOk: true, filterReason: null, coverLetterRequested: false });
    if (process.argv[2] === "preparing") {
      setStatus(id, "preparing");
      break;
    }
    const appliedAt = "2020-01-08T13:30:00.000Z";
    setStatus(id, "applied", { appliedAt, note: "Private note" });
    updateApplicationDetails(id, { appliedAt, method: "Portal", nextAction, nextActionAt });
  }
}
console.log(JSON.stringify(get<{ calls: number }>("SELECT COUNT(*) AS calls FROM ai_usage")));
