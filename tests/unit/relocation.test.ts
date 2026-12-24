import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { classifyJobLocation, assessLocation, detectsRelocationSupport, needsMove, relocationSummary, relocationSupportIn } from "../../src/lib/location";
import { parsePlaces, placeCovers, ukSearchCities } from "../../src/lib/places";
import { ProfileSchema, emptyProfile, relocationMode, type NormalisedJob, type Profile } from "../../src/lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-unit-relocation-"));
process.env.JOBS_DATA_DIR = dir;
process.env.JOBS_KEY_FILE = "";
process.env.JOBS_AI_PROVIDER = "mock";
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "ADZUNA_APP_KEY", "REED_API_KEY"]) delete process.env[key];

const { db, run } = await import("../../src/lib/db");
const { getProfile, saveCv, saveProfile } = await import("../../src/lib/profile");
const { getConfig, saveConfig, setSecret } = await import("../../src/lib/settings");
const { countJobs, getJob, insertJob, listJobs, updateJobDetails } = await import("../../src/lib/jobs");
const { getDocument } = await import("../../src/lib/documents");
const { matchBasis } = await import("../../src/lib/matching/assess");
const { MATCH_SYSTEM, preferencesBlock, relocationPreferences } = await import("../../src/lib/ai/prompts");
const { writeCoverLetter } = await import("../../src/lib/cv/generate");
const { keepEvidence, statementsOf } = await import("../../src/lib/cv/doc-types");
const { FormFieldSchema, answerForm, matchField } = await import("../../src/lib/autofill");
const { runFetch } = await import("../../src/lib/sources");
const { fetchHimalayas, fetchRemotive } = await import("../../src/lib/sources/remote");
const { fetchAdzuna, fetchReed } = await import("../../src/lib/sources/uk");
const { MAX_RELOCATION_SEARCHES, boardPlan } = await import("../../src/lib/sources/plan");
const { candidateCv } = await import("../fixtures/cv-grounding");

const realFetch = globalThis.fetch;
const noNetwork: typeof fetch = async (url) => { throw new Error(`Unexpected request to ${url}`); };
after(() => { globalThis.fetch = realFetch; db().close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  globalThis.fetch = noNetwork;
  process.env.JOBS_AI_PROVIDER = "mock";
  db().exec("DELETE FROM jobs; DELETE FROM settings; DELETE FROM profile; DELETE FROM cv; DELETE FROM fetch_runs;");
});

const relocating = (places: string[] = [], rest: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), relocation: "open", relocationLocations: places, ...rest });
const onsite = (location: string | null, rest: Partial<NormalisedJob> = {}) => ({ remote: "onsite" as const, location, ...rest });
const local = { includeROI: false };
const vacancy = { source: "manual", externalId: null, url: null, title: "Analyst", company: "Example", remote: "hybrid", description: "Analyst role." } as const;
const meta = { prescore: 75, locationOk: true, filterReason: null, coverLetterRequested: null };

test("an older profile keeps its answer, and saving keeps the yes/no setting in step with the stance", () => {
  assert.equal(relocationMode(ProfileSchema.parse({ willingToRelocate: true })), "open");
  assert.equal(relocationMode(ProfileSchema.parse({})), "no");
  assert.equal(relocationMode({ willingToRelocate: true, relocation: "no" }), "no");
  saveProfile(relocating([], { relocation: "seeking" }));
  assert.equal(getProfile().willingToRelocate, true);
  saveProfile({ ...getProfile(), relocation: "no" });
  assert.equal(getProfile().willingToRelocate, false);
  assert.throws(() => saveProfile({ ...getProfile(), relocation: "maybe" as never }));
});

test("each stance decides whether a job elsewhere is kept, and says why not", () => {
  assert.deepEqual(assessLocation(onsite("London"), emptyProfile(), local), { ok: false, reason: "Based in London", relocation: "none" });
  for (const relocation of ["open", "seeking"] as const) {
    assert.deepEqual(assessLocation(onsite("London"), relocating([], { relocation }), local), { ok: true, reason: null, relocation: "open" });
    assert.deepEqual(assessLocation(onsite("London"), relocating(["London"], { relocation }), local), { ok: true, reason: null, relocation: "target" });
  }
  const off = assessLocation(onsite("Austin, TX"), relocating(["London"]), local);
  assert.equal(off.ok, false);
  assert.match(off.reason!, /Austin, TX, which isn't one of your relocation places/);
  // Places kept from before switching to staying local count for nothing.
  assert.equal(assessLocation(onsite("London"), relocating(["London"], { relocation: "no" }), local).ok, false);
  // Jobs near home are untouched by any of this.
  const home = classifyJobLocation(onsite("Lisburn"), relocating(["London"]), local);
  assert.deepEqual([home.kind, home.ok, home.relocation, needsMove(home)], ["local", true, "none", false]);
  assert.equal(needsMove(classifyJobLocation(onsite(null), relocating(["London"]), local)), false);
});

test("a city, region or country covers the places inside it and not their namesakes", () => {
  for (const [place, inside, outside] of [
    ["London", ["London", "Canary Wharf, London", "EC2A 4NE", "Croydon"], ["London, Ontario", "Londonderry", "Manchester"]],
    ["Manchester", ["Salford", "Greater Manchester"], ["Leeds", "Manchester, NH"]],
    ["Scotland", ["Leith, Edinburgh", "Glasgow", "Aberdeen, Scotland"], ["London", "Belfast"]],
    ["UK", ["Leeds", "Cardiff", "Belfast", "Edinburgh"], ["Dublin", "New York, NY", "Sydney, Australia"]],
    ["Republic of Ireland", ["Dublin", "Cork, Ireland", "Galway"], ["Belfast", "London", "Dublin, OH"]],
    ["Europe", ["Berlin, Germany", "Amsterdam", "Dublin"], ["San Francisco, CA", "Melbourne, Australia"]],
    ["Harrogate, North Yorkshire", ["Harrogate"], ["York", "Leeds"]],
  ] as const) {
    for (const location of inside) assert.equal(placeCovers(place, location), true, `${place} covers ${location}`);
    for (const location of outside) assert.equal(placeCovers(place, location), false, `${place} doesn't cover ${location}`);
  }
  const vague = classifyJobLocation(onsite("United Kingdom"), relocating(["Edinburgh"]), local);
  assert.deepEqual([vague.ok, vague.relocation, vague.target], [true, "open", null]);
  assert.equal(classifyJobLocation(onsite("Leith"), relocating(["Berlin", "Scotland"]), local).target, "Scotland");
});

test("ways of working still apply to jobs that mean moving", () => {
  const hybrid = { ...onsite("London"), remote: "hybrid" as const };
  assert.equal(assessLocation(onsite("London"), relocating(["London"], { workModes: ["hybrid", "remote"] }), local).ok, false);
  assert.equal(assessLocation(hybrid, relocating(["London"], { workModes: ["hybrid"] }), local).ok, true);
  assert.match(assessLocation(hybrid, relocating(["London"], { workModes: ["remote"] }), local).reason!, /you want fully remote/);
  assert.match(assessLocation({ remote: "unknown", location: "London" }, relocating(["London"], { workModes: ["remote"] }), local).reason!, /mean relocating \(you want fully remote\)/);
});

test("a remote job limited to a country is open to someone planning to live there", () => {
  const german = { remote: "remote" as const, location: "Remote (Germany)", remoteRegions: ["Germany"] };
  assert.equal(assessLocation(german, emptyProfile(), local).ok, false);
  assert.equal(assessLocation(german, relocating(), local).ok, false, "moving anywhere doesn't make every restricted job eligible");
  const berlin = classifyJobLocation(german, relocating(["Berlin"]), local);
  assert.deepEqual([berlin.kind, berlin.ok, berlin.relocation, berlin.target], ["remote", true, "target", "Berlin"]);
  assert.equal(classifyJobLocation({ remote: "remote", location: "Remote (UK)", remoteRegions: ["UK"] }, relocating(["Berlin"]), local).relocation, "none");
  assert.equal(classifyJobLocation(onsite("Dublin"), emptyProfile(), { includeROI: true }).kind, "local");
  assert.equal(classifyJobLocation(onsite("Dublin"), relocating(["Ireland"]), { includeROI: true }).relocation, "target");
});

test("places are read one per line, splitting only lists of places we know", () => {
  assert.deepEqual(parsePlaces("Edinburgh\n london \nEdinburgh\n\n"), ["Edinburgh", "london"]);
  assert.deepEqual(parsePlaces("London, Leeds or Dublin"), ["London", "Leeds", "Dublin"]);
  assert.deepEqual(parsePlaces("London, UK\nHarrogate, North Yorkshire"), ["London, UK", "Harrogate, North Yorkshire"]);
  assert.deepEqual(ukSearchCities("Scotland"), ["Edinburgh", "Glasgow"]);
  assert.deepEqual(ukSearchCities("Dublin"), []);
  assert.deepEqual(ukSearchCities("Anywhere"), []);
  assert.deepEqual(ukSearchCities("Ludlow, Shropshire"), ["Ludlow"]);
  for (const place of ["Birmingham AL", "London, Ontario", "Perth, Australia", "Reykjavik, Iceland", "Xanadu Bay"]) assert.deepEqual(ukSearchCities(place), [], place);
});

test("help with relocating is recognised only when the advert offers it", () => {
  for (const text of [
    "We offer a generous relocation package.", "Relocation assistance is available for the right candidate.",
    "Benefits: private healthcare, relocation support, pension", "We can help you relocate to Edinburgh.",
    "If you're not based nearby we offer relocation support.", "We'll cover your moving costs.",
    "Visa sponsorship and relocation allowance provided", "Relocation support is offered, visa sponsorship is not provided",
    "We'll help you to cover relocation costs", "You will not need to pay relocation costs", "Relocation costs are not paid by the candidate, we cover them",
    "Relocation expenses will not exceed £8,000", "We can't offer remote work, relocation support is available", "No experience needed, relocation support available",
    "We provide financial assistance to relocate", "Don't hesitate to ask about our support to relocate", "We don't offer remote work, we help you relocate", "If you cannot relocate now, we offer support to relocate later",
  ]) assert.equal(relocationSupportIn(text), "offered", text);
  for (const text of [
    "We do not offer relocation assistance.", "Unfortunately we're unable to provide visa sponsorship or relocation support.",
    "No relocation package is available for this role.", "Relocation support is not available.", "Relocation assistance: none",
    "Relocation costs must be met by the successful candidate.", "This role comes without relocation support",
    "We offer relocation support to managers. Relocation support is not offered for this role.",
    "Relocation is not provided", "No relocation available", "Relocation will not be funded", "Relocation expenses must be paid by you",
    "Relocation is not provided, but a relocation package is available to directors.", "We don't fund relocation.", "We cannot offer you relocation support.",
    "You must be willing to relocate at your own expense.", "Candidates will be responsible for all relocation costs.", "You must fund your own relocation",
    "You must already live near Leeds, as we can’t offer relocation.",
    "We cannot provide financial assistance to relocate", "We are unable to help you relocate.", "We do not offer support to relocate", "We won't pay for candidates to relocate",
    "We don't offer financial support for candidates who need to relocate", "Assistance to relocate is not available", "We're not in a position to help you relocate", "We can't guarantee relocation support",
    "We offer support to relocate to directors. We cannot help you relocate for this role.",
  ]) assert.equal(relocationSupportIn(text), "refused", text);
  for (const text of [
    "", null, "You must be willing to relocate.", "The office relocation is planned for 2027.",
    "Relocation Support Worker for a housing charity.", "You'll manage relocation packages for our clients.", "A fast-moving team",
    // Where you have to live is a separate question from who pays.
    "You must already live in Scotland. Relocation is not possible.", "Applicants must be based in Leeds, no relocation", "No relocation required", "Relocation is not required, support is provided",
    // Refusing something else isn't refusing help with a move.
    "We do not offer remote work, candidates must relocate", "We cannot offer remote work so you'll need to relocate", "Relocation is essential as remote work is not available", "You are not required to relocate",
  ]) assert.equal(relocationSupportIn(text), null, String(text));
  assert.equal(detectsRelocationSupport("A relocation package is offered"), true);
  assert.equal(detectsRelocationSupport("We cannot offer a relocation package"), false);
  const started = performance.now();
  for (const text of ["we do not relocation and ", "cannot offer a b c ", "cannot help support a b relocating ", "support to relocate not be ", "no relocation costs you must "]) relocationSupportIn(text.repeat(4000));
  assert.ok(performance.now() - started < 2000, "long adverts stay quick to read");
});

test("the job page explains a move against the current preferences", () => {
  const say = (job: Partial<NormalisedJob> & { location: string; descriptionTruncated?: boolean }, profile: Profile) => {
    const full = { ...vacancy, ...job };
    return relocationSummary(full, classifyJobLocation(full, profile, local), profile).join(" ");
  };
  assert.equal(say({ location: "Belfast" }, relocating(["London"])), "");
  assert.match(say({ location: "Leith" }, relocating(["Scotland"])), /^Leith is in Scotland, one of your relocation places\. The advert doesn’t mention help with relocating\.$/);
  assert.match(say({ location: "London" }, relocating(["London"], { relocationSupport: "not_needed" })), /^London is one of your relocation places\.$/);
  assert.match(say({ location: "Altville", foundNear: "Edinburgh" }, relocating(["Scotland"])), /search around Edinburgh for Scotland, one of your relocation places/);
  assert.match(say({ location: "Berlin" }, relocating(["Scotland"])), /Berlin isn’t one of your relocation places/);
  assert.match(say({ location: "Berlin" }, relocating()), /you’d move anywhere/);
  assert.match(say({ location: "United Kingdom" }, relocating(["Leeds"])), /only gives its location as “United Kingdom”/);
  assert.match(say({ location: "Leeds", description: "No relocation support." }, relocating(["Leeds"], { relocationSupport: "required" })), /doesn’t help with relocating, which you’ve said you’d need/);
  assert.match(say({ location: "Leeds", description: "Relocation package offered." }, relocating(["Leeds"])), /mentions help with relocating/);
  assert.match(say({ location: "Leeds", descriptionTruncated: true }, relocating(["Leeds"])), /Only part of the advert/);
  assert.equal(say({ location: "Leeds" }, emptyProfile()), "This is outside the area you can work in now, and you’ve said you’re staying local.");
});

test("board searches cover the home area first, then up to three UK relocation places within a fixed budget", () => {
  const keywords = ["a", "b", "c", "d", "e", "f"];
  const search = getConfig().search;
  const plan = (places: string[], rest: Partial<Profile> = {}) => boardPlan(keywords, search, relocating(places, rest));
  assert.deepEqual(plan(["London"], { relocation: "no" }).searches.map(s => s.location), ["Belfast"]);
  assert.deepEqual(boardPlan(keywords, { ...search, includeRelocationLocations: false }, relocating(["London"])).searches.length, 1);
  assert.deepEqual(plan([]).searches.length, 1);
  const scotland = plan(["Scotland", "Dublin"]);
  assert.deepEqual(scotland.searches.map(s => [s.location, s.relocation]), [["Belfast", null], ["Edinburgh", "Scotland"], ["Glasgow", "Scotland"]]);
  assert.deepEqual(scotland.outsideUK, ["Dublin"]);
  const doubtful = plan(["Reykjavik, Iceland", "Birmingham AL", "Xanadu Bay", "Anywhere", "Leeds"]);
  assert.deepEqual(doubtful.searches.map(s => s.location), ["Belfast", "Leeds"], "UK boards aren't sent places that may not be in the UK");
  assert.deepEqual([doubtful.outsideUK, doubtful.unrecognised], [["Reykjavik, Iceland", "Birmingham AL"], ["Xanadu Bay"]]);
  const many = plan(["London", "Leeds", "Bristol", "Cardiff"]);
  assert.equal(many.searches.length, 1 + MAX_RELOCATION_SEARCHES);
  assert.deepEqual(many.overLimit, ["Cardiff"]);
  for (const p of [scotland, many, plan(["London"])]) {
    assert.deepEqual(p.searches[0]!.keywords, keywords.slice(0, 5), "the home search never shrinks");
    assert.ok(p.searches.reduce((n, s) => n + s.keywords.length, 0) <= 12);
  }
});

/** Serves both boards from fixed results and records what was asked for. */
function serveBoards(answer: (where: string) => Response | undefined = () => undefined) {
  const calls: URL[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.startsWith("/api/1.0/jobs/")) return Response.json({ jobDescription: "Analyst role in full." });
    const where = url.searchParams.get("where") ?? url.searchParams.get("locationName")!;
    const failed = answer(where);
    if (failed) return failed;
    const location = where === "Manchester" ? "Eccles Cross" : where;
    if (url.hostname === "api.adzuna.com") {
      return Response.json({ results: [
        { id: `a-${where}`, title: "Analyst", description: "Analyst role", redirect_url: `https://adzuna.invalid/${where}`, company: { display_name: `A ${where}` }, location: { display_name: location }, created: new Date().toISOString() },
        { id: "a-far", title: "Analyst", description: "Analyst role", redirect_url: "https://adzuna.invalid/far", company: { display_name: "Far" }, location: { display_name: "Exeter" }, created: new Date().toISOString() },
      ] });
    }
    assert.equal(url.hostname, "www.reed.co.uk");
    return Response.json({ results: [{ jobId: [...where].reduce((n, c) => n * 7 + c.charCodeAt(0), 1), jobTitle: "Analyst", employerName: `R ${where}`, locationName: location, jobDescription: "Analyst role", jobUrl: `https://reed.invalid/${where}`, date: new Date().toLocaleDateString("en-GB") }] });
  };
  return calls;
}

function enableBoards() {
  setSecret("adzuna_app_key", "test-key");
  setSecret("reed_api_key", "test-key");
  saveConfig((c) => {
    c.search.keywords = ["Analyst"];
    c.search.includeRemote = c.ai.autoScore = false;
    c.sources.adzuna = { enabled: true, appId: "test-id" };
    c.sources.reed.enabled = true;
  });
}

test("Adzuna and Reed search home and the relocation places, keep matches and drop the rest", async () => {
  enableBoards();
  saveProfile(relocating(["Manchester", "Dublin"]));
  const calls = serveBoards();
  const run = await runFetch("manual");
  const asked = (host: string, key: string) => [...new Set(calls.filter(u => u.hostname.endsWith(host)).map(u => u.searchParams.get(key)).filter(Boolean))];
  assert.deepEqual(asked("adzuna.com", "where"), ["Belfast", "Manchester"]);
  assert.deepEqual(asked("reed.co.uk", "locationName"), ["Belfast", "Manchester"]);
  const stored = listJobs({ view: "all" });
  assert.deepEqual(stored.map(j => j.company).sort(), ["A Belfast", "A Manchester", "R Belfast", "R Manchester"], JSON.stringify(run.sources));
  assert.equal(run.sources.find(s => s.source === "adzuna")!.outOfArea, 1, "the same advert from two searches counts once");
  const eccles = stored.find(j => j.company === "A Manchester")!;
  assert.deepEqual([eccles.location, eccles.foundNear], ["Eccles Cross", "Manchester"]);
  assert.equal(stored.find(j => j.company === "A Belfast")!.foundNear, null);
  // Correcting the location drops what the search implied about it.
  updateJobDetails(eccles.id, { location: "Exeter" });
  assert.equal(getJob(eccles.id)!.foundNear, null);
  assert.equal(countJobs({ view: "all", location: "relocation" }), 2);

  saveProfile({ ...getProfile(), relocation: "no" });
  calls.length = 0;
  await runFetch("manual");
  assert.deepEqual(asked("adzuna.com", "where"), ["Belfast"]);
});

test("a failed relocation search is reported without losing the home results, and a failed home search still fails", async () => {
  enableBoards();
  saveProfile(relocating(["Manchester", "Leeds"]));
  const calls = serveBoards((where) => where === "Manchester" ? new Response("", { status: 429 }) : undefined);
  const run = await runFetch("manual");
  for (const source of run.sources) {
    assert.equal(source.error, undefined, source.source);
    assert.match(source.warning!, /^Couldn’t search Manchester \(HTTP 429/);
  }
  assert.equal(run.added, 2);
  assert.ok(!calls.some(u => u.search.includes("Leeds")), "a spent quota isn't retried for the next place");
  serveBoards((where) => where === "Belfast" ? new Response("", { status: 401 }) : undefined);
  assert.ok((await runFetch("manual")).sources.every(s => s.error));
});

const reedJob = (jobId: number, locationName: string) => ({ jobId, jobTitle: `Analyst ${jobId}`, employerName: `Employer ${jobId}`, locationName, jobDescription: "Analyst role", jobUrl: `https://reed.invalid/${jobId}`, date: new Date().toLocaleDateString("en-GB") });
const search = (location: string, relocation: string | null) => ({ location, relocation, keywords: ["Analyst"] });

test("an advert found by overlapping searches keeps the relocation search that explains it", async () => {
  const both = (where: string) => where === "Leeds" ? [] : [["Altville", 1], ["Edinburgh", 2]] as const;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.startsWith("/api/1.0/jobs/")) return Response.json({});
    return url.hostname === "api.adzuna.com"
      ? Response.json({ results: both(url.searchParams.get("where")!).map(([place, id]) => ({ id: String(id), title: "Analyst", description: "", redirect_url: `https://adzuna.invalid/${id}`, location: { display_name: place } })) })
      : Response.json({ results: both(url.searchParams.get("locationName")!).map(([place, id]) => reedJob(id, place)) });
  };
  const searches = [search("Berwick", null), search("Edinburgh", "Scotland"), search("Glasgow", "Scotland"), search("Leeds", "Leeds")];
  const common = { searches, radiusMiles: 25, maxAgeDays: 30 };
  for (const { jobs } of [await fetchAdzuna({ appId: "a", appKey: "k", ...common }), await fetchReed({ apiKey: "k", ...common })]) {
    assert.deepEqual(jobs.map(j => [j.location, j.foundNear]), [["Altville", "Edinburgh"], ["Edinburgh", "Edinburgh"]]);
    for (const job of jobs) assert.equal(classifyJobLocation({ ...job, remote: "onsite" }, relocating(["Scotland"]), local).target, "Scotland");
  }
});

test("full descriptions from Reed stay within the allowance, split between home and the relocation places", async () => {
  let details: string[] = [];
  let status = 200;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.startsWith("/api/1.0/jobs/")) {
      details.push(url.pathname.split("/").at(-1)!);
      return status === 200 ? Response.json({ jobDescription: "In full" }) : new Response("", { status });
    }
    const first = { Belfast: 1000, Leeds: 2000, Bristol: 3000 }[url.searchParams.get("locationName")!]!;
    return Response.json({ results: Array.from({ length: 60 }, (_, i) => reedJob(first + i, "Belfast")) });
  };
  const fetched = async (places: string[], known?: (id: string) => boolean) => {
    details = [];
    return fetchReed({ apiKey: "k", radiusMiles: 25, maxAgeDays: 30, known, searches: [search("Belfast", null), ...places.map(p => search(p, p))] });
  };
  await fetched([]);
  assert.equal(details.length, 30);
  const shared = await fetched(["Leeds", "Bristol"]);
  assert.deepEqual([1, 2, 3].map(area => details.filter(id => id.startsWith(String(area))).length), [20, 10, 10]);
  assert.equal(shared.jobs.length, 180, "the rest are kept with their short descriptions");
  assert.equal(shared.jobs.filter(j => !j.descriptionTruncated).length, 40);
  await fetched([], (id) => Number(id) < 1050);
  assert.deepEqual(details, Array.from({ length: 10 }, (_, i) => String(1050 + i)), "stored jobs aren't read again");
  // A refused key or spent quota ends the detail requests for the whole run, and says so.
  for (status of [401, 403, 429]) {
    const stopped = await fetched(["Leeds"]);
    assert.equal(details.length, 1, String(status));
    assert.equal(stopped.jobs.length, 120);
    assert.match(stopped.warning!, new RegExp(`^Couldn’t get full descriptions \\(HTTP ${status}`));
  }
  status = 500;
  assert.equal((await fetched([])).warning, undefined);
  assert.equal(details.length, 30, "one advert failing doesn't stop the others");
});

test("a remote job's full list of countries is stored, so it's placed the same way later", async () => {
  const regions = ["Austria", "Belgium", "Canada", "Denmark", "Finland", "Germany", "United States"];
  globalThis.fetch = async () => Response.json({ jobs: [{ title: "Analyst", companyName: "Example", guid: "https://himalayas.invalid/1", locationRestrictions: regions, description: "Analyst role" }] });
  const profile = relocating(["Berlin"]);
  const [job] = await fetchHimalayas(["Analyst"]);
  assert.doesNotMatch(job!.location!, /Germany/, "the short label leaves some out");
  const fresh = classifyJobLocation(job!, profile, local);
  assert.deepEqual([fresh.relocation, fresh.target], ["target", "Berlin"]);
  const id = insertJob(job!, meta);
  const stored = getJob(id)!;
  assert.deepEqual(stored.remoteRegions, regions);
  assert.deepEqual(classifyJobLocation(stored, profile, local), fresh);
  saveProfile(profile);
  assert.deepEqual(listJobs({ view: "new", location: "relocation" }).map(j => j.id), [id]);
  assert.deepEqual(listJobs({ view: "new", location: "local" }), []);
  updateJobDetails(id, { location: "Remote (Austria)" });
  assert.deepEqual(getJob(id)!.remoteRegions, [], "a corrected location replaces the source's list");
  assert.deepEqual(listJobs({ view: "new", location: "relocation" }), []);
});

test("one long line of countries is stored whole, and an unreadable list falls back to the location", async () => {
  const countries = "USA, Canada, Mexico, Brazil, Argentina, Austria, Belgium, Bulgaria, Croatia, Czechia, Denmark, Estonia, Finland, France, Greece, Hungary, Italy, Latvia, Lithuania, Netherlands, Poland, Portugal, Romania, Slovakia, Slovenia, Spain, Sweden, Switzerland, Norway, India, Singapore, Japan, Australia, New Zealand, Germany";
  assert.ok(countries.indexOf("Germany") > 300, "past both the old cap and the stored location");
  globalThis.fetch = async () => Response.json({ jobs: [{ id: 1, url: "https://remotive.invalid/1", title: "Analyst", company_name: "Example", candidate_required_location: countries, description: "Analyst role" }] });
  const [job] = await fetchRemotive();
  const id = insertJob(job!, meta);
  assert.deepEqual(getJob(id)!.remoteRegions, [countries]);
  assert.doesNotMatch(getJob(id)!.location!, /Germany/);
  for (const place of ["Germany", "Berlin"]) {
    const placed = classifyJobLocation(getJob(id)!, relocating([place]), local);
    assert.deepEqual(placed, classifyJobLocation(job!, relocating([place]), local));
    assert.deepEqual([placed.ok, placed.relocation, placed.target], [true, "target", place]);
  }
  saveProfile(relocating(["Berlin"]));
  assert.deepEqual(listJobs({ view: "new", location: "relocation" }).map(j => j.id), [id]);

  const other = insertJob({ ...vacancy, title: "Analyst elsewhere", remote: "remote", location: "Remote (Germany)", remoteRegions: ["Germany"] }, meta);
  for (const [stored, expected] of [["not json", []], ['{"a":1}', []], ["null", []], ['["Germany",null,3]', ["Germany"]]] as const) {
    run("UPDATE jobs SET remote_regions = ? WHERE id = ?", stored, other);
    assert.deepEqual(getJob(other)!.remoteRegions, expected, stored);
    assert.equal(listJobs({ view: "new", location: "relocation" }).length, 2, stored);
  }
  const huge = insertJob({ ...vacancy, title: "Malformed", location: "Remote", remoteRegions: Array.from({ length: 500 }, () => "x".repeat(100)) }, meta);
  assert.equal(getJob(huge)!.remoteRegions.join("").length, 10_000);
});

test("the location filter sorts stored jobs by the preferences as they are now", () => {
  saveProfile(relocating(["Scotland"]));
  const add = (title: string, location: string | null, remote: NormalisedJob["remote"] = "hybrid") => insertJob({ ...vacancy, title, location, remote }, meta);
  add("Home", "Belfast"); add("Unstated", null); add("Remote", "Remote (UK)", "remote"); add("Leith", "Leith"); add("London", "London");
  const titles = (location?: "local" | "relocation" | "remote") => {
    const found = listJobs({ view: "new", location }).map(j => j.title).sort();
    assert.equal(countJobs({ view: "new", location }), found.length);
    return found;
  };
  assert.equal(titles().length, 5);
  assert.deepEqual(titles("local"), ["Home", "Remote", "Unstated"]);
  assert.deepEqual(titles("relocation"), ["Leith", "London"]);
  assert.deepEqual(titles("remote"), ["Remote"]);
  assert.deepEqual(listJobs({ view: "new", location: "relocation", q: "leith" }).map(j => j.title), ["Leith"]);
  assert.equal(listJobs({ view: "new", location: "relocation", limit: 1, offset: 1 }).length, 1);
  saveProfile({ ...getProfile(), locations: ["Northern Ireland", "London"] });
  assert.deepEqual(titles("relocation"), ["Leith"]);
});

test("prompts carry the stance, places, timing and help, and nothing changes for someone staying put", () => {
  const details = { relocationLocations: ["Edinburgh", "Ireland"], relocationTimeline: "From March", relocationSupport: "required" as const };
  const seeking = preferencesBlock({ ...emptyProfile(), relocation: "seeking", ...details });
  assert.match(seeking, /^Willing to relocate: yes, actively looking to relocate$/m);
  assert.match(seeking, /^Relocation places: Edinburgh; Ireland$/m);
  assert.match(seeking, /^Relocation timing: From March$/m);
  assert.match(seeking, /^Employer help with relocating: required$/m);
  const open = preferencesBlock(relocating());
  assert.match(open, /open to relocating for the right role/);
  assert.match(open, /^Relocation places: anywhere$/m);
  assert.doesNotMatch(open, /timing|help with relocating/);
  // This wording is part of every saved assessment's basis.
  const staying = preferencesBlock({ ...emptyProfile(), relocation: "no", ...details });
  assert.equal(staying, preferencesBlock(emptyProfile()));
  assert.match(staying, /^Willing to relocate: no$/m);
  assert.doesNotMatch(staying, /Edinburgh|March|required$/m);
  assert.match(MATCH_SYSTEM, /Actively looking to relocate/);
  const job = { url: null, title: "Analyst", company: "X", location: "Edinburgh", remote: "hybrid", description: "Role" } as unknown as Parameters<typeof matchBasis>[0];
  assert.notEqual(matchBasis(job, relocating(["Edinburgh"]), candidateCv), matchBasis(job, relocating(["Leeds"]), candidateCv));
});

const contact = { fullName: "Test Candidate", email: "candidate@example.com", phone: "07700 900123", postcode: "BT1 1AA" };

test("a cover letter cites the relocation preferences for a move and stays silent otherwise", async () => {
  saveCv(candidateCv);
  saveProfile(relocating(["Scotland"], { relocation: "seeking", ...contact }));
  const letter = async (location: string) => {
    const id = insertJob({ ...vacancy, title: `Analyst ${location}`, location }, meta);
    return getDocument(await writeCoverLetter(id))!.content;
  };
  const moving = statementsOf(await letter("Edinburgh")).filter(s => s.sourceIds.includes("preferences"));
  assert.equal(moving.length, 1);
  assert.match(moving[0]!.text, /actively looking to relocate/);
  assert.deepEqual(moving[0]!.flags, [], "a relocation sentence is a grounded statement");
  assert.ok(statementsOf(await letter("Belfast")).every(s => !s.sourceIds.includes("preferences")));
  saveProfile({ ...getProfile(), relocation: "no" });
  assert.ok(statementsOf(await letter("Glasgow")).every(s => !s.sourceIds.includes("preferences")));
});

test("a letter mentions relocating only for a move and a way of working they accept", async () => {
  saveCv(candidateCv);
  const mentions = async (profile: Profile, job: Pick<NormalisedJob, "remote" | "location" | "remoteRegions">) => {
    saveProfile({ ...profile, ...contact });
    const id = insertJob({ ...vacancy, externalId: crypto.randomUUID(), ...job }, { ...meta, triage: "saved" as const });
    const letter = getDocument(await writeCoverLetter(id))!.content;
    assert.ok(letter.kind === "cover_letter");
    const cited = letter.paragraphs.some(p => p.sourceIds.includes("preferences"));
    assert.equal(!!letter.relocationEvidence, cited);
    return cited;
  };
  const edinburgh = (workModes: Profile["workModes"]) => relocating(["Edinburgh"], { workModes });
  const at = (remote: NormalisedJob["remote"], location = "Edinburgh") => ({ remote, location });
  assert.equal(await mentions(edinburgh(["remote"]), at("onsite")), false, "remote only, on-site job");
  assert.equal(await mentions(edinburgh(["remote"]), at("hybrid")), false, "remote only, hybrid job");
  assert.equal(await mentions(edinburgh(["hybrid"]), at("onsite")), false, "hybrid only, on-site job");
  assert.equal(await mentions(edinburgh(["hybrid"]), at("hybrid")), true, "hybrid is enough on its own");
  assert.equal(await mentions(edinburgh(["onsite"]), at("hybrid")), false, "on-site only, hybrid job");
  assert.equal(await mentions(edinburgh(["onsite"]), at("onsite")), true);
  assert.equal(await mentions(edinburgh(["onsite"]), at("unknown")), true, "the advert doesn't say");
  assert.equal(await mentions(edinburgh([]), at("hybrid")), true, "no ways of working ticked means any");
  assert.equal(await mentions(edinburgh(["remote", "hybrid", "onsite"]), at("onsite")), true);
  for (const vague of ["United Kingdom", "Various locations"]) {
    assert.equal(await mentions(edinburgh(["remote", "hybrid", "onsite"]), at("onsite", vague)), false, vague);
    assert.equal(await mentions(relocating([]), at("onsite", vague)), true, `${vague}, and they'd move anywhere`);
  }
  assert.equal(await mentions(relocating(["Berlin"]), { remote: "remote", location: "Remote (Austria +5 more)", remoteRegions: ["Austria", "Germany"] }), true);
});

test("a letter keeps the relocation preferences it was written from", async () => {
  saveCv(candidateCv);
  saveProfile(relocating(["Scotland"], { ...contact, relocationTimeline: "From March" }));
  const given = relocationPreferences(getProfile());
  const id = await writeCoverLetter(insertJob({ ...vacancy, location: "Edinburgh" }, meta));
  const evidence = () => { const c = getDocument(id)!.content; return c.kind === "cover_letter" ? c.relocationEvidence : null; };
  assert.equal(evidence(), given);
  saveProfile({ ...getProfile(), relocation: "no", relocationLocations: ["Berlin"], relocationTimeline: "" });
  assert.notEqual(relocationPreferences(getProfile()), given);
  assert.equal(evidence(), given);
  // Saving an edited letter can't replace, drop or add it.
  const saved = getDocument(id)!.content;
  assert.ok(saved.kind === "cover_letter");
  const { relocationEvidence: _, ...without } = saved;
  for (const edited of [{ ...saved, relocationEvidence: "Willing to relocate: to the Moon" }, without]) {
    assert.deepEqual(keepEvidence({ ...edited, recipient: "Ms Example" }, saved), { ...saved, recipient: "Ms Example" });
  }
  assert.ok(!("relocationEvidence" in keepEvidence(saved, without)));
});

test("the letter writer gets only the relocation preferences, and an invented moving date is an error", async () => {
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "sk-test-not-a-real-key");
  saveConfig((c) => { for (const task of ["cover_letter", "verify"] as const) c.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none", fast: false }; });
  saveCv(candidateCv);
  saveProfile(relocating(["Scotland"], { ...contact, salaryMin: 45678, relocationSupport: "required", relocationTimeline: "Within two months of an offer" }));
  let paragraphs = [{ text: "I am open to relocating to Edinburgh within two months of an offer.", sourceIds: ["preferences", "job"] }];
  const requests: Record<string, { instructions: string; input: string }> = {};
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    const req = JSON.parse(String(init?.body));
    const schema = req.text.format.name as string;
    requests[schema] = req;
    const data = schema === "fact_check"
      ? { results: [...String(req.input).matchAll(/<statement id="([^"]+)">/g)].map(m => ({ id: m[1], verdict: "supported", explanation: "" })) }
      : { recipientName: null, paragraphs, notes: [] };
    return Response.json({
      id: "resp_test", object: "response", status: "completed", model: "gpt-6.1-terra",
      output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }] }],
      usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
    });
  };
  const id = insertJob({ ...vacancy, location: "Edinburgh" }, meta)!;
  const first = statementsOf(getDocument(await writeCoverLetter(id))!.content);
  assert.deepEqual(first.flatMap(s => s.flags).filter(f => f.severity === "error"), []);
  const { instructions, input } = requests.cover_letter!;
  assert.ok(input.includes(`<candidate_preferences id="preferences">\n${relocationPreferences(getProfile())}\n</candidate_preferences>`));
  assert.match(instructions, /Never invent or imply a moving date, housing/);
  for (const secret of [contact.email, contact.phone, contact.postcode, "45678", "required"]) {
    assert.ok(!input.split("<candidate_fact_base>")[0]!.includes(secret), `${secret} stays out of the letter's preferences`);
  }
  assert.match(requests.fact_check!.input, /Within two months of an offer/);
  paragraphs = [{ text: "I will relocate to Edinburgh by 14 March 2031.", sourceIds: ["preferences"] }];
  const invented = statementsOf(getDocument(await writeCoverLetter(id))!.content);
  assert.ok(invented.some(s => s.flags.some(f => f.severity === "error")));
});

const yesNo = [{ value: "1", label: "Yes" }, { value: "0", label: "No" }];
const answerTo = (label: string, profile: Profile, { job = null, kind = "radio", options = kind === "radio" ? yesNo : [], hints = "" }: { job?: Parameters<typeof matchField>[3]; kind?: string; options?: { value: string; label: string }[]; hints?: string } = {}) => {
  const m = matchField(FormFieldSchema.parse({ key: "k", kind, label, options, hints }), profile, candidateCv, job);
  assert.ok(m, `"${label}" must never fall through to the AI`);
  return "value" in m ? m.value : `skip: ${m.skip}`;
};

test("plain form questions about relocating are answered where the profile settles them", async () => {
  const help = "Do you require relocation assistance?";
  for (const [relocationSupport, expected] of [["not_needed", /^0$/], ["required", /^1$/], ["preferred", /^skip: .*prefer help/], ["unspecified", /^skip: Your profile says whether you'd relocate/]] as const) {
    for (const label of [help, "Do you need any relocation support? *", "Will you need help with relocating?", "Do you need help with relocation costs?", "Relocation assistance required?"]) {
      assert.match(answerTo(label, relocating([], { relocationSupport })), expected, `${label} ${relocationSupport}`);
    }
  }
  const required = relocating([], { relocationSupport: "required" });
  const at = (location: string, profile: Profile, remote: NormalisedJob["remote"] = "onsite") => ({ place: classifyJobLocation({ remote, location }, profile, local), remote });
  assert.equal(answerTo(help, required, { job: at("Leeds", required) }), "1");
  assert.match(answerTo(help, required, { job: at("Belfast", required) }), /^skip: This job isn't clearly one you'd move for/);
  assert.match(answerTo(help, { ...required, relocation: "no" }), /^skip:/);

  const edinburgh = relocating(["Edinburgh"]);
  for (const label of ["Are you willing to relocate?", "ARE YOU WILLING TO RELOCATE? (Yes/No)", "Would you be open to relocating?", "Would you consider relocating?", "Willing to relocate *", "Open to relocation"]) {
    assert.equal(answerTo(label, edinburgh), "1", label);
    assert.equal(answerTo(label, emptyProfile()), "0", label);
    assert.equal(answerTo(label, edinburgh, { kind: "text" }), "Yes", label);
  }
  const tick = (label: string, option = label) => answerTo(label, edinburgh, { kind: "checkbox", options: [{ value: "on", label: option }] });
  assert.equal(tick("I am willing to relocate"), "true");
  assert.match(tick("Willing to relocate", "Not at the moment"), /^skip:/);
  // A yes has to be true of the job in front of them.
  const forThis = "Are you willing to relocate for this role?";
  assert.equal(answerTo(forThis, edinburgh, { job: at("Leith", edinburgh) }), "1");
  assert.match(answerTo(forThis, edinburgh), /^skip:/, "no job to judge");
  for (const label of [forThis, "Are you willing to relocate?"]) {
    for (const location of ["London", "United Kingdom"]) assert.match(answerTo(label, edinburgh, { job: at(location, edinburgh) }), /^skip: .*this particular job/, `${label} ${location}`);
    for (const location of ["Remote (Germany)", "Remote (EU only)", "Remote (USA)"]) {
      assert.match(answerTo(label, edinburgh, { job: at(location, edinburgh, "remote") }), /^skip: .*this particular job/, `${label} ${location}`);
      assert.match(answerTo(help, { ...edinburgh, relocationSupport: "required" }, { job: at(location, edinburgh, "remote") }), /^skip:/, location);
    }
    const berlin = relocating(["Berlin"]);
    assert.equal(answerTo(label, berlin, { job: at("Remote (Germany)", berlin, "remote") }), "1", "the same job for someone moving there");
    const onsiteOnly = { ...edinburgh, workModes: ["onsite" as const] };
    assert.match(answerTo(label, onsiteOnly, { job: at("Edinburgh", onsiteOnly, "hybrid") }), /^skip:/);
    const remoteOnly = { ...edinburgh, workModes: ["remote" as const] };
    assert.match(answerTo(label, remoteOnly, { job: at("Edinburgh", remoteOnly) }), /^skip:/);
  }

  assert.equal(matchField(FormFieldSchema.parse({ key: "k", kind: "text", label: "Referred by" }), relocating([]), candidateCv)?.hasOwnProperty("skip"), true);
  for (const label of ["Preferred relocation locations", "Preferred relocation city", "Where would you like to relocate to?", "Which cities would you consider relocating to?"]) {
    assert.equal(answerTo(label, relocating(["Edinburgh", "Leeds"]), { kind: "text" }), "Edinburgh, Leeds", label);
    assert.match(answerTo(label, emptyProfile(), { kind: "text" }), /^skip:/, label);
    assert.match(answerTo(label, relocating([]), { kind: "text" }), /^skip: Your profile doesn't name/, label);
  }

  // Through the form endpoint, the job decides whether a move is involved.
  saveCv(candidateCv);
  saveProfile(relocating(["Edinburgh"], { relocationSupport: "required" }));
  const ask = async (location: string, label: string) => {
    const job = getJob(insertJob({ ...vacancy, externalId: crypto.randomUUID(), title: `Analyst ${location}`, location }, meta)!)!;
    return (await answerForm({ fields: [FormFieldSchema.parse({ key: "k", kind: "radio", label, options: yesNo })] }, job)).fields[0]!.value;
  };
  assert.equal(await ask("Edinburgh", help), "1");
  assert.equal(await ask("Belfast", help), "");
  assert.equal(await ask("Edinburgh", forThis), "1");
  assert.equal(await ask("London", forThis), "");
  const german = getJob(insertJob({ ...vacancy, title: "Analyst Germany", location: "Remote (Germany)", remote: "remote", remoteRegions: ["Germany"] }, meta))!;
  const { fields: [willing] } = await answerForm({ fields: [FormFieldSchema.parse({ key: "k", kind: "radio", label: "Are you willing to relocate?", options: yesNo })] }, german);
  assert.deepEqual([willing!.value, willing!.source], ["", "none"], "an Edinburgh-only candidate on a Germany-only job");
});

test("every other form question about relocating is left for them, never guessed or sent to the AI", async () => {
  const labels = [
    // Negated
    "Are you unwilling to relocate?", "Are you not willing to relocate?", "Where would you not relocate?", "Is there any reason you couldn't relocate?",
    "Can you do this job without relocating?", "Can you relocate without assistance?",
    // Conditional
    "Are you willing to relocate if required?", "Are you willing to relocate at your own expense?", "Are you based nearby or willing to relocate?", "If you are not local, are you willing to relocate?",
    "Are you willing to relocate and travel weekly?", "Are you willing to relocate? If so, where?",
    // Time-bound
    "Can you relocate within two weeks?", "Are you willing to relocate immediately?", "When could you relocate?", "Are you able to relocate by 1 March?",
    // Money
    "Do you need to repay relocation expenses?", "Do you agree to repay relocation costs if you leave within a year?", "Will you need a relocation allowance above £5,000?", "What relocation support do you need?",
    "Have you received relocation assistance before?", "Would you like relocation assistance?", "Do you need sponsorship or relocation assistance?",
    // Particular places, however they're written, including one in the profile
    "Are you willing to relocate to London?", "are you willing to relocate to london?", "are you willing to relocate to edinburgh?", "ARE YOU WILLING TO RELOCATE TO LEITH?", "Would you relocate to the Moon?",
    // Something else
    "Why do you want to relocate?", "Have you ever relocated for work?", "Are you able to relocate?", "Relocation", "Current town (before relocating)",
  ];
  for (const profile of [
    relocating(["Edinburgh"], { relocation: "seeking", relocationSupport: "required", relocationTimeline: "From March" }),
    relocating([], { relocationSupport: "not_needed" }), { ...emptyProfile(), town: "Belfast", rightToWork: "british_irish" as const },
  ]) for (const label of labels) for (const kind of ["radio", "text", "textarea", "date"]) assert.match(answerTo(label, profile, { kind }), /^skip: /, `${label} (${kind})`);
  assert.match(answerTo("Would you move?", relocating([]), { hints: "willing_to_relocate" }), /^skip:/);
  // Options that say more than yes or no.
  for (const options of [["Yes, within two weeks", "Yes, within six months", "No"], ["Yes - at my own expense", "No"], ["I would relocate", "I wouldn't"]]) {
    assert.match(answerTo("Are you willing to relocate?", relocating([]), { options: options.map(label => ({ value: label, label })) }), /^skip:/, options.join("/"));
  }
  saveCv(candidateCv);
  saveProfile(relocating(["Edinburgh"]));
  const { fields, model } = await answerForm({ fields: labels.map((label, i) => FormFieldSchema.parse({ key: String(i), kind: "textarea", label })) }, null);
  assert.equal(model, null, "nothing was sent to the AI");
  assert.ok(fields.every(f => f.value === "" && f.source === "none"));
});
