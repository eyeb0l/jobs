import { directListing, jobListing, linkKey, canonicalJobUrl } from "./job-url";
import { decodeEntities } from "./text";

/**
 * Decides whether two adverts describe the same vacancy. Capture, fetching, the duplicate review and
 * auto-apply share these rules. Auto-apply needs stricter corroboration (see auto-apply/duplicates.ts).
 */
export interface Vacancy {
  company: string | null;
  title: string;
  location: string | null;
  contractType?: string | null;
}

export interface Advert {
  title: string;
  description: string;
  descriptionTruncated?: boolean | number;
}

export interface Listing extends Vacancy, Advert {
  source: string;
  externalId: string | null;
  url: string | null;
  applyUrl?: string | null;
  createdAt: string;
}

/** "duplicate": the same vacancy. "possible": worth your review, but never discarded automatically. */
export type Match = "duplicate" | "possible" | "distinct";

/** Derive each listing's details once: a large employer means many comparisons. Listings are never modified in place. */
function memo<K extends object, V>(derive: (key: K) => V) {
  const known = new WeakMap<K, V>();
  return (key: K) => {
    if (!known.has(key)) known.set(key, derive(key));
    return known.get(key)!;
  };
}

function words(text: string | null | undefined) {
  return decodeEntities(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’‘`]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

const phrase = (text: string) => ` ${text} `;
const contains = (text: string, part: string) => phrase(text).includes(phrase(part));

export function employerKey(company: string | null) {
  return words(company).replace(/^the /, "").replace(/\b(?:ltd|limited|plc|llp|llc|inc|group|northern ireland|uk|ni)\b/g, "").replaceAll(" ", "");
}

/** Stored with each job. Employers are looked up by the part before the bar. */
export function fingerprintOf({ company, title }: Pick<Vacancy, "company" | "title">) {
  return `${employerKey(company)}|${words(title)}`;
}

/** Place names and local spellings, used for both the location and any copy of it in the title. */
function local(text: string | null) {
  return words(text).replace(/\blondonderry\b/g, "derry").replace(/\bderry(?: derry)+\b/g, "derry")
    .replace(/\bco (?=(?:antrim|armagh|derry|down|fermanagh|tyrone)\b)/g, "county ")
    .replace(/\bco (?=(?:ordinat|operat))/g, "co");
}

const postcode = /\b(?:bt\d{1,2}(?: \d[a-z]{2})?|[a-z]{1,2}\d[a-z\d]? \d[a-z]{2})\b/;
const county = /\bcounty (?:antrim|armagh|derry|down|fermanagh|tyrone)\b/;

function placeOf(location: string | null) {
  const all = local(location).replace(/\b(?:northern ireland|united kingdom|great britain|uk|ni|gb|hybrid|remote|on site|onsite)\b/g, "")
    .replace(/\s+/g, " ").trim();
  return {
    all,
    town: all.replace(postcode, " ").replace(county, " ").replace(/\s+/g, " ").trim(),
    postcode: postcode.exec(all)?.[0] ?? "",
    county: county.exec(all)?.[0] ?? "",
  };
}
type Place = ReturnType<typeof placeOf>;

/** Boards add different amounts of detail to the same town. Unknown places do not conflict. */
function samePlace(a: Place, b: Place) {
  const agree = (x: string, y: string) => !x || !y || contains(x, y) || contains(y, x);
  if (agree(a.all, b.all)) return true;
  return !!a.town && !!b.town && agree(a.town, b.town) && agree(a.postcode, b.postcode) && agree(a.county, b.county);
}

// Only use labelled references, never a bare listing number or source ID.
const reference = /\b(?:(?:job|vacancy)\s+)?(?:ref(?:erence)?|requisition)\b\.?(?:\s*(?:no\b\.?|number\b|id\b))?\s*(?:[:#-]\s*)?((?=[a-z0-9_./-]*\d)[a-z0-9_/-]+(?:\.[a-z0-9_/-]+)*)\b/i;

export const vacancyReference = memo(({ title, description }: Advert) =>
  reference.exec(title + "\n" + description)?.[1]?.toLowerCase() ?? null);

const contractTypes = /\b(?:permanent|temporary|fixed term)\b/g;
const workingHours = /\b(?:full time|part time)\b/g;
const months = /\b\d{1,2} months?\b/g;
const pay = /(?:\b(?:up to|from|circa)\s+)?£\s?\d[\d,.]*k?(?:\s*(?:-|–|—|to)\s*£?\s?\d[\d,.]*k?)?(?:\s*(?:per annum|p\.?a\b\.?|per hour|an hour|p\.?h\b\.?))?/gi;

const annotations = /\b(?:hybrid|remote|on site|onsite|and|immediate start)\b/g;

const terms = (text: string) => text.replace(/\bfulltime\b/g, "full time").replace(/\bparttime\b/g, "part time")
  .replace(/\bftc\b/g, "fixed term contract").replace(/\b(?:sr|snr)\b/g, "senior").replace(/\b(?:jr|jnr)\b/g, "junior");

const vacancyFacts = memo((job: Vacancy) => {
  // "Contractor" can itself be the role, as well as an employment annotation.
  const raw = job.title.replace(reference, "").replace(pay, " ");
  const contractor = /\(\s*contractor\s*\)|\[\s*contractor\s*\]|\s[-–—|]\s*contractor(?=\s+-|-\s|\s*(?:[–—|]|$))/i.test(raw);
  return { title: terms(local(raw)), employment: terms(words(job.contractType)), contractor, place: placeOf(job.location) };
});

function roleOf(job: Vacancy, places: string[]) {
  const { title, employment, contractor } = vacancyFacts(job);
  const stated = employment + " " + title;
  const contracts = new Set(stated.match(contractTypes));
  if (/\bcontractor\b/.test(employment)) contracts.add("contractor");
  // A board can append a region to the town even when its location field omits it.
  // Only drop that suffix after a known place, keeping qualifiers such as "UK Tax".
  const localTitle = title.replace(/ (?:northern ireland|united kingdom|uk|ni)$/, "");
  let name = phrase(places.some(place => localTitle.endsWith(" " + place)) ? localTitle : title);
  for (const place of places) name = name.replace(phrase(place), " ");
  name = name.replace(contractTypes, " ").replace(workingHours, " ").replace(months, " ")
    .replace(annotations, " ").trim().replace(/(\S) +contract$/, "$1");
  const tokens = name.split(/\s+/);
  if (tokens.length > 1 && contractor && tokens.includes("contractor")) {
    tokens.splice(tokens.indexOf("contractor"), 1);
    contracts.add("contractor");
  }
  // Keep grades, specialisms and seniority even on otherwise identical templates.
  return {
    name: tokens.sort().join(" "),
    contracts,
    hours: new Set(stated.match(workingHours)),
    length: new Set(title.match(months)?.map(text => text.replace(/s$/, ""))),
  };
}

/** The same role in a compatible place, with no conflicting contract, hours or contract length. */
export function sameRole(a: Vacancy, b: Vacancy) {
  const here = vacancyFacts(a).place, there = vacancyFacts(b).place;
  if (!samePlace(here, there)) return false;
  // Strip either advert's place from both titles, longest first.
  const places = [...new Set([here.all, there.all, here.town, there.town])].filter(Boolean).sort((x, y) => y.length - x.length);
  const first = roleOf(a, places), second = roleOf(b, places);
  // JSON-LD can list several employment types in any order.
  const conflict = (x: Set<string>, y: Set<string>) => x.size > 0 && y.size > 0 && x.isDisjointFrom(y);
  if (conflict(first.contracts, second.contracts) || conflict(first.hours, second.hours) || conflict(first.length, second.length)) return false;
  return !!first.name && first.name === second.name;
}

const removable = "permanent temporary fixed term full part time contract contractor hybrid remote on site onsite and immediate start northern ireland united kingdom uk ni";

/** Splits jobs so that sameRole can only be true within a group, without comparing every pair. */
export function byRole<T extends Vacancy>(jobs: T[]): T[][] {
  // Ignore every word that sameRole might strip from one of these titles.
  const ignored = new Set([removable, ...jobs.map(job => vacancyFacts(job).place.all)].join(" ").split(" "));
  const role = (job: T) => vacancyFacts(job).title.replace(months, " ").split(/\s+/).filter(word => !ignored.has(word)).sort().join(" ");
  return [...Map.groupBy(jobs, role).values()];
}

const phrases = memo(({ description }: Advert) => {
  const tokens = words(description).split(" ");
  const result = new Set<string>();
  for (let i = 2; i < tokens.length; i++) result.add(tokens[i - 2] + " " + tokens[i - 1] + " " + tokens[i]);
  return result;
});

const MIN_SHARED = 12;
const MIN_FULL_TEXT = 40;
const isSnippet = (job: Advert) => !!job.descriptionTruncated || /(?:…|\.{3})\s*$/.test(job.description);

/**
 * Counts distinct three-word sequences, so repetition adds no weight. "same" needs substantial overlap
 * with the longer text, or a snippet that the longer text contains. The minimum keeps short boilerplate
 * from matching anything. "unknown" means there isn't enough text to compare.
 */
export function compareText(a: Advert, b: Advert): "same" | "partial" | "different" | "unknown" {
  const left = phrases(a), right = phrases(b);
  const shared = left.intersection(right).size;
  const [small, large] = left.size < right.size ? [left.size, right.size] : [right.size, left.size];
  const cut = [isSnippet(a), isSnippet(b)];
  if (shared >= MIN_SHARED && shared >= 0.7 * large) return "same";
  if (shared >= MIN_SHARED && shared >= 0.8 * small && cut[left.size < right.size ? 0 : 1]) return "same";
  if (small < MIN_SHARED) return "unknown";
  // Two long excerpts of one advert normally overlap. A single excerpt can come from any part of it.
  if (cut.includes(true)) return cut[0] && cut[1] && small >= MIN_FULL_TEXT && shared < 0.1 * small ? "partial" : "unknown";
  return small >= MIN_FULL_TEXT && shared < 0.3 * small ? "different" : "partial";
}

/** Whether a link points at one advert, rather than a careers page shared by several. */
export function identifiesAdvert(url: string) {
  if (jobListing(url)) return true;
  const link = canonicalJobUrl(url);
  return URL.canParse(link) && /\d{3}/.test(new URL(link).pathname + new URL(link).search);
}

type Linked = Pick<Listing, "source" | "externalId" | "url" | "applyUrl">;

const linkFacts = memo((job: Linked) => ({
  advert: job.url ? linkKey(job.url) : null,
  apply: job.applyUrl ? linkKey(job.applyUrl) : null,
  listing: jobListing(job.url),
}));

function sharedLink(a: Linked, b: Linked): "advert" | "page" | null {
  const one = linkFacts(a), two = linkFacts(b);
  if (one.advert && one.advert === two.advert) return "advert";
  const linked = (one.advert && one.advert === two.apply && a.url) || (one.apply && one.apply === two.advert && b.url);
  if (linked) return identifiesAdvert(linked) ? "advert" : "page";
  if (one.apply && one.apply === two.apply) return jobListing(a.applyUrl!) ? "advert" : "page";
  return null;
}

// These boards publish separate posts with the same title and employer. Trust their numbers.
const NUMBERED = new Set(["hscni", "nics", "jobapplyni"]);
const competition = (job: Linked) => /^IRC\d+$/.test(job.externalId ?? "") ? job.externalId!.toLowerCase() : null;

function separatePosts(a: Linked, b: Linked) {
  if (a.source === b.source && NUMBERED.has(a.source) && a.externalId && b.externalId) return a.externalId !== b.externalId;
  const one = linkFacts(a).listing, two = linkFacts(b).listing;
  return !!one && !!two && one.board === two.board && NUMBERED.has(one.board) && one.id !== two.id;
}

/** Boards label the same limited contract differently, but never call it permanent. */
function contractConflict(a: Vacancy, b: Vacancy) {
  const [one, two] = [a, b].map(job => {
    const { title, employment } = vacancyFacts(job);
    const stated = [employment, ...title.match(contractTypes) ?? [], / contract$/.exec(title)?.[0]].join(" ");
    if (/\bpermanent\b/.test(stated)) return "permanent";
    return /\b(?:contract|contractor|temporary|fixed term|interim|seasonal|casual)\b/.test(stated) ? "limited" : null;
  });
  return !!one && !!two && one !== two;
}

/** A cheap first pass that doesn't need the descriptions. */
export function worthComparing(a: Omit<Listing, "description">, b: Omit<Listing, "description">) {
  if (sharedLink(a, b)) return true;
  return !separatePosts(a, b) && employerKey(a.company) === employerKey(b.company) && sameRole(a, b);
}

export const DUPLICATE_WINDOW_DAYS = 60;

export function compareListings(a: Listing, b: Listing): Match {
  const link = sharedLink(a, b);
  if (link === "advert") return "duplicate";
  const employer = employerKey(a.company);
  if (separatePosts(a, b) || employer !== employerKey(b.company) || !sameRole(a, b) || contractConflict(a, b)) return "distinct";

  const verdict = judge(a, b, !!employer, link === "page");
  // You can apply to each NIJobs and NIJobFinder advert separately, and auto-apply checks them against
  // each other. Unless the headings are identical, keep both and flag them for review.
  const [one, two] = [directListing(a.url), directListing(b.url)];
  if (verdict === "duplicate" && one && two && fingerprintOf(a) !== fingerprintOf(b)) return "possible";
  return verdict;
}

function judge(a: Listing, b: Listing, employer: boolean, sameApplyPage: boolean): Match {
  const first = vacancyReference(a) ?? competition(a), second = vacancyReference(b) ?? competition(b);
  if (first && second && first !== second) return "distinct";
  if (first && second && employer) return "duplicate";
  const text = compareText(a, b);
  if (text === "different") return "distinct";
  const same = text === "same" || sameApplyPage;
  if (!employer && text !== "same") return "distinct";
  const days = Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) / 86400_000;
  if (days > DUPLICATE_WINDOW_DAYS) return same ? "possible" : "distinct";
  if (same) return "duplicate";
  // With no text to compare, the places must match rather than merely not conflict.
  const placed = !!vacancyFacts(a).place.all === !!vacancyFacts(b).place.all;
  return text === "unknown" && placed ? "duplicate" : "possible";
}
