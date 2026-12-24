import path from "node:path";
import type { TailoredCv } from "../../../src/lib/cv/doc-types";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Bulk-apply fixtures require the local Playwright database, mock AI and its own test key.");
}
const { all, get, run, tx } = await import("../../../src/lib/db");
const { getDocument, updateDocument } = await import("../../../src/lib/documents");
const { insertJob } = await import("../../../src/lib/jobs");

const source = "bulk-fixture";
const [command, title] = process.argv.slice(2);

/** Newest pack entry for a seeded job. */
const entry = () => get<{ rowid: number; document_id: string | null }>(
  `SELECT i.rowid, i.document_id FROM bulk_apply_items i JOIN jobs j ON j.id = i.job_id
   WHERE j.source = ? AND j.title = ? ORDER BY i.queued_at DESC LIMIT 1`, source, title!)!;

function clean() {
  run("DELETE FROM jobs WHERE source = ?", source);
  run("DELETE FROM bulk_apply_batches WHERE id NOT IN (SELECT batch_id FROM bulk_apply_items)");
}

switch (command) {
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
          description: "Synthetic vacancy for bulk-apply checks. Essential: SQL and Power BI.",
        }, { prescore: 80 - i, filterReason: null, coverLetterRequested: !!job.letter, locationOk: true });
      }
    });
    break;
  // Hold an entry mid-generation, then settle it, to watch the page update without reloading.
  case "running":
    run("UPDATE bulk_apply_items SET status = 'running' WHERE rowid = ?", entry().rowid);
    break;
  case "failed":
    run("UPDATE bulk_apply_items SET status = 'failed', document_id = NULL, error = 'OpenAI rate limit or quota reached. Try again shortly.' WHERE rowid = ?", entry().rowid);
    break;
  case "flag": {
    const doc = getDocument(entry().document_id!)!;
    const content = structuredClone(doc.content) as TailoredCv;
    content.summary = { ...content.summary, origin: "ai", flags: [{ kind: "ai_unsupported", severity: "error", message: "Fact-check: synthetic unsupported claim." }] };
    updateDocument(doc.id, content);
    break;
  }
  case "clean":
    clean();
    break;
  case "calls":
    break;
  default:
    throw new Error(`Unknown command ${command}`);
}
console.log(JSON.stringify({ calls: all("SELECT 1 FROM ai_usage WHERE task = 'cv_tailor'").length }));
