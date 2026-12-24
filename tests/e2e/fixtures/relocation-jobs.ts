import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Relocation fixtures require the local Playwright database, mock AI and its own test key.");
}
const { run, tx } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
const { getProfile, saveProfile } = await import("../../../src/lib/profile");
const { emptyProfile } = await import("../../../src/lib/types");

const source = "relocation-fixture";
let n = 0;
const add = (title: string, company: string, location: string, remote: "onsite" | "hybrid" | "remote", description = "Synthetic vacancy for relocation checks.") =>
  insertJob({ source, externalId: String(++n), title, company, location, remote, url: `https://careers.example/move/${n}`, description },
    { prescore: 72, filterReason: null, coverLetterRequested: false, locationOk: true });

tx(() => {
  run("DELETE FROM jobs WHERE source = ?", source);
  if (process.argv[2] === "clean") {
    const { relocation, relocationLocations, relocationSupport, relocationTimeline, willingToRelocate } = emptyProfile();
    saveProfile({ ...getProfile(), relocation, relocationLocations, relocationSupport, relocationTimeline, willingToRelocate });
    return;
  }
  add("Lagan analyst", "Harbourline", "Belfast", "hybrid");
  add("Forth analyst", "Harbourline", "Leith, Edinburgh", "hybrid", "Reporting for a port operator, two days a week in Leith. We offer a relocation package for the right person.");
  add("Thames analyst", "Harbourline", "London", "onsite", "Reporting for a port operator. We do not offer relocation support.");
  add("Anywhere analyst", "Harbourline", "Remote (UK)", "remote");
  for (let i = 1; i <= 26; i++) add(`Clyde ${i}`, "Quayside", "Glasgow", "onsite");
});
