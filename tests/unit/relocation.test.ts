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

const { db } = await import("../../src/lib/db");
const { getProfile, saveCv, saveProfile } = await import("../../src/lib/profile");
const { getConfig, saveConfig, setSecret } = await import("../../src/lib/settings");
const { countJobs, getJob, insertJob, listJobs, updateJobDetails } = await import("../../src/lib/jobs");
const { getDocument } = await import("../../src/lib/documents");
const { matchBasis } = await import("../../src/lib/matching/assess");
const { MATCH_SYSTEM, preferencesBlock, relocationPreferences } = await import("../../src/lib/ai/prompts");
const { writeCoverLetter } = await import("../../src/lib/cv/generate");
const { statementsOf } = await import("../../src/lib/cv/doc-types");
const { FormFieldSchema, answerForm, matchField } = await import("../../src/lib/autofill");
const { runFetch } = await import("../../src/lib/sources");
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
});

test("help with relocating is recognised only when the advert offers it", () => {
  for (const text of [
    "We offer a generous relocation package.", "Relocation assistance is available for the right candidate.",
    "Benefits: private healthcare, relocation support, pension", "We can help you relocate to Edinburgh.",
    "If you're not based nearby we offer relocation support.", "We'll cover your moving costs.",
    "Visa sponsorship and relocation allowance provided",
  ]) assert.equal(relocationSupportIn(text), "offered", text);
  for (const text of [
    "We do not offer relocation assistance.", "Unfortunately we're unable to provide visa sponsorship or relocation support.",
    "No relocation package is available for this role.", "Relocation support is not available.", "Relocation assistance: none",
    "Relocation costs must be met by the successful candidate.", "This role comes without relocation support",
    "We offer relocation support to managers. Relocation support is not offered for this role.",
  ]) assert.equal(relocationSupportIn(text), "refused", text);
  for (const text of [
    "", null, "You must be willing to relocate.", "The office relocation is planned for 2027.",
    "Relocation Support Worker for a housing charity.", "You'll manage relocation packages for our clients.", "A fast-moving team",
  ]) assert.equal(relocationSupportIn(text), null, String(text));
  assert.equal(detectsRelocationSupport("A relocation package is offered"), true);
  assert.equal(detectsRelocationSupport("We cannot offer a relocation package"), false);
  const started = performance.now();
  relocationSupportIn("we do not relocation and ".repeat(4000));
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

test("the letter writer gets only the relocation preferences, and an invented moving date is an error", async () => {
  delete process.env.JOBS_AI_PROVIDER;
  setSecret("openai_api_key", "sk-test-not-a-real-key");
  saveConfig((c) => { for (const task of ["cover_letter", "verify"] as const) c.ai.routes[task] = { model: "gpt-6.1-terra", effort: "none" }; });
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

test("form questions about relocating are answered only where the profile settles them", async () => {
  const yesNo = [{ value: "1", label: "Yes" }, { value: "0", label: "No" }];
  const answer = (label: string, profile: Profile, moving: boolean | null = null, kind = "radio") => {
    const m = matchField(FormFieldSchema.parse({ key: "k", kind, label, options: kind === "radio" ? yesNo : [] }), profile, candidateCv, moving);
    return m && "value" in m ? m.value : m && "skip" in m ? `skip: ${m.skip}` : null;
  };
  const help = "Do you require relocation assistance?";
  for (const [relocationSupport, expected] of [["not_needed", /^0$/], ["required", /^1$/], ["preferred", /^skip: .*prefer help/], ["unspecified", /^skip: Your profile says whether you'd relocate/]] as const) {
    assert.match(answer(help, relocating([], { relocationSupport }))!, expected, relocationSupport);
  }
  const required = relocating([], { relocationSupport: "required" });
  assert.match(answer(help, required, false)!, /^skip: This job is somewhere you can already work/);
  assert.match(answer(help, { ...required, relocation: "no" })!, /^skip:/);
  for (const label of ["Can you relocate without assistance?", "Are you willing to relocate at your own expense?", "What relocation support do you need?"]) {
    assert.match(answer(label, required)!, /^skip:/, label);
  }
  assert.equal(answer("Are you willing to relocate?", relocating(["Edinburgh"])), "1");
  assert.equal(answer("Are you willing to relocate?", emptyProfile()), "0");
  assert.equal(answer("Are you willing to relocate to Leith?", relocating(["Edinburgh"])), "1");
  assert.match(answer("Are you willing to relocate to London?", relocating(["Edinburgh"]))!, /^skip: London isn't one of the relocation places/);
  assert.equal(answer("When could you relocate?", relocating([], { relocationTimeline: "From March" }), null, "text"), "From March");
  assert.match(answer("When could you relocate?", emptyProfile(), null, "text")!, /^skip:/);
  // Through the form endpoint, the job decides whether a move is involved.
  saveCv(candidateCv);
  saveProfile(relocating(["Edinburgh"], { relocationSupport: "required" }));
  const ask = async (location: string) => {
    const job = getJob(insertJob({ ...vacancy, title: `Analyst ${location}`, location }, meta)!)!;
    return (await answerForm({ fields: [FormFieldSchema.parse({ key: "k", kind: "radio", label: help, options: yesNo })] }, job)).fields[0]!.value;
  };
  assert.equal(await ask("Edinburgh"), "1");
  assert.equal(await ask("Belfast"), "");
});
