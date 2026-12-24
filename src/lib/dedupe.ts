import { directListing, jobListing, linkKey } from "./job-url";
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

type Text = string | null | undefined;
const plain = (text: string) => text.toLowerCase().replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
const words = (text: Text) => plain(decodeEntities(text ?? "").normalize("NFKD").replace(/\p{M}/gu, ""));
/** Auto-apply's original reading, which keeps accents. In a regular expression `\b` ends a word at "é",
 * so "CaféNI" and "Café NI" are only the same this way. */
const accented = (text: Text) => plain(decodeEntities(text ?? "").normalize("NFKC"));

const phrase = (text: string) => ` ${text} `;
const contains = (text: string, part: string) => phrase(text).includes(phrase(part));

const employerName = (company: string) =>
  company.replace(/^the /, "").replace(/\b(?:ltd|limited|plc|llp|llc|inc|group|northern ireland|uk|ni)\b/g, "").replaceAll(" ", "");

export const employerKey = (company: string | null) => employerName(words(company));

/** Every name auto-apply finds an employer under: the one above and its original one. */
export const employerKeys = (company: string | null) =>
  [...new Set([employerKey(company), employerName(accented(company))])].filter(Boolean);

/** Stored with each job. Employers are looked up by the part before the bar. */
export function fingerprintOf({ company, title }: Pick<Vacancy, "company" | "title">) {
  return `${employerKey(company)}|${words(title)}`;
}

/** Place names and local spellings, used for both the location and any copy of it in the title. */
function local(text: string) {
  return text.replace(/\blondonderry\b/g, "derry").replace(/\bderry(?: derry)+\b/g, "derry")
    .replace(/\bco (?=(?:antrim|armagh|derry|down|fermanagh|tyrone)\b)/g, "county ")
    .replace(/\bco (?=(?:ordinat|operat))/g, "co");
}

const postcode = /\b(?:bt\d{1,2}(?: \d[a-z]{2})?|[a-z]{1,2}\d[a-z\d]? \d[a-z]{2})\b/;
const county = /\bcounty (?:antrim|armagh|derry|down|fermanagh|tyrone)\b/;

interface Place { all: string; town: string; postcode: string; county: string }

function placeOf(location: string | null): Place {
  const all = local(words(location)).replace(/\b(?:northern ireland|united kingdom|great britain|uk|ni|gb|hybrid|remote|on site|onsite)\b/g, "")
    .replace(/\s+/g, " ").trim();
  return {
    all,
    town: all.replace(postcode, " ").replace(county, " ").replace(/\s+/g, " ").trim(),
    postcode: postcode.exec(all)?.[0] ?? "",
    county: county.exec(all)?.[0] ?? "",
  };
}

/** One place contains the other, or one is unknown. */
const agree = (a: string, b: string) => !a || !b || contains(a, b) || contains(b, a);

/** Boards add different amounts of detail to the same town. */
function samePlace(a: Place, b: Place) {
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

const terms = (text: string) => text.replace(/\bfulltime\b/g, "full time").replace(/\bparttime\b/g, "part time")
  .replace(/\bftc\b/g, "fixed term contract").replace(/\b(?:sr|snr)\b/g, "senior").replace(/\b(?:jr|jnr)\b/g, "junior");

// "Contractor" can itself be the role, as well as an employment annotation.
const contractorNote = (title: string) =>
  /\(\s*contractor\s*\)|\[\s*contractor\s*\]|\s[-–—|]\s*contractor(?=\s+-|-\s|\s*(?:[–—|]|$))/i.test(title);

interface Heading { title: string; employment: string; contractor: boolean; place: string }

function asWritten(job: Vacancy, read: (text: Text) => string): Heading {
  const title = job.title.replace(reference, "");
  return {
    title: read(title), employment: read(job.contractType), contractor: contractorNote(title),
    place: read(job.location).replace(/\b(?:northern ireland|united kingdom|uk|ni|hybrid|remote|on site|onsite)\b/g, "").replace(/\s+/g, " ").trim(),
  };
}

/** Each heading as written, and tidied to remove what boards add to titles. */
const vacancyFacts = memo((job: Vacancy) => {
  const written = asWritten(job, words), place = placeOf(job.location);
  const unpaid = job.title.replace(reference, "").replace(pay, " ");
  const tidy: Heading = { title: terms(local(words(unpaid))), employment: terms(written.employment), contractor: contractorNote(unpaid), place: place.all };
  return { written, tidy, place };
});
const originalHeading = memo((job: Vacancy) => asWritten(job, accented));

interface Role { name: string; contracts: Set<string>; hours: Set<string>; length: Set<string> }

function roleOf({ title, employment, contractor }: Heading, places: string[], tidy: boolean): Role {
  const stated = employment + " " + title;
  const contracts = new Set<string>(stated.match(contractTypes));
  if (/\bcontractor\b/.test(employment)) contracts.add("contractor");
  // A board can append a region to the town even when its location field omits it.
  // Only drop that suffix after a known place, keeping qualifiers such as "UK Tax".
  const localTitle = title.replace(/ (?:northern ireland|united kingdom|uk|ni)$/, "");
  let name = phrase(places.some(place => localTitle.endsWith(" " + place)) ? localTitle : title);
  for (const place of places) name = name.replace(phrase(place), " ");
  name = name.replace(contractTypes, " ").replace(workingHours, " ").replace(/\b(?:hybrid|remote|on site|onsite|and)\b/g, " ");
  if (tidy) name = name.replace(months, " ").replace(/\bimmediate start\b/g, " ");
  const tokens = name.trim().split(/\s+/);
  if (tokens.length > 1 && contractor && tokens.includes("contractor")) {
    tokens.splice(tokens.indexOf("contractor"), 1);
    contracts.add("contractor");
  }
  if (tidy) {
    const contract = tokens.length > 1 && tokens.at(-1) === "contract";
    if (contract) tokens.pop();
    // Boards use these words for any limited contract, so they only conflict with a permanent post.
    if (!contracts.size && (contract || /\b(?:contract|interim|seasonal|casual)\b/.test(employment))) {
      for (const type of ["temporary", "fixed term", "contractor"]) contracts.add(type);
    }
  }
  // Keep grades, specialisms and seniority even on otherwise identical templates.
  return {
    name: tokens.sort().join(" "),
    contracts,
    hours: new Set(stated.match(workingHours)),
    length: new Set(tidy ? title.match(months)?.map(text => text.replace(/s$/, "")) : []),
  };
}

// JSON-LD can list several employment types in any order.
const conflict = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && a.isDisjointFrom(b);
const termsConflict = (a: Role, b: Role) => conflict(a.contracts, b.contracts) || conflict(a.hours, b.hours) || conflict(a.length, b.length);

function tidyRoles(a: Vacancy, b: Vacancy) {
  const one = vacancyFacts(a), two = vacancyFacts(b);
  // Strip either advert's place from both titles, longest first.
  const places = [...new Set([one.place.all, two.place.all, one.place.town, two.place.town])].filter(Boolean).sort((x, y) => y.length - x.length);
  return [roleOf(one.tidy, places, true), roleOf(two.tidy, places, true)] as const;
}

/** Auto-apply's original rule. Leave it as it is: the tidier comparison may add matches, but must never
 * release an application that this one held. Auto-apply also runs it on the original reading, below. */
function sameWrittenRole(a: Heading, b: Heading) {
  if (!agree(a.place, b.place)) return false;
  const shared = (a.place.length < b.place.length ? a.place : b.place) || a.place || b.place;
  const [one, two] = [a, b].map(heading => roleOf(heading, [heading.place, shared].filter(Boolean), false)) as [Role, Role];
  return !!one.name && one.name === two.name && !termsConflict(one, two);
}

export const sameOriginalRole = (a: Vacancy, b: Vacancy) => sameWrittenRole(originalHeading(a), originalHeading(b));

/** The same role in a compatible place, with no conflicting contract, hours or contract length. */
export function sameRole(a: Vacancy, b: Vacancy) {
  const one = vacancyFacts(a), two = vacancyFacts(b);
  if (sameWrittenRole(one.written, two.written)) return true;
  if (!samePlace(one.place, two.place)) return false;
  const [first, second] = tidyRoles(a, b);
  return !!first.name && first.name === second.name && !termsConflict(first, second);
}

const removable = "permanent temporary fixed term full part time fulltime parttime ftc contract contractor hybrid remote on site onsite and immediate start " +
  "months co county northern ireland united kingdom great britain uk ni gb up to from circa per annum pa p a an hour ph h k";

// Compares single words, because sameWrittenRole ignores their order. Pay can be joined to its unit or to
// the next word: "£12.50ph" is read as "12 50ph", and "£35kto £40k" as "35kto 40k".
const joinedPay = /^(?:hour|annum|(?:to)?\d+k?(?:to$)?)+/;
const plainWord = (word: string) => terms(word.replace(joinedPay, "")).replace(/^londonderry$/, "derry").replace(/^co(?=ordinat|operat)/, "").replace(/^month$/, "months");

/** Splits jobs so that sameRole can only be true within a group, without comparing every pair. */
export function byRole<T extends Vacancy>(jobs: T[]): T[][] {
  // Ignore every word that sameRole might strip from one of these titles, including pay and contract lengths.
  const ignored = new Set([removable, ...jobs.flatMap(job => [vacancyFacts(job).place.all, vacancyFacts(job).written.place])].join(" ").split(" ").map(plainWord));
  const role = (job: T) => [...new Set(vacancyFacts(job).written.title.split(" ").map(plainWord))]
    .filter(word => word && !ignored.has(word)).sort().join(" ");
  return [...Map.groupBy(jobs, role).values()];
}

const phrasesOf = (read: (text: Text) => string) => memo(({ description }: Advert) => {
  const tokens = read(description).split(" ");
  const result = new Set<string>();
  for (let i = 2; i < tokens.length; i++) result.add(tokens[i - 2] + " " + tokens[i - 1] + " " + tokens[i]);
  return result;
});
const phrases = phrasesOf(words), originalPhrases = phrasesOf(accented);

const MIN_SHARED = 12;
const SUBSTANTIAL = 40;
const isSnippet = (job: Advert) => !!job.descriptionTruncated || /(?:…|\.{3})\s*$/.test(job.description);

/**
 * Counts distinct three-word sequences, so repetition adds no weight. "same" needs substantial overlap
 * with the longer text, or a long snippet that the longer text contains. An employer's standard
 * paragraph is usually shorter than that. "unclear" says nothing either way: too little text, or
 * excerpts that may come from different parts of one advert.
 */
export function compareText(a: Advert, b: Advert): "same" | "different" | "unclear" {
  const left = phrases(a), right = phrases(b);
  const shared = left.intersection(right).size;
  const [small, large] = left.size < right.size ? [left.size, right.size] : [right.size, left.size];
  const cut = [isSnippet(a), isSnippet(b)];
  if (shared >= MIN_SHARED && shared >= 0.7 * large) return "same";
  if (shared >= SUBSTANTIAL && shared >= 0.8 * small && cut[left.size < right.size ? 0 : 1]) return "same";
  return !cut.includes(true) && small >= SUBSTANTIAL && shared < 0.3 * small ? "different" : "unclear";
}

/** Auto-apply's original text rule, on its original reading. */
export function sameOriginalText(a: Advert, b: Advert) {
  const left = originalPhrases(a), right = originalPhrases(b);
  const shared = left.intersection(right).size;
  return shared >= MIN_SHARED && shared >= 0.7 * Math.max(left.size, right.size);
}

type Linked = Pick<Listing, "source" | "externalId" | "url" | "applyUrl">;

const linkFacts = memo((job: Linked) => {
  const own = jobListing(job.url), apply = jobListing(job.applyUrl ?? null);
  const adverts = [own, apply].filter(listing => listing !== null).map(listing => `${listing.board}:${listing.id}`);
  return { own, page: job.url ? linkKey(job.url) : null, adverts: new Set(adverts) };
});

/** The adverts on known boards that a listing is, or applies through. Any other link, such as a careers
 * page, may be shared by several vacancies. */
export const advertKeys = (job: Linked) => [...linkFacts(job).adverts];

/** The board on which these have different numbers: another vacancy, or the same one posted again. */
function separateNumbers(a: Linked, b: Linked) {
  if (a.source === b.source && a.externalId && b.externalId) return a.externalId === b.externalId ? null : a.source;
  const one = linkFacts(a).own, two = linkFacts(b).own;
  return one && two && one.board === two.board && one.id !== two.id ? one.board : null;
}

// These boards publish separate posts with the same title and employer. Trust their numbers.
const NUMBERED = new Set(["hscni", "nics", "jobapplyni"]);
const competition = (job: Linked) => /^IRC\d+$/.test(job.externalId ?? "") ? job.externalId!.toLowerCase() : null;

/** What the links and headings settle by themselves, or null if the adverts have to be compared. */
function outline(a: Omit<Listing, "description">, b: Omit<Listing, "description">): Match | null {
  const one = linkFacts(a), two = linkFacts(b);
  if (one.own && one.page === two.page) return "duplicate";
  if (NUMBERED.has(separateNumbers(a, b) ?? "")) return "distinct";
  if (!one.adverts.isDisjointFrom(two.adverts)) return "duplicate";
  if (employerKey(a.company) !== employerKey(b.company) || !sameRole(a, b)) return "distinct";
  // sameRole keeps auto-apply's original leniency about contracts. Listings with conflicting terms are separate jobs.
  return termsConflict(...tidyRoles(a, b)) ? "distinct" : null;
}

/** A cheap first pass that doesn't need the descriptions. */
export const worthComparing = (a: Omit<Listing, "description">, b: Omit<Listing, "description">) => outline(a, b) !== "distinct";

export const DUPLICATE_WINDOW_DAYS = 60;

/** Only definite evidence makes a duplicate, because importing one discards it: the same advert on a
 * known board, a shared reference or matching text. Anything less is kept for you to review. */
export function compareListings(a: Listing, b: Listing): Match {
  const settled = outline(a, b);
  if (settled) return settled;
  const verdict = compareAdverts(a, b);
  // You can apply to each NIJobs and NIJobFinder advert separately, and auto-apply checks them against
  // each other. Unless the headings are identical, keep both and flag them for review.
  const [one, two] = [directListing(a.url), directListing(b.url)];
  if (verdict === "duplicate" && one && two && fingerprintOf(a) !== fingerprintOf(b)) return "possible";
  return verdict;
}

function compareAdverts(a: Listing, b: Listing): Match {
  const employer = !!employerKey(a.company);
  const first = vacancyReference(a) ?? competition(a), second = vacancyReference(b) ?? competition(b);
  if (first && second && first !== second) return "distinct";
  if (first && second && employer) return "duplicate";
  const text = compareText(a, b);
  if (text === "different") return "distinct";
  const page = linkFacts(a).page;
  const same = text === "same" || (!!page && page === linkFacts(b).page);
  const recent = Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) <= DUPLICATE_WINDOW_DAYS * 86400_000;
  if (!same) return employer && recent ? "possible" : "distinct";
  return recent && !separateNumbers(a, b) ? "duplicate" : "possible";
}
