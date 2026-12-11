import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Browsing fixtures require the local Playwright database, mock AI and its own test key.");
}
const { run, tx } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
const { setStatus } = await import("../../../src/lib/applications");
const { createDocument } = await import("../../../src/lib/documents");
const { masterCv } = await import("../../../src/lib/cv/master");
const { getProfile, getCv } = await import("../../../src/lib/profile");

const source = "browsing-fixture";
const seed = process.argv[2];
const add = (title: string, n: number) => insertJob({
  source, externalId: String(n), title, company: "Studio", location: "Belfast", remote: "hybrid",
  url: `https://careers.example/role/${n}`, description: "Synthetic vacancy for browsing checks.",
  postedAt: new Date(Date.UTC(2025, 0, n)).toISOString(),
}, { prescore: 75, filterReason: null, coverLetterRequested: false, locationOk: true });

function seedJobs() {
  run("DELETE FROM jobs WHERE source = ?", source);
  if (seed === "pages") {
    tx(() => {
      for (let i = 1; i <= 201; i++) add(`Northstar ${i}`, i);
    });
    const app = add("Studio assistant", 202);
    setStatus(app, "applied");
    run("UPDATE applications SET next_action = 'Arrange a call', next_action_at = '2020-01-01' WHERE job_id = ?", app);
    add("Long title " + "A".repeat(140), 203);
  }
  if (seed === "editor") {
    const doc = masterCv(getCv().cv, getProfile());
    doc.summary = { ...doc.summary, origin: "ai", text: "Check this statement. ".repeat(14),
      flags: [{ severity: "warning", kind: "new_term", message: "Review the source wording." }] };
    doc.gaps = ["A training example"];
    return { id: createDocument(add("Editor test", 1), doc, "mock") };
  }
  return {};
}
console.log(JSON.stringify(seedJobs()));
