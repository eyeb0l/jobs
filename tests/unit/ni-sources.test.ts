import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { emptyCv, emptyProfile } from "../../src/lib/types";
import { ukDate } from "../../src/lib/text";
import { fetchJobApplyNI } from "../../src/lib/sources/ni";

const dir = mkdtempSync(join(tmpdir(), "jobs-ni-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
const { db } = await import("../../src/lib/db");
const { findByUrl } = await import("../../src/lib/jobs");
const { saveCv, saveProfile } = await import("../../src/lib/profile");
const { getConfig, saveConfig } = await import("../../src/lib/settings");
const { runFetch, lastRun } = await import("../../src/lib/sources");
const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const search = (ids: number[]) => ids.map((id) =>
  `<h2 class="card-title"><a href=/Vacancy/VacancyDetail?Id=${id}&amp;Keyword=officer>Officer</a></h2>`).join("");
const today = ukDate().split("-").reverse().join("/");
function detail(id: number, company = "Test &amp; Co", area = "Co Tyrone", posted = today) {
  return `<div class="card"><div class="card-header"><h1>Officer ${id}</h1></div>
    <div class="col-md-8"><h2 class="card-title"><a>${company}</a></h2>
    <h3>Job description</h3><p>Hybrid role</p><h4>Essential Skills</h4><ul><li>Writing &amp; research</li></ul></div>
    <dl><dt>Vacancy ID</dt><dd>${id}</dd><dt>Area</dt><dd>${area}</dd>
    <dt>Job ref.</dt><dd>IRC123456</dd><dt>Published date</dt><dd>${posted}</dd>
    <dt>Closing date</dt><dd>04/03/2099</dd><dt>Salary</dt><dd>&#xA3;30,000</dd></dl>
    <a href="https://other.invalid/apply">Apply Direct</a></div>`;
}
const nicsUrl = "https://irecruit-ext.hrconnect.nigov.net/jobs/vacancies-details.aspx?ID=12345678-1234-1234-1234-123456789abc";
const nics = `<div class="jobs-story"><h2><a href="${nicsUrl}">IRC123456 - Policy Officer</a></h2>
  <p><strong>REF: </strong>IRC123456</p><p><strong>DEPARTMENT: </strong>Test Department</p>
  <p><strong>LOCATION: </strong>Belfast</p><span class="jobs-date">Closing Date: Friday 04 March 2099</span></div>`;
const hsc = `<select id="SearchOrgID"><option value="7">Example Trust</option></select>
  <article class="job-result" data-id="42"><h2><a href="/Job/42/payroll-officer">Payroll Officer</a></h2>
  <a href="/Organisation/Detail/7?slug=payroll-officer"></a><span class="job-ref">Ref: 200</span>
  <ul class="job-overview"><li><strong>Location:</strong> Hospital</li><li>Contract Type: Permanent</li></ul>
  <div class="job-closing">Closing: Tue, 3 April 2099 2:00 PM</div></article>`;

const calls: string[] = [];
beforeEach(() => {
  db().exec("DELETE FROM jobs; DELETE FROM settings; DELETE FROM profile; DELETE FROM cv; DELETE FROM fetch_runs;");
  calls.length = 0;
  globalThis.fetch = async (input, init) => {
    assert.equal(init?.redirect, "error");
    const url = new URL(String(input));
    calls.push(url.href);
    switch (url.pathname) {
      case "/Search": return new Response(hsc);
      case "/jobs/vacancies.aspx": return new Response(nics);
      case "/jobs/vacancies-details.aspx": return new Response('<div class="jobs-blurb">Policy research</div>');
      case "/": return new Response(search([1, 2, 3, 4, 5]));
      case "/Vacancy/VacancyDetail": {
        const id = Number(url.searchParams.get("Id"));
        return new Response(id === 2 ? detail(id, "NICS") : id === 3 ? detail(id, "Other", "Republic of Ireland")
          : id === 4 ? detail(id, "Other", "Belfast", "12/02/2002") : detail(id));
      }
      default: throw new Error("Unexpected request");
    }
  };
  saveConfig((c) => {
    c.search.includeRemote = false;
    c.ai.autoScore = false;
  });
});

test("NI feeds are opt-in and JobApplyNI needs a keyword", async () => {
  for (const name of ["jobapplyni", "hscni", "nics"] as const) assert.equal(getConfig().sources[name].enabled, false);
  assert.deepEqual((await runFetch("schedule")).sources, []);
  saveConfig((c) => { c.sources.jobapplyni.enabled = true; });
  assert.equal((await runFetch("manual")).sources[0].skipped, "No search keywords");
  assert.deepEqual(calls, []);
});

test("manual and scheduled discovery share filters, date handling and competition deduplication", async () => {
  saveProfile({ ...emptyProfile(), targetTitles: ["Engineer"], excludeKeywords: ["Officer 5"] });
  saveConfig((c) => {
    c.search.keywords = ["officer", "HR & policy"];
    c.sources.jobapplyni.enabled = c.sources.nics.enabled = c.sources.hscni.enabled = true;
  });
  const first = await runFetch("manual");
  assert.equal(first.added, 3, JSON.stringify(first.sources));
  assert.equal(first.sources[0].outOfArea, 1);
  assert.equal(first.sources[0].tooOld, 1);
  assert.equal(first.sources[0].excluded, 1);
  assert.equal(first.sources[1].duplicates, 1);
  assert.equal(calls.filter((url) => url.includes("VacancyDetail")).length, 5);
  assert.ok(calls.includes("https://www.jobapplyni.com/?keyword=HR+%26+policy&DoSearch=true"));
  assert.ok(calls.includes("https://jobs.hscni.net/Search"));
  const job = findByUrl("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=1")!;
  assert.equal(job.remote, "hybrid");
  assert.equal(job.company, "Test & Co");
  assert.equal(job.salaryText, "£30,000");
  assert.equal(job.closingDate, "2099-03-04");
  assert.match(job.description, /Writing & research/);
  assert.doesNotMatch(job.description, /Apply Direct/);
  const trust = findByUrl("https://jobs.hscni.net/Job/42/payroll-officer")!;
  assert.equal(trust.company, "Example Trust");
  assert.equal(trust.closingDate, "2099-04-03");
  assert.equal(trust.contractType, "Permanent");
  assert.equal(trust.descriptionTruncated, true);
  calls.length = 0;
  const second = await runFetch("schedule");
  assert.equal(second.added, 0);
  assert.ok(!calls.includes("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=2"));
  assert.deepEqual(second.sources.map((s) => s.duplicates), [2, 1, 1]);
  assert.equal(lastRun()?.trigger, "schedule");
});

test("a fetch skips excluded job titles but keeps adverts that only mention them", async () => {
  saveProfile({ ...emptyProfile(), targetTitles: ["Officer"], excludeTitles: ["payroll officer", "research"] });
  saveConfig((c) => { c.sources.nics.enabled = c.sources.hscni.enabled = true; });
  const run = await runFetch("manual");
  assert.equal(run.added, 1, JSON.stringify(run.sources));
  assert.equal(run.sources.reduce((n, s) => n + s.excluded, 0), 1);
  assert.match(findByUrl(nicsUrl)!.description, /Policy research/);
  assert.equal(findByUrl("https://jobs.hscni.net/Job/42/payroll-officer"), null);
});

test("site errors are isolated and the public boards use local profile relevance", async () => {
  saveProfile({ ...emptyProfile(), targetTitles: ["Policy Officer"] });
  saveConfig((c) => { c.sources.nics.enabled = c.sources.hscni.enabled = true; });
  const serve = globalThis.fetch;
  globalThis.fetch = (url, init) => String(url).includes("jobs.hscni.net")
    ? Promise.resolve(new Response("<h1>Unexpected page</h1>")) : serve(url, init);
  const run = await runFetch("manual");
  assert.match(run.sources[1].error!, /Could not read HSCNI/);
  assert.equal(run.added, 1);
  const job = findByUrl(nicsUrl)!;
  assert.equal(job.company, "Test Department");
  assert.equal(job.title, "Policy Officer");
  assert.match(job.description, /Policy research/);
  assert.equal(job.postedAt, null);
  assert.equal(job.closingDate, "2099-03-04");
});

test("bound detail requests, reject mismatched and expired adverts and keep partial successes", async () => {
  const ids: number[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      return new Response(search(Array.from({ length: 10 }, (_, i) => i + (url.searchParams.get("keyword") === "first" ? 1 : 11))) +
        '<h2 class="card-title"><a href="https://other.invalid/Vacancy/VacancyDetail?Id=123">Ignore</a></h2>');
    }
    const id = Number(url.searchParams.get("Id"));
    ids.push(id);
    return new Response(id === 1 ? detail(99) : id === 11 ? detail(id).replace("2099", "2001") : detail(id));
  };
  const batch = await fetchJobApplyNI(["first", "second"], () => false);
  assert.deepEqual(ids.slice(0, 4), [1, 11, 2, 12]);
  assert.equal(ids.length, 10);
  assert.equal(batch.jobs.length, 8);
  assert.ok(batch.warning);
  globalThis.fetch = async () => new Response('<h1 class="mb-3">0 jobs in Any Sector</h1>');
  assert.equal((await fetchJobApplyNI(["none"], () => false)).jobs.length, 0);
});

test("JobApplyNI advances past rejected results without exceeding the detail limit", async () => {
  saveConfig((c) => {
    c.search.keywords = ["first", "second"];
    c.sources.jobapplyni.enabled = true;
  });
  const requests: number[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      const offset = url.searchParams.get("keyword") === "first" ? 1 : 11;
      return new Response(search(Array.from({ length: 10 }, (_, i) => offset + i)));
    }
    const id = Number(url.searchParams.get("Id"));
    requests.push(id);
    return new Response(detail(id, "Example", id === 7 ? "Belfast" : "Republic of Ireland"));
  };
  assert.equal((await runFetch("manual")).sources[0].outOfArea, 10);
  assert.equal(requests.length, 10);
  requests.length = 0;
  assert.equal((await runFetch("schedule")).added, 1);
  assert.ok(requests.length <= 10);
  assert.ok(findByUrl("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=7"));
});

test("a due scheduler tick can match local feeds on skills alone", async (t) => {
  const { startScheduler } = await import("../../src/lib/scheduler");
  const timer = t.mock.method(globalThis, "setTimeout");
  const interval = t.mock.method(globalThis, "setInterval");
  startScheduler();
  const first = timer.mock.calls[0];
  clearTimeout(first.result);
  clearInterval(interval.mock.calls[0].result);
  const tick = first.arguments[0] as () => Promise<void>;
  timer.mock.restore();
  interval.mock.restore();
  saveCv({ ...emptyCv(), skills: ["policy", "research", "officer"].map((name) => ({ id: name, name, category: "" })) });
  saveConfig((c) => { c.sources.jobapplyni.enabled = true; });
  await tick();
  assert.equal(lastRun(), null);
  saveConfig((c) => { c.sources.nics.enabled = true; });
  await tick();
  assert.equal(lastRun()?.trigger, "schedule");
  assert.ok(findByUrl(nicsUrl));
  assert.ok(calls.every((url) => url.startsWith("https://irecruit-ext.hrconnect.nigov.net/")));
  await tick();
  assert.equal(calls.length, 2);
});

test("distinct HSCNI posts at the same trust can share a title", async () => {
  saveConfig((c) => { c.sources.hscni.enabled = true; c.search.keywords = ["Payroll Officer"]; });
  const other = hsc.replaceAll("42", "43").replace("Ref: 200", "Ref: 201").replace("Hospital", "Clinic");
  globalThis.fetch = async () => new Response(hsc + other);
  assert.equal((await runFetch("manual")).added, 2);
  assert.match(findByUrl("https://jobs.hscni.net/Job/43/payroll-officer")!.location!, /Clinic/);
  const repeat = await runFetch("schedule");
  assert.equal(repeat.added, 0);
  assert.equal(repeat.sources[0].duplicates, 2);
});

test("changing the first unvisited JobApplyNI result does not restart the queue", async () => {
  saveConfig((c) => {
    c.search.keywords = ["first", "second"];
    c.sources.jobapplyni.enabled = true;
  });
  let replacement = 700;
  let requests = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      return new Response(search(url.searchParams.get("keyword") === "first"
        ? [1, 2, 3, 4, 5, replacement, 7, 8, 9, 10]
        : [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]));
    }
    requests++;
    const id = Number(url.searchParams.get("Id"));
    return new Response(detail(id, "Example", id === 8 ? "Belfast" : "Republic of Ireland"));
  };
  assert.equal((await runFetch("manual")).added, 0);
  assert.equal(requests, 10);
  replacement++;
  requests = 0;
  assert.equal((await runFetch("schedule")).added, 1);
  assert.ok(requests <= 10);
  assert.ok(findByUrl("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=8"));
});

for (const port of ["", ":443"]) test(`manual HSCNI saves distinguish posts with the same trust and title (port ${port || "implicit"})`, async () => {
  const { saveImportedJob } = await import("../../src/lib/capture");
  const manual = (id: string, suffix = "") => saveImportedJob({
    source: "manual", externalId: null, url: `https://jobs.hscni.net${suffix}/Job/${id}/payroll-officer`,
    company: "Example Trust", title: "Payroll Officer", description: "Payroll", remote: "unknown", location: "Belfast",
  });
  const saved = manual("42", port);
  assert.equal(saved.duplicate, false);
  saveConfig((c) => { c.sources.hscni.enabled = true; c.search.keywords = ["Payroll Officer"]; });
  const other = hsc.replaceAll("42", "43").replace("Ref: 200", "Ref: 201").replace("Hospital", "Clinic");
  globalThis.fetch = async () => new Response(hsc + other);
  const first = await runFetch("manual");
  assert.equal(first.added, 1);
  assert.equal(first.sources[0].duplicates, 1);
  assert.equal((await runFetch("schedule")).added, 0);
  assert.deepEqual(manual("42"), { ...saved, duplicate: true });
  assert.notEqual(manual("43").id, saved.id);
  assert.equal(manual("44").duplicate, false);
  assert.equal(manual("45", port).duplicate, false);
});

test("a failed JobApplyNI keyword page cannot reset progress on the complete results", async () => {
  saveConfig((c) => {
    c.search.keywords = ["first", "second"];
    c.sources.jobapplyni.enabled = true;
  });
  let partial = false;
  let requests = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      const second = url.searchParams.get("keyword") === "second";
      if (second && partial) return new Response(null, { status: 503 });
      return new Response(search(Array.from({ length: 10 }, (_, i) => i + (second ? 11 : 1))));
    }
    requests++;
    const id = Number(url.searchParams.get("Id"));
    return new Response(detail(id, "Example", id === 18 ? "Belfast" : "Republic of Ireland"));
  };
  assert.equal((await runFetch("manual")).added, 0);
  assert.equal(requests, 10);
  partial = true;
  requests = 0;
  assert.ok((await runFetch("schedule")).sources[0].warning);
  assert.equal(requests, 10);
  partial = false;
  requests = 0;
  assert.equal((await runFetch("schedule")).added, 1);
  assert.ok(requests <= 10);
  assert.ok(findByUrl("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=18"));
});

test("an empty or shorter keyword page cannot starve other JobApplyNI results", async () => {
  saveConfig((c) => {
    c.search.keywords = ["0", "1", "2", "3", "4"];
    c.sources.jobapplyni.enabled = true;
  });
  let round = 0;
  let requests = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      const index = Number(url.searchParams.get("keyword"));
      const length = [1, 3, 10, 10, round === 1 ? 0 : 10][index];
      return new Response(length ? search(Array.from({ length }, (_, i) => 10 * index + i + 1))
        : '<h1 class="mb-3">0 jobs in Any Sector</h1>');
    }
    requests++;
    const id = Number(url.searchParams.get("Id"));
    return new Response(detail(id, "Example", id === 24 ? "Belfast" : "Republic of Ireland"));
  };
  for (; round < 3; round++) {
    requests = 0;
    await runFetch("schedule");
    assert.equal(requests, 7);
  }
  assert.ok(findByUrl("https://www.jobapplyni.com/Vacancy/VacancyDetail?Id=24"));
});

test("JobApplyNI recognises a competition saved first from the Civil Service board", async () => {
  saveConfig((c) => { c.search.keywords = ["officer"]; c.sources.nics.enabled = true; });
  assert.equal((await runFetch("manual")).added, 1);
  saveConfig((c) => { c.sources.jobapplyni.enabled = true; });
  const serve = globalThis.fetch;
  calls.length = 0;
  globalThis.fetch = (input, init) => new URL(String(input)).pathname === "/"
    ? Promise.resolve(new Response(`<div class="card">${search([2])}<p class="h5">NICS</p>
        <dl><dt>Vacancy ID</dt><dd>2</dd><dt>Job ref.</dt><dd>IRC123456</dd></dl></div>`))
    : serve(input, init);
  assert.equal((await runFetch("schedule")).sources[0].duplicates, 1);
  assert.ok(!calls.some((url) => url.includes("VacancyDetail")));
});

test("NICS advances past rejected summaries to find a skills-only match in later details", async () => {
  saveConfig((c) => { c.sources.nics.enabled = true; });
  saveCv({ ...emptyCv(), skills: ["analysis", "drafting", "negotiation"].map((name) => ({ id: name, name, category: "" })) });
  const listings = Array.from({ length: 13 }, (_, i) => nics
    .replaceAll("IRC123456", "IRC" + (100000 + i))
    .replace("123456789abc", String(i).padStart(12, "0")));
  const target = nicsUrl.replace("123456789abc", "000000000012");
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/jobs/vacancies.aspx")) return new Response(listings.join(""));
    requests.push(url);
    return new Response(`<div class="jobs-blurb">${url === target ? "Analysis, drafting and negotiation" : "Other duties"}</div>`);
  };
  assert.equal((await runFetch("manual")).added, 0);
  assert.equal(requests.length, 12);
  assert.ok(!requests.includes(target));
  requests.length = 0;
  assert.equal((await runFetch("schedule")).added, 1);
  assert.equal(requests[0], target);
  assert.ok(requests.length <= 12);
  assert.match(findByUrl(target)!.description, /Analysis, drafting and negotiation/);
  requests.length = 0;
  assert.equal((await runFetch("manual")).added, 0);
  assert.ok(!requests.includes(target));
});

test("scheduled JobApplyNI searches share the request budget with adverts", async () => {
  saveConfig(c => {
    c.search.cvDiscovery = c.search.broadDiscovery = true;
    c.sources.jobapplyni.enabled = true;
  });
  const requests: string[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    const page = Number(url.searchParams.get("CurrentPage"));
    const id = Number(url.searchParams.get("Id"));
    requests.push(page ? `page ${page}` : `advert ${id}`);
    if (requests.length > 12) return new Response(null, { status: 403 });
    if (!page) return new Response(detail(id));
    return new Response(search(Array.from({ length: 10 }, (_, i) => (page - 1) * 10 + i + 1)) +
      (page < 3 ? '<div class="paginationBar"><a class="page-link">Next</a></div>' : ""));
  };

  const [first] = (await runFetch("schedule")).sources;
  assert.equal(first.warning, undefined);
  assert.equal(first.added, 10);
  assert.equal(requests.length, 12);
  requests.length = 0;
  const [second] = (await runFetch("schedule")).sources;
  assert.equal(second.warning, undefined);
  assert.equal(second.added, 10);
  assert.deepEqual(requests.slice(0, 3), ["page 2", "page 3", "advert 11"]);
  assert.equal(requests.length, 12);
});

test("all-sector JobApplyNI advances past the first page and resumes deferred details", async () => {
  const seen = new Set(Array.from({ length: 11 }, (_, i) => String(i + 1)));
  const requests: number[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      assert.equal(url.searchParams.has("keyword"), false);
      const page = Number(url.searchParams.get("CurrentPage"));
      requests.push(page);
      return new Response(search(Array.from({ length: 10 }, (_, i) => (page - 1) * 10 + i + 1)) +
        (page < 3 ? '<div class="paginationBar"><a class="page-link">Next</a></div>' : ""));
    }
    const id = url.searchParams.get("Id")!;
    seen.add(id);
    return new Response(detail(Number(id)));
  };
  const first = await fetchJobApplyNI([], id => seen.has(id), true);
  assert.equal(first.duplicates, 11);
  assert.equal(first.jobs.length, 9);
  assert.equal((await fetchJobApplyNI([], id => seen.has(id), true)).jobs.length, 10);
  assert.equal(seen.size, 30);
  assert.deepEqual(requests, [1, 2, 3, 3]);
});

test("all-sector searches progress when filtered adverts fill the detail allowance", async () => {
  const visits: number[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/") {
      if (url.searchParams.get("CurrentPage") === "2") return new Response(search([26]));
      return new Response(search(Array.from({ length: 25 }, (_, i) => i + 1)) +
        '<div class="paginationBar"><a class="page-link">Next</a></div>');
    }
    const id = Number(url.searchParams.get("Id"));
    visits.push(id);
    return new Response(detail(id));
  };
  // None become known because they are outside the selected salary range.
  for (let run = 0; run < 3; run++) await fetchJobApplyNI([], () => false, true);
  assert.deepEqual(visits, Array.from({ length: 26 }, (_, i) => i + 1));
});
