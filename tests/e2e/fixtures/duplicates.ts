import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Duplicate fixtures require the local Playwright database, mock AI and its own test key.");
}
const { all, run } = await import("../../../src/lib/db");
const { insertJob, saveMatch } = await import("../../../src/lib/jobs");
const { setStatus } = await import("../../../src/lib/applications");

const FULL = `Harbour Mills is hiring for its planning office at Belfast harbour. You will track orders from arrival to dispatch, report weekly on delays and agree fixes with depot managers.
The role covers stock records, supplier invoices and the monthly performance pack. You will use SQL and spreadsheets every day, and present findings to the operations board.
We provide training, a pension and twenty five days of leave. Working patterns are flexible, with two days a week from home after the first three months.`;
const PAYROLL = `Lough Logistics needs a payroll officer to run weekly and monthly pay for four hundred drivers and warehouse staff.
You will process starters and leavers, check timesheets against rotas, answer pay queries and submit returns to HMRC on time.
Experience with Sage payroll is useful. The post is based at our Belfast depot and reports to the finance manager.`;
const PREFIX = "dedupe-fixture:";
let n = 0;
function add(source: string, title: string, company: string, description: string, change: Record<string, unknown> = {}, triage: "new" | "saved" = "new", prescore = 64) {
  const id = String(5120000 + ++n);
  const url = source === "adzuna" ? `https://www.adzuna.co.uk/jobs/details/${id}` : source === "reed" ? `https://www.reed.co.uk/jobs/advert/${id}` : `https://careers.example/roles/${id}`;
  return insertJob({
    source, externalId: PREFIX + id, url, applyUrl: url, title, company, location: "Belfast", remote: "unknown", contractType: "permanent",
    salaryMin: 32000, salaryMax: 36000, salaryCurrency: "GBP", postedAt: new Date(Date.now() - n * 3600_000).toISOString(),
    closingDate: new Date(Date.now() + 14 * 86400_000).toISOString(), description, ...change,
  }, { triage, prescore, locationOk: true, filterReason: null, coverLetterRequested: null });
}
const snippet = (text: string) => ({ description: text.slice(0, 280) + "…", descriptionTruncated: true });

const ids: Record<string, string> = {};
const command = process.argv[2];
if (command === "seed") {
  run("DELETE FROM jobs WHERE external_id LIKE ?", PREFIX + "%");
  ids.snippet = add("adzuna", "Operations Analyst - Belfast (Hybrid)", "Harbour Mills Northern Ireland Ltd", FULL, { ...snippet(FULL), location: "Belfast, County Antrim" }, "new", 71);
  ids.reed = add("reed", "Operations Analyst", "The Harbour Mills Group", FULL, {}, "saved");
  ids.assessed = add("greenhouse", "Operations Analyst (Ref: OPS-114)", "Harbour Mills", FULL);
  saveMatch({ id: ids.assessed, description: FULL }, { score: 82, verdict: "strong", headline: "Your reporting work fits this role.", strengths: [], gaps: [], hardBlockers: [],
    requirementsListed: 5, requirementsEvidenced: 4, locationFit: "good", locationNote: "Belfast", seniorityFit: "match", salaryNote: null,
    coverLetterRequested: false, applicationNotes: null }, "mock");
  // A separate vacancy: the same title and employer in another city.
  ids.derry = add("reed", "Operations Analyst", "Harbour Mills", FULL, { location: "Derry" });
  ids.tracked = add("adzuna", "Payroll Officer", "Lough Logistics", PAYROLL, snippet(PAYROLL));
  setStatus(ids.tracked, "applied");
  ids.payroll = add("reed", "Payroll Officer – Permanent / Full Time", "Lough Logistics Ltd", PAYROLL, { location: "Belfast BT3" });
  const long = "Regional Learning and Organisational Development Business Partner for Community Services";
  ids.long = add("reed", long, "Northern Community Services and Supported Housing Partnership", "", { location: "Belfast" });
  ids.vague = add("adzuna", long, "Northern Community Services and Supported Housing Partnership", "", { location: null, salaryMin: null, salaryMax: null });
} else if (command === "many") {
  // One more pair than fits on a page. The first is the oldest, so it comes last.
  const posts = ["Accounts", "Admissions", "Archive", "Benefits", "Building", "Catering", "Claims", "Compliance", "Contracts", "Customer", "Data", "Estates", "Events",
    "Finance", "Fleet", "Grants", "Housing", "Library", "Licensing", "Marketing", "Outreach", "Planning", "Procurement", "Records", "Safety", "Training"];
  for (const [i, post] of posts.entries()) {
    for (const source of ["reed", "adzuna"]) {
      const id = add(source, `${post} Officer`, "Lagan Services", FULL);
      run("UPDATE jobs SET created_at = ? WHERE id = ?", new Date(Date.now() - (posts.length - i) * 60_000).toISOString(), id);
    }
  }
} else if (command === "track") {
  setStatus(process.argv[3]!, "preparing");
} else if (command === "read") {
  for (const row of all<{ id: string; triage: string }>("SELECT id, triage FROM jobs WHERE external_id LIKE ?", PREFIX + "%")) ids[row.id] = row.triage;
} else if (command === "clean") {
  run("DELETE FROM jobs WHERE external_id LIKE ? OR company LIKE 'Dedupe Test%'", PREFIX + "%");
} else throw new Error("Unknown command.");
console.log(JSON.stringify(ids));
