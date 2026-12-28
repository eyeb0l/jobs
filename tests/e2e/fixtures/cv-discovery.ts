import path from "node:path";

const dir = process.env.JOBS_DATA_DIR;
if (!dir || !/^e2e-\d+$/.test(path.basename(dir)) || path.dirname(path.resolve(dir)) !== path.resolve(".data") ||
    process.env.JOBS_AI_PROVIDER !== "mock" || process.env.JOBS_KEY_FILE) {
  throw new Error("CV discovery fixtures require the managed mock database.");
}
const { run, tx } = await import("../../../src/lib/db");
const { insertJob } = await import("../../../src/lib/jobs");
const { getConfig, saveConfig } = await import("../../../src/lib/settings");
const { searchKeywords } = await import("../../../src/lib/sources");
const source = "cv-fixture";
const command = process.argv[2];
if (command === "terms") {
  console.log(JSON.stringify(searchKeywords()));
} else {
  tx(() => {
    run("DELETE FROM jobs WHERE source = ?", source);
    if (command === "clean") {
      run("DELETE FROM settings WHERE key = 'meta:cv_transfer'");
      saveConfig(c => { c.search = JSON.parse(process.argv[3]); });
      return;
    }
    console.log(JSON.stringify(getConfig().search));
    const add = (title: string, description: string, prescore: number) =>
      insertJob({ source, externalId: title, title, company: "Kestrel House", location: "Belfast", remote: "hybrid", url: null, description },
        { prescore, locationOk: true, filterReason: null, coverLetterRequested: false });
    add("Data Analyst", "Oversee catering and arrange travel for visitors.", 82);
    add("Service Improvement Officer", "Build Power BI dashboards using SQL and Python. Prepare a monthly KPI pack for the board.", 11);
    add("Operations Coordinator", "Reporting in Excel and SQL.", 27);
    add("Insight Coordinator", "Provide management information reporting for the finance director.", 6);
    add("Planning Partner", "Produce a dashboard every week for managers across our branches.", 5);
  });
}
