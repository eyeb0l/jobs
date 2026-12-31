import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("Browsing fixtures require the local Playwright database, mock AI and its own test key.");
}
const { get, run, tx } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
const { setStatus } = await import("../../../src/lib/applications");
const { createDocument } = await import("../../../src/lib/documents");
const { masterCv } = await import("../../../src/lib/cv/master");
const { getProfile, getCv, saveProfile } = await import("../../../src/lib/profile");
const { ukDayStart } = await import("../../../src/lib/text");

const source = "browsing-fixture";
const seed = process.argv[2];
const add = (title: string, n: number) => insertJob({
  source, externalId: String(n), title, company: "Studio", location: "Belfast", remote: "hybrid",
  url: `https://careers.example/role/${n}`, description: "Synthetic vacancy for browsing checks.",
  postedAt: new Date(Date.UTC(2025, 0, n)).toISOString(),
}, { prescore: 75, filterReason: null, coverLetterRequested: false, locationOk: true });

async function seedJobs() {
  if (seed === "calls") return get<{ calls: number }>("SELECT COUNT(*) AS calls FROM ai_usage");
  run("DELETE FROM jobs WHERE source = ?", source);
  if (seed === "unchecked") {
    const { jobFromCapture, CaptureSchema } = await import("../../../src/lib/capture");
    const { assessJob } = await import("../../../src/lib/matching/assess");
    const description = "Work with the Belfast exhibitions team to coordinate bookings, meet visiting artists and manage the gallery diary. " +
      "Help the team to prepare exhibits and keep accurate records of items on loan and upcoming events.";
    const job = await jobFromCapture(CaptureSchema.parse({
      url: "https://www.nijobs.com/job/900099819", text: description,
      jsonLd: [JSON.stringify({ "@type": "JobPosting", title: "Gallery assistant", description })],
    }));
    const id = insertJob({ ...job, source }, { triage: "saved", prescore: 75, filterReason: null, coverLetterRequested: null, locationOk: true });
    const result = await assessJob(id);
    if (!result.ok) throw new Error(result.error);
    return { id };
  }
  if (seed === "pages") {
    tx(() => {
      for (let i = 1; i <= 201; i++) add(`Northstar ${i}`, i);
    });
    const app = add("Studio assistant", 202);
    setStatus(app, "applied");
    run("UPDATE applications SET next_action = 'Arrange a call', next_action_at = '2020-01-01' WHERE job_id = ?", app);
    add("Long title " + "A".repeat(140), 203);
  }
  if (seed === "titles") {
    add("Quillmark Sales Manager", 1);
    add("Quillmark Data Analyst", 2);
    run("UPDATE jobs SET triage = 'saved' WHERE id = ?", add("Quillmark Office Manager", 3));
  }
  if (seed === "clean") saveProfile({ ...getProfile(), excludeTitles: [] });
  if (seed === "deadlines" || seed === "comparison") {
    const today = new Date();
    function saved(title: string, day: number | null, n: number) {
      const id = add(title, n);
      run("UPDATE jobs SET triage = 'saved', closing_date = ?, description = ? WHERE id = ?",
        day === null ? null : ukDayStart(today, day), "Check the Blueglass accounts and prepare reports.", id);
      return id;
    }
    const finance = saved("Finance assistant", 1, 1);
    run("UPDATE jobs SET salary_text = ?, contract_type = ? WHERE id = ?", "£28,000", "Permanent", finance);
    setStatus(saved("Ledger clerk", 0, 2), "preparing");
    setStatus(saved("Payroll officer", 0, 3), "applied");
    saved("Contract analyst", -1, 4);
    const grants = saved("Grants officer", null, 5);
    run("UPDATE jobs SET description = description || ? WHERE id = ?", " Please send a cover letter.", grants);
    saved("Audit associate", 7, 6);
    if (seed === "comparison") {
      const { assessJob } = await import("../../../src/lib/matching/assess");
      run("UPDATE jobs SET description = description || ? WHERE id = ?", " Build reports using Power BI and SQL.", finance);
      // Two existing mock assessments. Only the first still matches its advert.
      for (const id of [finance, grants]) {
        const result = await assessJob(id);
        if (!result.ok) throw new Error(result.error);
      }
      run("UPDATE jobs SET description = description || ? WHERE id = ?", " Excel is now essential.", grants);
    }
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
console.log(JSON.stringify(await seedJobs()));
