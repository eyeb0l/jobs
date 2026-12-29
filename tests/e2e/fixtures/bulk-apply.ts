import path from "node:path";
import type { TailoredCv } from "../../../src/lib/cv/doc-types";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Bulk-apply fixtures require the local Playwright database, mock AI and its own test key.");
}
const { all, get, now, run, tx } = await import("../../../src/lib/db");
const { setStatus } = await import("../../../src/lib/applications");
const { createDocument, getDocument, updateDocument } = await import("../../../src/lib/documents");
const { insertJob } = await import("../../../src/lib/jobs");

const source = "bulk-fixture";
const [command, title] = process.argv.slice(2);

const call = "Slipway recruiter call";
const listing = "900009999";
const finder = "nijobfinder:900009999";
const job = () => get<{ id: string }>("SELECT id FROM jobs WHERE source = ? AND title = ?", source, title!)!.id;

/** Newest pack entry for a seeded job. */
const entry = () => get<{ rowid: number; document_id: string | null }>(
  `SELECT i.rowid, i.document_id FROM bulk_apply_items i JOIN jobs j ON j.id = i.job_id
   WHERE j.source = ? AND j.title = ? ORDER BY i.queued_at DESC LIMIT 1`, source, title!)!;

function clean() {
  run("DELETE FROM jobs WHERE source = ? OR (source = 'recruiter' AND title = ?)", source, call);
  run("DELETE FROM auto_apply_attempts WHERE listing IN (?, ?)", listing, finder);
  run("DELETE FROM bulk_apply_batches WHERE id NOT IN (SELECT batch_id FROM bulk_apply_items)");
}

switch (command) {
  case "review":
    clean();
    tx(() => {
      for (let i = 1; i <= 26; i++) {
        insertJob({
          source, externalId: String(i), title: `Bayline officer ${i}`, company: "North Quay", location: "Belfast", remote: "hybrid",
          url: `https://careers.example/bayline/${i}`, closingDate: i === 2 ? "2020-01-01" : null,
          description: "Prepare monthly reports and help with administration.",
        }, { prescore: 100 - i, filterReason: null, coverLetterRequested: false, locationOk: true });
      }
    });
    break;
  case "add-cv": {
    const { masterCv } = await import("../../../src/lib/cv/master");
    const { getProfile, getCv } = await import("../../../src/lib/profile");
    createDocument(job(), masterCv(getCv().cv, getProfile()), "mock");
    break;
  }
  case "delete-cv":
    run("DELETE FROM documents WHERE job_id = ? AND kind = 'cv'", job());
    break;
  case "seed":
    clean();
    tx(() => {
      for (const [i, job] of [
        { title: "Slipway analyst", company: "Lagan Data", closingDate: "2099-03-01" },
        { title: "Slipway reporting officer", company: "Lagan Data" },
        { title: "Slipway planner", company: "Quay Health and Social Care", letter: true },
        { title: "Slipway data steward with a long title that has to wrap on a phone", company: "Foyle Works" },
        { title: "Quayside coordinator", company: "Foyle Works" },
      ].entries()) {
        insertJob({
          source, externalId: String(i), title: job.title, company: job.company, location: "Belfast", remote: "hybrid",
          url: `https://careers.example/advert/${i}`, applyUrl: `https://careers.example/apply/${i}`, closingDate: job.closingDate,
          description: "Synthetic vacancy for bulk-apply checks. Essential: SQL and Power BI." +
            (job.letter ? " Please attach a cover letter." : i === 1 ? " Please provide a supporting statement." : ""),
        }, { prescore: 80 - i, filterReason: null, coverLetterRequested: !!job.letter, locationOk: true });
      }
    });
    // Recorded the same way as in the app. There is no vacancy to tailor a CV to.
    setStatus(insertJob({ source: "recruiter", externalId: null, url: null, title: call, company: "Example Agency", location: null, remote: "unknown", description: "" },
      { prescore: null, filterReason: null, coverLetterRequested: null, locationOk: true }), "screening", { conversation: "agency" });
    break;
  // Hold an entry mid-generation, then settle it, to watch the page update without reloading.
  case "running":
    run("UPDATE bulk_apply_items SET status = 'running' WHERE rowid = ?", entry().rowid);
    break;
  case "failed":
    run("UPDATE bulk_apply_items SET status = 'failed', document_id = NULL, error = 'OpenAI rate limit or quota reached. Try again shortly.' WHERE rowid = ?", entry().rowid);
    break;
  case "no-ai":
    run("UPDATE jobs SET description = 'Attach a cover letter. Do not use AI to write your application.' WHERE id = ?", job());
    break;
  case "warnings":
    for (let i = 0; i < 4; i++) {
      const text = (i % 2 ? "Attach a cover letter. " : "") + "Prepare weekly reports. ".repeat(i < 2 ? 1 : 1_710);
      run("UPDATE jobs SET description = ?, description_truncated = ?, cover_letter_requested = NULL WHERE source = ? AND external_id = ?",
        text, i < 2 ? 1 : 0, source, String(i));
    }
    break;
  case "flag": {
    const doc = getDocument(entry().document_id!)!;
    const content = structuredClone(doc.content) as TailoredCv;
    content.summary = { ...content.summary, origin: "ai", flags: [{ kind: "ai_unsupported", severity: "error", message: "Fact-check: synthetic unsupported claim." }] };
    updateDocument(doc.id, content);
    break;
  }
  case "moved-back":
    setStatus(job(), "applied");
    setStatus(job(), "preparing");
    break;
  case "auto-applied":
    run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, reason, started_at, updated_at)
      VALUES (?, ?, ?, '', '{}', '', 'unknown', 'NIJobs may have received this application. Check My Applications before taking any action. Jobs won’t retry.', ?, ?)`,
      listing, job(), listing, now(), now());
    break;
  case "lost-receipt":
    run("UPDATE jobs SET apply_url = 'https://www.nijobfinder.co.uk/job/900009999/office-manager/' WHERE id = ?", job());
    run(`INSERT INTO auto_apply_attempts (id, job_id, listing, browser_id, rule, basis, state, started_at, updated_at)
      VALUES (?, NULL, ?, '', '{}', '', 'unknown', ?, ?)`, finder, finder, now(), now());
    break;
  case "clean":
    clean();
    break;
  case "calls":
    break;
  default:
    throw new Error(`Unknown command ${command}`);
}
console.log(JSON.stringify({ calls: all("SELECT 1 FROM ai_usage WHERE task = 'cv_tailor'").length }));
