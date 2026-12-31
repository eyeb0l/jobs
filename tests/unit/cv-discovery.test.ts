import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { cvMatcher } from "../../src/lib/matching/cv";
import { CvSchema, emptyCv, emptyProfile } from "../../src/lib/types";
import { jobSearch, jobsHref } from "../../src/lib/job-search";

const dir = mkdtempSync(join(tmpdir(), "jobs-cv-discovery-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
const { db, run } = await import("../../src/lib/db");
const { semanticMatcher } = await import("../../src/lib/matching/semantic");
const { belowSalary } = await import("../../src/lib/matching/salary");
const { insertJob, listJobs, getJob, broadCandidates } = await import("../../src/lib/jobs");
const { getProfile, saveCv, saveProfile } = await import("../../src/lib/profile");
const { getConfig, saveConfig, getMeta, setSecret } = await import("../../src/lib/settings");
const { runFetch, lastRun, searchKeywords } = await import("../../src/lib/sources");
const { cvTerms } = await import("../../src/lib/sources/cv-terms");
const { setStatus } = await import("../../src/lib/applications");
const { adaptiveEvidence } = await import("../../src/lib/matching/adaptive");
const { approveTransfers, discoveryMatcher, suggestTransfers, transferQuote, transferReview, validateTransfers } =
  await import("../../src/lib/matching/transfer");
const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const cv = CvSchema.parse({
  headline: "Market analyst",
  skills: ["SQL", "Power BI", "C++", "C#", "Communication", "sql"].map(name => ({ id: name, name })),
  experience: [{ id: "e", employer: "Private employer", title: "Market analyst",
    bullets: [{ id: "b", text: "Reviewed insurance claims and prepared risk assessments." }] }],
  education: [{ id: "ed", qualification: "Business law" }],
  certifications: [{ id: "c", name: "PRINCE2" }],
  projects: [{ id: "p", bullets: [{ id: "pb", text: "Built reporting dashboards." }] }],
  facts: [{ id: "f", text: "Coordinated volunteer recruitment." }],
});
beforeEach(() => {
  db().exec("DELETE FROM jobs; DELETE FROM ai_usage; DELETE FROM settings; DELETE FROM profile; DELETE FROM cv; DELETE FROM fetch_runs;");
  saveCv(cv);
  saveProfile({ ...emptyProfile(), targetTitles: ["Market analyst"], excludeKeywords: ["door to door"] });
  saveConfig(c => { c.ai.autoScore = false; c.sources.remotive.enabled = false; c.sources.himalayas.enabled = false; });
  globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
});

test("matches distinct, grounded skills and CV phrases without scoring titles or repeated mentions", () => {
  const { match } = cvMatcher(cv);
  assert.equal(cvMatcher(emptyCv()).ready, false);
  assert.equal(match("Private employer. Market analyst. NoSQL and C. Empower BI.").score, 0);
  const office = cvMatcher(CvSchema.parse({ skills: ["Excel", "IT", "Go"].map(name => ({ id: name, name })) }));
  assert.equal(office.match("It helps to excel at this. Give it a go.").score, 0);
  assert.equal(office.match("IT skills, Excel and Go").hits.length, 3);
  assert.equal(match("SQL sql SQL").score, match("SQL").score);
  assert.equal(match("C++ or C#").hits.length, 2);
  assert.equal(match("risk. Assessments").score, 0);
  assert.ok(match("communication").score < 20);
  const evidence = match("Reviewing insurance claims, risk assessment, business law, PRINCE2, reporting dashboards and volunteer recruitment with POWER-BI.");
  assert.deepEqual(new Set(evidence.hits.map(h => h.section)), new Set(["Experience", "Education", "Certifications", "Projects", "Extra facts", "Skills"]));
  assert.ok(evidence.hits.some(h => h.term === "risk assessments" && h.advert === "risk assessment"));
  assert.ok(evidence.hits.some(h => h.term === "Power BI" && h.advert === "POWER-BI"));
  assert.ok(evidence.score > match("Power BI").score);
});

test("skills are opt-in, bounded, ordered and invalidated on edits without falling back to titles", async () => {
  assert.equal(getConfig().search.cvDiscovery, false);
  assert.deepEqual(searchKeywords(), ["Market analyst"]);
  const [sql, bi] = cvTerms(cv);
  assert.equal(cvTerms(cv).length, 5);
  saveConfig(c => {
    c.search.keywords = ["existing"];
    c.search.cvDiscovery = true;
    c.search.cvTermIds = [bi.id, sql.id];
    c.sources.himalayas.enabled = true;
    c.sources.jobapplyni.enabled = true;
  });
  const calls: URL[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    calls.push(url);
    return url.hostname.includes("himalayas") ? Response.json({ jobs: [] }) : new Response('<h1 class="mb-3">0 jobs in Any Sector</h1>');
  };
  const result = await runFetch("schedule");
  assert.ok(result.sources.every(s => !s.error));
  for (const key of ["q", "keyword"]) assert.deepEqual(calls.flatMap(u => u.searchParams.getAll(key)), ["Power BI", "SQL"]);
  assert.doesNotMatch(JSON.stringify(lastRun()), /Power BI|SQL|Private employer|insurance claims/);
  saveCv({ ...cv, skills: [{ ...cv.skills[0], name: "Different skill" }] });
  assert.deepEqual(searchKeywords(), []);
  assert.ok((await runFetch("manual")).sources.every(s => s.skipped));
  assert.equal(calls.length, 4);
  saveConfig(c => { c.search.cvDiscovery = false; });
  assert.deepEqual(searchKeywords(), ["existing"]);
});

test("CV discovery admits unfamiliar roles on broad feeds and preserves exclusions, age, area and dedupe", async () => {
  saveConfig(c => {
    c.sources.greenhouse = { enabled: true, boards: ["test"] };
    c.search.cvDiscovery = true;
  });
  const jobs = ["Review insurance claims", "Unrelated", "door to door with SQL", "Power BI", "SQL", "communication"].map((content, id) => ({
    id, title: id === 1 ? "Market analyst" : "Specialist " + id, content, location: { name: id === 3 ? "Edinburgh" : "Belfast" },
    first_published: id === 4 ? "2000-01-01" : null, absolute_url: "https://example.test/" + id,
  }));
  globalThis.fetch = async () => Response.json({ jobs });
  const first = await runFetch("manual");
  const [s] = first.sources;
  assert.deepEqual([s.added, s.excluded, s.outOfArea, s.tooOld, s.irrelevant], [1, 1, 1, 1, 2]);
  const [job] = listJobs();
  assert.equal(job.title, "Specialist 0");
  assert.ok(job.prescore! >= 20);
  assert.equal(first.scored + (first.screened ?? 0), 0);
  assert.equal((await runFetch("schedule")).sources[0].duplicates, 1);
  saveConfig(c => { c.search.cvDiscovery = false; });
  assert.equal((await runFetch("manual")).added, 1);
  assert.equal(listJobs()[0].title, "Market analyst");
});

let seq = 0;
function add(description: string, company = "Example", title = "Market analyst", prescore = 90) {
  return insertJob({ source: "manual", externalId: String(++seq), url: null, title, location: "Belfast", remote: "hybrid",
    description, company }, { prescore, locationOk: true, filterReason: null, coverLetterRequested: null });
}

test("current CV ranks all filtered jobs before pagination, independently of stored fit and past title", () => {
  assert.equal(jobSearch({}, true).sort, "cv");
  assert.equal(jobsHref(jobSearch({ sort: "score" }, true)), "/jobs?sort=score");
  assert.equal(jobsHref(jobSearch({ sort: "cv" })), "/jobs?sort=cv");
  const filter = { view: "new", sort: "cv", limit: 1 } as const;
  for (let i = 0; i < 28; i++) add("SQL");
  const other = add("Carpentry");
  const promoted = add("Insurance claims and risk assessments", "North", "Resolution officer", 5);
  const closed = add("SQL, Power BI and risk assessment");
  run("UPDATE jobs SET closing_date = '2010-02-01' WHERE id = ?", closed);
  const excluded = add("door to door with SQL, Power BI and risk assessment");
  const away = add("SQL, Power BI and risk assessment");
  run("UPDATE jobs SET location = 'Edinburgh' WHERE id = ?", away);
  assert.equal(listJobs(filter)[0].id, promoted);
  assert.equal(getJob(promoted)?.prescore, 5);
  assert.ok(listJobs({ ...filter, minScore: 50 })[0].id !== promoted);
  assert.equal(listJobs({ ...filter, q: "North" })[0].id, promoted);
  const all = listJobs({ ...filter, limit: 100 });
  assert.deepEqual(new Set(all.slice(-3).map(j => j.id)), new Set([closed, excluded, away]));
  assert.deepEqual(listJobs({ ...filter, offset: 25, limit: 25 }), all.slice(25));
  saveCv({ ...emptyCv(), skills: [{ id: "other", name: "Carpentry", category: "" }] });
  assert.equal(listJobs(filter)[0].id, other);
  saveCv(emptyCv());
  assert.deepEqual(listJobs(filter), listJobs({ ...filter, sort: "recent" }));
});

test("CV match uses bounded application feedback without title or assessment leakage", () => {
  for (let i = 0; i < 10; i++) {
    setStatus(add("Past", "North", "Popular"), "interviewing");
    setStatus(add("Past", "South", "Rare"), "rejected");
  }
  const winner = add("SQL", "North", "Rare");
  add("SQL", "South", "Popular");
  const e = adaptiveEvidence("cv");
  assert.ok([...e.groups.values()].every(g => g.dimension !== "title" && g.dimension !== "fitBand"));
  const [first, last] = listJobs({ view: "new", sort: "cv" }, e);
  assert.equal(first.id, winner);
  assert.ok(first.rankShift! > 0 && last.rankShift! < 0);
});

test("a scheduled CV search can run broad feeds without sending a single keyword", async t => {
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

  saveConfig(c => {
    c.search.cvDiscovery = true;
    c.sources.jobapplyni.enabled = true;
    c.sources.remotive.enabled = true;
  });
  const calls: string[] = [];
  globalThis.fetch = async input => {
    calls.push(String(input));
    return Response.json({ jobs: [{ id: 1, url: "https://example.test/service", title: "Resolution officer",
      company_name: "North", description: "Investigate insurance claims." }] });
  };
  await tick();
  await tick();
  assert.deepEqual(calls, ["https://remotive.com/api/remote-jobs"]);
  assert.equal(lastRun()?.trigger, "schedule");
  assert.equal(lastRun()?.summary?.added, 1);
});

test("transferable skills require cited facts and cannot double-count a fact or override a direct match", () => {
  const phrase = "case file review";
  const valid = validateTransfers(cv, [
    { factId: "unknown", phrase }, { factId: "b", phrase: "contact name@example.org" },
    { factId: "b", phrase: "risk assessments" }, { factId: "b", phrase: "SQL" },
    { factId: "b", phrase: " case  file review " }, { factId: "pb", phrase: phrase.toUpperCase() },
    { factId: "b", phrase: "document verification" },
  ]);
  assert.deepEqual(valid.map(s => s.phrase), [phrase, "document verification"]);
  const evidence = cv.experience[0].bullets[0].text;
  const matcher = cvMatcher(cv, valid.map(s => ({ ...s, evidence })));
  assert.equal(matcher.match("Case file reviews and document verification").score, 20);
  const direct = matcher.match("Insurance claims");
  assert.equal(matcher.match("Document verification. Insurance claims").score, direct.score);
  assert.equal(matcher.match("Document verification. Insurance claims").hits[0].section, "Experience");
});

test("one reviewed suggestion finds new and saved vacancies, with independent, revocable board permission", async () => {
  const phrase = "case file review";
  const description = "You will carry out case file reviews for our team.";
  const existing = add(description, "Example", "Intake coordinator");
  const matches = () => listJobs({ sort: "cv" }).find(j => j.id === existing)!.cvMatch!;
  const calls = () => db().prepare("SELECT * FROM ai_usage WHERE task = 'cv_transfer'").all().length;
  saveConfig(c => {
    c.search.cvDiscovery = true;
    c.sources.greenhouse = { enabled: true, boards: ["test"] };
  });
  globalThis.fetch = async () => Response.json({ jobs: [{
    id: 1, title: "Investigation support", content: description, location: { name: "Belfast" }, absolute_url: "https://example.test/new",
  }] });
  const quote = transferQuote(cv);
  assert.equal(calls(), 0);
  assert.equal(quote.usd, 0);
  assert.equal(await suggestTransfers(quote.key), 2);
  const review = transferReview(cv);
  assert.ok(review.items.every(s => !s.approved));
  assert.ok(getMeta("cv_transfer") && !getMeta("cv_transfer")!.includes(phrase));
  assert.equal(matches().score, 0);
  assert.equal((await runFetch("manual")).sources[0].irrelevant, 1);
  assert.throws(() => approveTransfers(review.revision, ["unknown"]), /changed/);
  approveTransfers(review.revision, [phrase]);
  assert.throws(() => approveTransfers(review.revision, []), /changed/);
  await assert.rejects(suggestTransfers(quote.key), /changed/);
  assert.equal(matches().score, 20);
  assert.equal(matches().hits[0].transferEvidence, cv.experience[0].bullets[0].text);
  assert.equal(matches().hits[0].advert, "case file reviews");
  assert.equal((await runFetch("schedule")).added, 1);
  assert.equal(calls(), 1);
  assert.deepEqual(searchKeywords(), []);
  const selected = cvTerms(cv).find(t => t.term === phrase)!;
  saveConfig(c => { c.search.cvTermIds = [selected.id]; });
  assert.deepEqual(searchKeywords(), [phrase]);
  await suggestTransfers(transferQuote(cv).key);
  assert.deepEqual(searchKeywords(), [phrase]);
  approveTransfers(transferReview(cv).revision, []);
  assert.equal(matches().score, 0);
  assert.deepEqual(searchKeywords(), []);
  approveTransfers(transferReview(cv).revision, [phrase]);
  assert.deepEqual(searchKeywords(), []);
  const changed = { ...cv, summary: "New summary" };
  const old = transferReview(cv);
  saveCv(changed);
  assert.equal(transferReview(changed).stale, true);
  assert.equal(discoveryMatcher(changed).match(description).score, 0);
  assert.throws(() => approveTransfers(old.revision, [phrase]), /changed/);
  assert.equal(transferQuote(emptyCv()).ready, false);
});

test("transfer estimate binds the model and budget, and stale AI results are discarded", async () => {
  process.env.JOBS_AI_PROVIDER = "";
  try {
    setSecret("openai_api_key", "sk-test-fake");
    const old = transferQuote(cv);
    saveConfig(c => {
      c.ai.routes.cv_transfer = { model: "gpt-6.1-terra", effort: "medium", fast: false };
      c.ai.monthlyBudgetUsd = 0.000001;
    });
    await assert.rejects(suggestTransfers(old.key), /changed/);
    const quote = transferQuote(cv);
    assert.ok(quote.usd > 0);
    await assert.rejects(suggestTransfers(quote.key), /budget/);
    saveConfig(c => { c.ai.monthlyBudgetUsd = 20; });
    let input = "";
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body));
      input = body.input;
      saveCv({ ...cv, summary: "Edited during request" });
      return Response.json({
        id: "resp_test", object: "response", status: "completed", model: body.model,
        output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed",
          content: [{ type: "output_text", text: JSON.stringify({ suggestions: [{ factId: "b", phrase: "case file review" }] }), annotations: [] }] }],
        usage: { input_tokens: 1000, output_tokens: 200, total_tokens: 1200 },
      });
    };
    await assert.rejects(suggestTransfers(transferQuote(cv).key), /changed/);
    assert.match(input, /Reviewed insurance claims/);
    assert.doesNotMatch(input, /Market analyst|Private employer/);
    assert.equal(getMeta("cv_transfer"), null);
  } finally {
    process.env.JOBS_AI_PROVIDER = "mock";
  }
});

const dashboard = "Designed weekly dashboards for managers across all regional offices.";
const duty = "Produce a dashboard every week for managers across our branches.";
const planner = CvSchema.parse({ experience: [{ id: "e", bullets: [{ id: "f", text: dashboard }] }] });

test("local embeddings recover paraphrases with precise source spans, bounded scores and no cross-CV cache hits", () => {
  const text = "Overview.\n •   " + duty;
  const matcher = semanticMatcher(planner);
  assert.equal(cvMatcher(planner).match(text).score, 0);
  const match = matcher.match(text);
  assert.ok(match.score >= 20 && match.score <= 50);
  assert.equal(matcher.score(text), match.score);
  assert.equal(matcher.score(text + "\n" + duty), match.score);
  const [hit] = match.hits;
  assert.equal(hit.semanticEvidence, dashboard);
  assert.equal(text.slice(hit.offset, hit.offset + hit.advert.length), duty.slice(0, -1));
  assert.equal(semanticMatcher(emptyCv()).score(text), 0);
  assert.equal(matcher.score("Deploy Linux servers and configure packet filtering rules."), 0);
  assert.equal(matcher.score(""), 0);
  assert.equal(matcher.score("Please submit your application and supporting documents."), 0);
});

test("salary filter only rejects clearly unaffordable advertised GBP ranges", () => {
  const annual = { salaryMin: 18000, salaryMax: 24000, salaryCurrency: "GBP", salaryPeriod: "year" };
  assert.ok(belowSalary(annual, 25000));
  for (const pay of [
    { ...annual, salaryMax: 25000 }, { ...annual, salaryMax: null }, { ...annual, salaryPeriod: "hour" },
    { ...annual, salaryCurrency: "EUR" }, { salaryText: "£21k to £32k" }, { salaryText: "From £24,000" },
    { salaryText: "Competitive" }, { salaryText: "£14.50 per hour" }, { salaryText: "£20,000 pro rata" },
  ]) assert.equal(belowSalary(pay, 25000), false);
  for (const salaryText of ["£18,000 – £24,999 per annum", "£24k", "Up to £23,500 p.a."]) {
    assert.equal(belowSalary({ salaryText }, 25000), true);
  }
  assert.equal(belowSalary(annual, null), false);
});

test("broad scheduled ingestion retains weak matches but assesses only promising current vacancies", async () => {
  saveCv(planner);
  saveProfile({ ...emptyProfile(), salaryMin: 25000, excludeKeywords: ["door to door"] });
  saveConfig(c => {
    c.search.cvDiscovery = c.search.broadDiscovery = true;
    c.ai.autoScore = true;
    c.ai.maxAutoScorePerRun = 1;
    c.sources.lever = { enabled: true, boards: ["example"] };
  });
  const jobs = ["Develop payroll software", duty, duty, duty, duty, duty, duty].map((descriptionPlain, i) => ({
    id: String(i), text: "Unfamiliar role " + i, descriptionPlain: i === 4 ? "door to door " + duty : descriptionPlain,
    hostedUrl: "https://example.test/vacancy/" + i,
    categories: { location: i === 3 ? "London" : "Belfast" },
    salaryRange: i === 0 ? undefined : { min: 20000, max: i === 2 ? 23000 : 28000, currency: "GBP", interval: "per-year" },
    createdAt: i === 5 ? 123456789 : Date.now(), workplaceType: i === 6 ? "remote" : "on-site",
  }));
  saveConfig(c => { c.search.includeRemote = false; });
  globalThis.fetch = async () => Response.json(jobs);
  const result = await runFetch("schedule");
  const [s] = result.sources;
  assert.deepEqual([s.added, s.belowMinimum, s.outOfArea, s.excluded, s.tooOld, s.irrelevant], [2, 1, 2, 1, 1, 0]);
  assert.equal(result.scored, 1);
  const [first, last] = listJobs({ sort: "cv" });
  assert.equal(first.title, "Unfamiliar role 1");
  assert.ok(first.matchScore !== null);
  assert.equal(getJob(first.id)?.match?.gaps[1].status, "attainable");
  assert.equal(last.matchScore, null);
  assert.equal((await runFetch("manual")).scored, 0);
  assert.deepEqual(result.keywords, []);
  const stale = add(duty);
  run("UPDATE jobs SET screen_review_only=1 WHERE id=?", stale);
  const open = add(duty, "Different");
  assert.deepEqual(broadCandidates(1, "screen", true).map(j => j.id), [open]);
  // A title exclusion only drops fetched jobs you haven't reviewed.
  saveProfile({ ...getProfile(), excludeTitles: ["market analyst"] });
  for (const [source, triage, kept] of [["manual", "new", true], ["reed", "new", false], ["reed", "saved", true]] as const) {
    run("UPDATE jobs SET source=?, triage=? WHERE id=?", source, triage, open);
    for (const stage of ["screen", "assess"] as const) {
      assert.equal(broadCandidates(9, stage, true).some(j => j.id === open), kept, `${source} ${triage} ${stage}`);
    }
  }
  saveProfile({ ...getProfile(), excludeTitles: [] });
  run("UPDATE jobs SET triage='new', screen_score=90, screen_blocker=1 WHERE id=?", open);
  assert.deepEqual(broadCandidates(1, "assess", true), []);
  saveCv(emptyCv());
  assert.deepEqual(broadCandidates(1, "assess", false), []);
});

test("all-vacancy searches send no terms and resume paged boards across scheduled fetches", async () => {
  saveConfig(c => {
    c.search.cvDiscovery = c.search.broadDiscovery = true;
    c.search.cvTermIds = [cvTerms(cv)[0].id];
    c.sources.adzuna = { enabled: true, appId: "fixture" };
    c.sources.reed.enabled = c.sources.himalayas.enabled = c.sources.jobapplyni.enabled = true;
  });
  setSecret("adzuna_app_key", "fixture");
  setSecret("reed_api_key", "fixture");
  const calls: URL[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.hostname.includes("jobapplyni")) return new Response('<h1 class="mb-3">0 jobs in Any Sector</h1>');
    if (url.hostname.includes("himalayas")) {
      const cursor = Number(url.searchParams.get("cursor") ?? "0");
      return Response.json({ jobs: [], nextCursor: String(cursor + 1) });
    }
    if (url.hostname.includes("reed")) return Response.json({ results: [] });
    if (url.hostname.includes("adzuna")) {
      const result = { id: "1", title: "General assistant", description: "Shelve stock", redirect_url: "https://example.test/shop", location: { display_name: "Belfast" } };
      return Response.json({ results: Array(50).fill(result) });
    }
    throw Error("Unexpected board");
  };
  for (let i = 0; i < 2; i++) {
    const result = await runFetch("schedule");
    assert.ok(result.sources.every(s => !s.error && !s.skipped));
    assert.deepEqual(result.keywords, []);
    assert.equal(result.added, i ? 0 : 1);
  }
  assert.ok(calls.every(u => !["keywords", "keyword", "q", "what"].some(k => u.searchParams.has(k))));
  assert.deepEqual(calls.filter(u => u.hostname.includes("adzuna")).map(u => u.pathname.at(-1)), ["1","2","3","1","4","5"]);
  assert.deepEqual(calls.filter(u => u.hostname.includes("himalayas")).map(u => u.searchParams.get("cursor")), [null,"1","2","3",null,"4","5","6"]);
  assert.equal(calls.find(u => u.hostname.includes("reed"))?.searchParams.get("locationName"), "Belfast");
});

test("a stale location page leaves earlier results available and resets the cursor", async () => {
  saveConfig(c => {
    c.search.cvDiscovery = c.search.broadDiscovery = true;
    c.sources.adzuna = { enabled: true, appId: "fixture" };
  });
  setSecret("adzuna_app_key", "fixture");
  const pages: number[] = [];
  globalThis.fetch = async input => {
    const n = Number(new URL(String(input)).pathname.split("/").at(-1));
    pages.push(n);
    if (n === 3) return new Response("", { status: 404 });
    return Response.json({ results: Array(50).fill({ id: String(n), title: "Role " + n,
      description: "New duties", redirect_url: "https://example.test/jobs/" + n, location: { display_name: "Belfast" } }) });
  };
  const [source] = (await runFetch("schedule")).sources;
  assert.equal(source.added, 2);
  assert.match(source.warning!, /page 3/);
  await runFetch("schedule");
  assert.deepEqual(pages, [1,2,3,1,2,3]);
});

test("fetch history keeps status codes without storing echoed CV terms or board credentials", async () => {
  saveConfig(c => {
    c.search.cvDiscovery = true;
    c.search.cvTermIds = [cvTerms(cv)[1].id];
    c.sources.adzuna = { enabled: true, appId: "fixture" };
    c.sources.himalayas.enabled = true;
  });
  setSecret("adzuna_app_key", "fixture-secret");
  globalThis.fetch = async input => String(input).includes("adzuna")
    ? new Response("fixture-secret invalid search for Power BI", { status: 400 })
    : new Response("Power BI invalid json");
  const result = await runFetch("schedule");
  assert.match(result.sources[0].error!, /HTTP 400/);
  assert.ok(result.sources[1].error);
  assert.doesNotMatch(JSON.stringify(lastRun()), /Power BI|fixture-secret/);
});

test("turning off automatic checks during a board fetch prevents further AI requests", async () => {
  saveConfig(c => {
    c.search.cvDiscovery = c.search.broadDiscovery = true;
    c.ai.autoScore = c.ai.screen.enabled = true;
    c.sources.lever = { enabled: true, boards: ["example"] };
  });
  add("Power BI dashboards with SQL.");
  globalThis.fetch = async () => {
    saveConfig(c => { c.ai.autoScore = c.ai.screen.enabled = false; });
    return Response.json([]);
  };
  const result = await runFetch("schedule");
  assert.deepEqual([result.screened, result.scored], [0, 0]);
});

test("revoking CV search terms mid-fetch stops outstanding queries on every targeted board", async () => {
  for (const board of ["jobapplyni", "himalayas", "reed", "adzuna"] as const) {
    saveConfig(c => {
      c.search.cvDiscovery = true;
      c.search.cvTermIds = cvTerms(cv).slice(0, 2).map(t => t.id);
      c.sources.adzuna.appId = "fixture";
      c.sources[board].enabled = true;
    });
    setSecret("reed_api_key", "fixture");
    setSecret("adzuna_app_key", "fixture");
    const calls: string[] = [];
    globalThis.fetch = async input => {
      calls.push(String(input));
      saveConfig(c => { c.search.cvTermIds = []; });
      return board === "jobapplyni" ? new Response('<h1 class="mb-3">0 jobs in Any Sector</h1>')
        : Response.json({ results: [], jobs: [] });
    };
    const [summary] = (await runFetch("schedule")).sources;
    assert.equal(summary.error, undefined);
    assert.equal(calls.length, 1, board);
    saveConfig(c => { c.sources[board].enabled = false; });
  }
});
