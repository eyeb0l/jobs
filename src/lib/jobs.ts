import "server-only";
import { JOB_TEXT_LIMIT, jobBlock } from "./ai/prompts";
import { newId, openJSON, sealJSON, sha256 } from "./crypto";
import { all, db, get, now, run, tx } from "./db";
import { advertKeys, compareListings, fingerprintOf, worthComparing, type Listing, type Match } from "./dedupe";
import type { JobSearch } from "./job-search";
import { canonicalJobUrl, directListing, jobListing, linkKey, urlDedupeKey } from "./job-url";
import { assessLocation, classifyJobLocation, needsMove } from "./location";
import { adaptiveColumns, adaptiveShift, type AdaptiveAttributes, type AdaptiveEvidence } from "./matching/adaptive";
import { advertBatch, analyseAdvert, documentWarning, type AdvertDocuments } from "./matching/documents";
import type { MatchResult, ScreenResult } from "./matching/schema";
import type { CvMatch } from "./matching/cv";
import { belowSalary } from "./matching/salary";
import { discoveryMatcher } from "./matching/transfer";
import { keywordExclusion, titleExcluded } from "./matching/heuristic";
import { advertWords, deadlinePassed, ukDate, ukDayStart } from "./text";
import { getCv, getProfile } from "./profile";
import { getConfig } from "./settings";
import type { NormalisedJob, RemoteType, Triage } from "./types";

export interface Job {
  id: string;
  source: string;
  externalId: string | null;
  url: string | null;
  applyUrl: string | null;
  title: string;
  company: string | null;
  location: string | null;
  foundNear: string | null;
  remote: RemoteType;
  /** Every place a remote role is limited to. Empty when the source only gave a location. */
  remoteRegions: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  salaryText: string | null;
  contractType: string | null;
  description: string;
  descriptionTruncated: boolean;
  postedAt: string | null;
  closingDate: string | null;
  triage: Triage;
  locationOk: boolean;
  filterReason: string | null;
  prescore: number | null;
  matchScore: number | null;
  matchVerdict: string | null;
  matchBasis: string | null;
  matchModel: string | null;
  matchedAt: string | null;
  matchError: string | null;
  screenScore: number | null;
  screenBlocker: number | null;
  screenModel: string | null;
  screenedAt: string | null;
  screenError: string | null;
  screenReviewOnly: boolean;
  coverLetterRequested: boolean | null;
  documentPolicy: AdvertDocuments;
  documentWarning: string | null;
  createdAt: string;
  updatedAt: string;
  applicationStatus: string | null;
  /** False for a recruiter call with no advert attached, so there is nothing to assess or tailor a CV to. */
  hasVacancy: boolean;
}

interface JobRow {
  id: string;
  source: string;
  external_id: string | null;
  url: string | null;
  apply_url: string | null;
  title: string;
  company: string | null;
  location: string | null;
  found_near: string | null;
  remote: RemoteType;
  remote_regions: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  salary_text: string | null;
  contract_type: string | null;
  description: string;
  description_truncated: number;
  posted_at: string | null;
  closing_date: string | null;
  triage: Triage;
  location_ok: number;
  filter_reason: string | null;
  prescore: number | null;
  match_score: number | null;
  match_verdict: string | null;
  match_json: string | null;
  match_basis: string | null;
  match_model: string | null;
  matched_at: string | null;
  match_error: string | null;
  screen_score: number | null;
  screen_blocker: number | null;
  screen_json: string | null;
  screen_model: string | null;
  screened_at: string | null;
  screen_error: string | null;
  screen_review_only: number;
  cover_letter_requested: number | null;
  created_at: string;
  updated_at: string;
  application_status?: string | null;
  has_vacancy: number;
}

/** Room for every country in the world, in one entry or many. Only a malformed feed would reach it. */
const MAX_REGION_CHARS = 10_000;

function regionsJson(regions: string[] | undefined): string | null {
  let room = MAX_REGION_CHARS;
  const kept: string[] = [];
  for (const region of regions ?? []) {
    if (room <= 0) break;
    kept.push(region.slice(0, room));
    room -= region.length;
  }
  return kept.length ? JSON.stringify(kept) : null;
}

/** Anything unreadable counts as no list, so the job is placed by its location text instead. */
function regionsOf({ remote_regions }: Pick<JobRow, "remote_regions">): string[] {
  try {
    const regions: unknown = JSON.parse(remote_regions ?? "[]");
    return Array.isArray(regions) ? regions.filter((region) => typeof region === "string") : [];
  } catch {
    return [];
  }
}

export const DESCRIPTION_LIMIT = 60_000;

// Both 1 (missing text) and 2 (missing check) hold every automatic action.
// Only a missing check can be resolved without changing the saved words.
const UNCHECKED = 2;
export type EditableJob = Job & { advertRevision: string; descriptionUnverified: boolean };

// Every editor submits its copy of the text, even for salary-only edits.
// A correction in another tab must survive a later save from this form.
const editFields = ["id", "title", "company", "location", "remote", "salary_text", "contract_type",
  "url", "apply_url", "external_id", "description", "description_truncated", "closing_date"] as const;
type EditRow = Pick<JobRow, typeof editFields[number]>;
function editRevision(r: EditRow) {
  return sha256(JSON.stringify(editFields.map(key => r[key])));
}

const normaliseLineEndings = (text: string) => text.replace(/\r\n?/g, "\n");

// The browser may already have cut pasted text at maxlength. A trailing
// space must not turn the clipped text into an apparently complete advert.
export function advertInput(raw: string) {
  const text = normaliseLineEndings(raw);
  return text.length >= DESCRIPTION_LIMIT ? text : text.trim();
}

// The list, job page and application checks often read the same advert.
// Keep only digests, decisions and source offsets. Key the exact text (including lone UTF-16
// surrogates) and the assessment hint, never the job id or its timestamp.
// Captured length and truncation still apply on every read below.
type Reading = ReturnType<typeof analyseAdvert>;
type AdvertRow = Pick<JobRow, "description" | "description_truncated" | "cover_letter_requested">;
const recentPolicies = new Map<string, Reading>();
function readPolicy(text: string, requested: boolean, analyse: typeof analyseAdvert): Reading {
  const key = sha256(JSON.stringify([text, requested]));
  const hit = recentPolicies.get(key);
  if (hit) return hit;
  const result = analyse(text, requested);
  if (recentPolicies.size >= 256) recentPolicies.delete(recentPolicies.keys().next().value!);
  recentPolicies.set(key, result);
  return result;
}

// Older rows can reach the storage limit without a truncation flag. An unseen
// instruction could change what the employer accepts, even after assessment.
function readJobAdvert(r: AdvertRow, analyse = analyseAdvert): Reading {
  const result = readPolicy(r.description, r.cover_letter_requested === 1, analyse);
  const { policy } = result;
  if (policy.packets === "review" && policy.reason === "authorship") return result;
  if (r.description_truncated || r.description.length >= DESCRIPTION_LIMIT) {
    return { policy: { ...policy, packets: "review", reason: "incomplete" }, passages: [] };
  }
  if (r.description.length > JOB_TEXT_LIMIT && policy.packets !== "review") {
    return { policy: { ...policy, packets: "review", reason: "length" }, passages: [] };
  }
  return result;
}

export function documentPolicyFor(r: AdvertRow): AdvertDocuments {
  return { ...readJobAdvert(r).policy };
}

// Finder's message field is compulsory. NIJobs tells us which control
// it has only when the browser inspects the form.
export function applicationWarning(policy: AdvertDocuments, url: string | null) {
  if (policy.packets === "cv" && directListing(url)?.site === "NIJobFinder") {
    return "NIJobFinder requires a message but the advert rules out a letter.";
  }
  return documentWarning(policy);
}

export function documentCheck(policy: AdvertDocuments, warning: string | null) {
  if (policy.packets === "review" && (policy.reason === "incomplete" || policy.reason === "length")) return policy.reason;
  return warning ? "instructions" as const : null;
}

function jobReader() {
  const analyse = advertBatch();
  return (r: JobRow) => jobWithPolicy(r, { ...readJobAdvert(r, analyse).policy });
}

function toJob(r: JobRow): Job {
  return jobWithPolicy(r, documentPolicyFor(r));
}

function jobWithPolicy(r: JobRow, documentPolicy: AdvertDocuments): Job {
  return {
    ...jobDetails(r),
    documentPolicy,
    documentWarning: applicationWarning(documentPolicy, r.apply_url || r.url),
    coverLetterRequested: documentPolicy.requested || (r.cover_letter_requested === null ? null : false),
  };
}

function jobDetails(r: JobRow) {
  return {
    id: r.id,
    source: r.source,
    externalId: r.external_id,
    url: r.url,
    applyUrl: r.apply_url,
    title: r.title,
    company: r.company,
    location: r.location,
    foundNear: r.found_near ?? null,
    remote: r.remote,
    remoteRegions: regionsOf(r),
    salaryMin: r.salary_min,
    salaryMax: r.salary_max,
    salaryCurrency: r.salary_currency,
    salaryPeriod: r.salary_period,
    salaryText: r.salary_text,
    contractType: r.contract_type,
    description: r.description,
    descriptionTruncated: !!r.description_truncated || r.description.length >= DESCRIPTION_LIMIT,
    postedAt: r.posted_at,
    closingDate: r.closing_date,
    triage: r.triage,
    locationOk: !!r.location_ok,
    filterReason: r.filter_reason,
    prescore: r.prescore,
    matchScore: r.match_score,
    matchVerdict: r.match_verdict,
    matchBasis: r.match_basis,
    matchModel: r.match_model,
    matchedAt: r.matched_at,
    matchError: r.match_error,
    screenScore: r.screen_score ?? null,
    screenBlocker: r.screen_blocker ?? null,
    screenModel: r.screen_model ?? null,
    screenedAt: r.screened_at ?? null,
    screenError: r.screen_error ?? null,
    screenReviewOnly: !!r.screen_review_only,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    applicationStatus: r.application_status ?? null,
    hasVacancy: !!r.has_vacancy,
  };
}

export function dedupeKeyOf(j: Pick<NormalisedJob, "source" | "externalId" | "url" | "title" | "company">): string {
  // JobApplyNI sometimes advertises the same Civil Service competition under
  // "NICS" instead of the department name. Only share an exact competition ID.
  if (j.source === "jobapplyni" && j.externalId && /^IRC\d+$/.test(j.externalId)) return `nics:${j.externalId}`;
  if (j.externalId) return `${j.source}:${j.externalId}`;
  if (j.url) return urlDedupeKey(j.url);
  return `manual:${newId()}`;
}

/** Stored for each link, so that a lookup compares indexed values. */
const identityOf = (url: string | null) => url ? linkKey(url) : null;

/**
 * The stored job for an advert URL, if any. This includes jobs fetched from a source (keyed by their
 * source ID), other links to the same advert, and listings on another site that apply through it.
 */
export function findByUrl(url: string): Job | null {
  const best = "ORDER BY (a.id IS NOT NULL) DESC, j.created_at DESC LIMIT 1";
  const row = get<JobRow>(`${SELECT} WHERE j.id IN (SELECT id FROM jobs WHERE dedupe_key = ? UNION SELECT id FROM jobs WHERE url_identity = ?) ${best}`,
    urlDedupeKey(url), linkKey(url))
    // Several vacancies can share an application page, unless it belongs to one advert on a known board.
    ?? (jobListing(url) ? get<JobRow>(`${SELECT} WHERE j.apply_identity = ? ${best}`, linkKey(url)) : undefined);
  return row ? toJob(row) : null;
}

/** A job in Applications for this NIJobs or NIJobFinder advert, including one from another source that
 * links here only to apply. Covers older partner links without changing them or their assessments. */
export function findTrackedListing(listing: string): Job | null {
  const identity = listing.includes(":") ? listing : "nijobs:" + listing;
  const row = get<JobRow>(`${SELECT} WHERE a.id IS NOT NULL
    AND j.id IN (SELECT id FROM jobs WHERE url_identity = ? UNION SELECT id FROM jobs WHERE apply_identity = ?)
    ORDER BY j.created_at DESC LIMIT 1`, identity, identity);
  return row ? toJob(row) : null;
}

/**
 * The stored job an application-form page belongs to: the advert itself (many ATS forms sit on the
 * advert's page), the advert URL without a trailing /apply, or a job whose apply link is this page.
 */
export function findForApplicationPage(url: string): Job | null {
  const direct = findByUrl(url);
  if (direct) return direct;
  const canonical = canonicalJobUrl(url);
  const advert = canonical.replace(/\/(apply|application|applications\/new)\/?(?=$|\?)/i, "");
  if (advert !== canonical) {
    const job = findByUrl(advert);
    if (job) return job;
  }
  const row = get<JobRow>(`${SELECT} WHERE j.apply_identity = ? LIMIT 1`, linkKey(url));
  return row ? toJob(row) : null;
}

/** Saved jobs (including ones you're applying for), most recently touched first. */
export function recentSavedJobs(limit = 25): Job[] {
  return all<JobRow>(`${SELECT} WHERE j.triage = 'saved' ORDER BY j.updated_at DESC LIMIT ?`, limit).map(jobReader());
}

// A recruiter introduction participates in vacancy matching once an advert is attached.
export const HAS_VACANCY = "(j.source != 'recruiter' OR COALESCE(j.url, '') != '' OR trim(j.description) != '')";

/** False for a recruiter call with no advert attached, and for a deleted job. */
export function hasVacancy(id: string): boolean {
  return !!get(`SELECT 1 FROM jobs j WHERE j.id = ? AND ${HAS_VACANCY}`, id);
}

/** Stored jobs that may be the same vacancy as this advert: its own links first, then tracked and newer jobs. */
export function matchingJobs(target: Listing, id = ""): { id: string; match: Exclude<Match, "distinct"> }[] {
  const adverts = advertKeys(target);
  const own = JSON.stringify([identityOf(target.url), ...adverts].filter(key => key !== null));
  // fingerprintOf starts with the employer, so this range is one employer's jobs.
  const employer = fingerprintOf({ company: target.company, title: "" });
  const rows = all<Omit<Listing, "description"> & { id: string }>(
    `SELECT j.id, j.source, j.external_id AS externalId, j.url, j.apply_url AS applyUrl, j.title, j.company, j.location,
       j.contract_type AS contractType, j.description_truncated AS descriptionTruncated, j.created_at AS createdAt
     FROM (
       SELECT id, 1 AS linked FROM jobs WHERE url_identity IN (SELECT value FROM json_each(?))
       UNION ALL SELECT id, 1 FROM jobs WHERE apply_identity IN (SELECT value FROM json_each(?))
       UNION ALL SELECT id, 0 FROM jobs WHERE fingerprint >= ? AND fingerprint < ?
     ) found CROSS JOIN jobs j ON j.id = found.id LEFT JOIN applications a ON a.job_id = j.id
     WHERE j.id != ? AND ${HAS_VACANCY}
     GROUP BY j.id ORDER BY MAX(found.linked) DESC, (a.id IS NOT NULL) DESC, j.created_at DESC, j.id`,
    own, JSON.stringify(adverts), employer, employer.replace("|", "}"), id,
  );
  return rows.flatMap(row => {
    if (!worthComparing(target, row)) return [];
    const { description } = get<{ description: string }>("SELECT description FROM jobs WHERE id = ?", row.id)!;
    const match = compareListings(target, { ...row, description });
    return match === "distinct" ? [] : [{ id: row.id, match }];
  });
}

/** Returns the existing job id if this listing, or the same vacancy from another source, is already stored. */
export function findDuplicate(j: NormalisedJob): string | null {
  const byKey = get<{ id: string }>("SELECT id FROM jobs WHERE dedupe_key = ?", dedupeKeyOf(j));
  if (byKey) return byKey.id;
  return matchingJobs({ ...j, createdAt: now() }).find(m => m.match === "duplicate")?.id ?? null;
}

export function insertJob(
  j: NormalisedJob,
  meta: { triage?: Triage; locationOk: boolean; filterReason: string | null; prescore: number | null; coverLetterRequested: boolean | null },
): string {
  const id = newId();
  const ts = now();
  run(
    `INSERT INTO jobs (id, source, external_id, url, apply_url, title, company, location, remote, salary_min, salary_max,
      salary_currency, salary_period, salary_text, contract_type, description, description_truncated, posted_at, closing_date,
      dedupe_key, fingerprint, url_identity, apply_identity, triage, location_ok, filter_reason, prescore, cover_letter_requested,
      found_near, remote_regions, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    j.source,
    j.externalId,
    j.url,
    j.applyUrl ?? j.url,
    j.title.slice(0, 300),
    j.company?.slice(0, 200) ?? null,
    j.location?.slice(0, 300) ?? null,
    j.remote,
    j.salaryMin ?? null,
    j.salaryMax ?? null,
    j.salaryCurrency ?? null,
    j.salaryPeriod ?? null,
    j.salaryText ?? null,
    j.contractType ?? null,
    j.description.slice(0, DESCRIPTION_LIMIT),
    j.description.length >= DESCRIPTION_LIMIT ? 1 : j.descriptionUnverified ? UNCHECKED : Number(!!j.descriptionTruncated),
    j.postedAt ?? null,
    j.closingDate ?? null,
    dedupeKeyOf(j),
    fingerprintOf(j),
    identityOf(j.url),
    identityOf(j.applyUrl ?? j.url),
    meta.triage ?? "new",
    meta.locationOk ? 1 : 0,
    meta.filterReason,
    meta.prescore,
    meta.coverLetterRequested === null ? null : meta.coverLetterRequested ? 1 : 0,
    j.foundNear ?? null,
    regionsJson(j.remoteRegions),
    ts,
    ts,
  );
  return id;
}

export function updateJobDetails(id: string, j: Partial<NormalisedJob>, expectedRevision?: string) {
  const map: Record<string, unknown> = {
    title: j.title,
    company: j.company,
    location: j.location,
    remote: j.remote,
    url: j.url,
    apply_url: j.applyUrl,
    salary_text: j.salaryText,
    salary_min: j.salaryMin,
    salary_max: j.salaryMax,
    contract_type: j.contractType,
    description: j.description?.slice(0, DESCRIPTION_LIMIT),
    closing_date: j.closingDate,
  };
  return tx(() => {
    const current = get<EditRow>(`SELECT ${editFields.join(", ")} FROM jobs WHERE id = ?`, id);
    if (!current) throw new Error("Job not found.");
    if (expectedRevision !== undefined) {
      if (expectedRevision !== editRevision(current)) return "stale";
      if (current.description_truncated === UNCHECKED && current.description.length < DESCRIPTION_LIMIT &&
          j.descriptionTruncated === false && j.description?.trim() && j.description.length < DESCRIPTION_LIMIT) {
        map.description_truncated = 0;
        map.cover_letter_requested = map.match_basis = null;
      }
    }
    // The form sends LF even for legacy CRLF adverts. Keep the exact text
    // used in the assessment hash when the words and line breaks match.
    if (j.description !== undefined && normaliseLineEndings(j.description) === normaliseLineEndings(current.description)) {
      delete map.description;
    } else if (j.description !== undefined) {
      // Even undoing the edit cannot restore the score without its letter hint.
      map.cover_letter_requested = map.match_basis = null;
      // Form submission trims trailing spaces, including those on legacy
      // rows saved at the limit. Keep their incomplete status across edits.
      if (j.descriptionTruncated === false && j.description.length < DESCRIPTION_LIMIT && advertWords(j.description) !== advertWords(current.description)) {
        map.description_truncated = 0;
      } else if (current.description.length >= DESCRIPTION_LIMIT || j.description.length >= DESCRIPTION_LIMIT) {
        map.description_truncated = 1;
      }
    }
    if (j.title !== undefined || j.company !== undefined) {
      map.fingerprint = fingerprintOf({
        title: j.title ?? current.title,
        company: j.company === undefined ? current.company : j.company,
      });
    }
    // Where a board search found the advert, and the places its source listed, say nothing about a corrected location.
    if (j.location !== undefined && j.location !== current.location) map.found_near = map.remote_regions = null;
    if (j.url !== undefined && j.url !== current.url) {
      // Keep a distinct application link supplied by the source. Only the advert link was edited.
      if (j.applyUrl === undefined && (!current.apply_url || current.apply_url === current.url)) map.apply_url = j.url;
      if (!current.external_id) map.dedupe_key = j.url ? urlDedupeKey(j.url) : `manual:${newId()}`;
    }
    if (map.url !== undefined) map.url_identity = identityOf(map.url as string | null);
    if (map.apply_url !== undefined) map.apply_identity = identityOf(map.apply_url as string | null);
    const entries = Object.entries(map).filter(([, v]) => v !== undefined);
    if (!entries.length) return editRevision(current);
    // A draft can advance only to its own write, even if another tab
    // updates the row before the page is revalidated.
    const saved = get<EditRow>(
      `UPDATE jobs SET ${entries.map(([k]) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?
       RETURNING ${editFields.join(", ")}`,
      ...(entries.map(([, v]) => v) as (string | number | null)[]),
      now(),
      id,
    );
    return editRevision(saved!);
  });
}

const tables = "FROM jobs j LEFT JOIN applications a ON a.job_id = j.id";
const columns = `j.*, a.status AS application_status, ${HAS_VACANCY} AS has_vacancy`;
const SELECT = `SELECT ${columns} ${tables}`;

export function getJob(id: string): (EditableJob & { match: MatchResult | null; screen: ScreenResult | null; documentPassages: Reading["passages"] }) | null {
  const row = get<JobRow>(`${SELECT} WHERE j.id = ?`, id);
  if (!row) return null;
  // Only details need the source ranges. Hand out copies of both so a
  // caller cannot alter the interpretation used by the next check.
  const { policy, passages } = readJobAdvert(row);
  return {
    ...jobWithPolicy(row, { ...policy }),
    documentPassages: passages.map(p => ({ ...p })),
    advertRevision: editRevision(row),
    descriptionUnverified: row.description_truncated === UNCHECKED && row.description.length < DESCRIPTION_LIMIT,
    match: openJSON<MatchResult>(row.match_json, `job.match:${id}`),
    screen: openJSON<ScreenResult>(row.screen_json ?? null, `job.screen:${id}`),
  };
}

/** Jobs in the order of the given IDs. */
export function jobsById(ids: string[]): Job[] {
  return all<JobRow>(`${SELECT} JOIN json_each(?) picked ON j.id = picked.value ORDER BY picked.key`, JSON.stringify(ids)).map(jobReader());
}

export const LOCATION_FILTERS = { local: "Local & remote", relocation: "Relocation", remote: "Remote only" } as const;
export type LocationFilter = keyof typeof LOCATION_FILTERS;

/** Places jobs against the preferences as they are now, so changing them re-sorts jobs already stored. */
export function jobPlacer() {
  const profile = getProfile();
  const { includeROI } = getConfig().search;
  return (job: Pick<Job, "location" | "foundNear" | "remote" | "remoteRegions">) => classifyJobLocation(job, profile, { includeROI });
}

function idsByLocation(filter: LocationFilter): string[] {
  const place = jobPlacer();
  const rows = all<{ ids: string } & Pick<JobRow, "location" | "remote" | "found_near" | "remote_regions">>(
    `SELECT json_group_array(id) AS ids, location, remote, found_near, remote_regions FROM jobs WHERE location_ok = 1
     GROUP BY location, remote, found_near, remote_regions`,
  );
  return rows.filter((row) => {
    const p = place({ location: row.location, remote: row.remote, foundNear: row.found_near, remoteRegions: regionsOf(row) });
    return filter === "remote" ? p.kind === "remote" : needsMove(p) === (filter === "relocation");
  }).flatMap((row) => JSON.parse(row.ids) as string[]);
}

export interface JobFilter extends Partial<Omit<JobSearch, "sort" | "page" | "cvDefault">> {
  sort?: Exclude<JobSearch["sort"], "adaptive">;
  limit?: number;
  offset?: number;
  asOf?: Date;
}

/** A missing deadline is not evidence that a vacancy has closed. Bind the start of the UK day. */
export const NO_PAST_DEADLINE = "(julianday(j.closing_date) IS NULL OR julianday(j.closing_date) >= julianday(?))";

/** Bind hiddenByTitle(). */
export const NOT_HIDDEN = "j.id NOT IN (SELECT value FROM json_each(?))";

/** Fetched jobs awaiting review whose titles are excluded now, as a JSON array of IDs. Changing the
 * list applies to stored jobs too. Jobs you added, saved, dismissed or tracked are never hidden. */
export function hiddenByTitle() {
  const profile = getProfile();
  if (!profile.excludeTitles.length) return "[]";
  const rows = all<{ id: string; title: string }>(
    `SELECT id, title FROM jobs WHERE triage = 'new' AND source != 'manual' AND location_ok = 1
     AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = jobs.id)`,
  );
  return JSON.stringify(rows.filter((row) => titleExcluded(row.title, profile)).map((row) => row.id));
}

/** Bind pendingParams(). */
const PENDING_VACANCY = `${HAS_VACANCY} AND j.location_ok = 1 AND j.triage != 'dismissed'
  AND j.match_score IS NULL AND ${NO_PAST_DEADLINE} AND ${NOT_HIDDEN}`;
const PENDING_ASSESSMENT = `${PENDING_VACANCY} AND j.match_error IS NULL`;
const PENDING_SCREEN = `${PENDING_VACANCY} AND j.screened_at IS NULL AND j.screen_error IS NULL AND j.screen_review_only = 0`;

const pendingParams = () => [ukDayStart(), hiddenByTitle()];

/** Recheck on dispatch, including when a batch crosses midnight or another tab edits a vacancy. */
export function stillPending(id: string, stage: "screen" | "assess", automatic = false) {
  const condition = stage === "screen" ? PENDING_SCREEN : PENDING_ASSESSMENT;
  return !!get(`SELECT 1 FROM jobs j WHERE j.id = ? AND ${condition}${automatic ? " AND j.screen_review_only = 0" : ""}`, id, ...pendingParams());
}

function filteredJobs(f: JobFilter, locationIds = idsByLocation) {
  const where: string[] = ["j.location_ok = 1"];
  const params: (string | number)[] = [];
  if (f.view && f.view !== "all") {
    where.push("j.triage = ?");
    params.push(f.view);
  }
  if (f.view === "new") {
    where.push("a.id IS NULL", NOT_HIDDEN);
    params.push(hiddenByTitle());
  }
  if (f.closing === "unknown") {
    where.push("julianday(j.closing_date) IS NULL");
  } else if (f.closing) {
    const date = f.asOf ?? new Date();
    where.push(f.closing === "current" ? NO_PAST_DEADLINE :
      f.closing === "past" ? "julianday(j.closing_date) < julianday(?)" :
      "julianday(j.closing_date) >= julianday(?) AND julianday(j.closing_date) < julianday(?)");
    params.push(ukDayStart(date));
    if (f.closing === "today" || f.closing === "week") params.push(ukDayStart(date, f.closing === "today" ? 1 : 7));
  }
  if (f.added) {
    where.push("j.created_at >= ?");
    params.push(ukDayStart(f.asOf, { today: 0, week: -6, month: -29 }[f.added]));
  }
  if (f.tracking === "untracked") where.push("a.id IS NULL");
  if (f.tracking === "tracked") where.push("a.id IS NOT NULL");
  if (f.tracking === "shortlist") {
    where.push(`${HAS_VACANCY} AND (a.id IS NULL OR (a.status = 'preparing' AND a.applied_at IS NULL))`);
  }
  if (f.assessment === "assessed") where.push("j.match_score IS NOT NULL");
  if (f.assessment === "unassessed") where.push(`${HAS_VACANCY} AND j.match_score IS NULL`);
  if (f.assessment === "failed") where.push("j.match_error IS NOT NULL");
  if (f.q) {
    const fields = ["j.title", "j.company", "j.location"];
    if (f.inAdvert) fields.push("j.description");
    where.push(`(${fields.map(field => `${field} LIKE ? ESCAPE '!'`).join(" OR ")})`);
    const like = `%${f.q.replace(/[!%_]/g, "!$&")}%`;
    params.push(...fields.map(() => like));
  }
  if (f.location) {
    where.push("j.id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(locationIds(f.location)));
  }
  if (f.source) {
    where.push("j.source = ?");
    params.push(f.source);
  }
  if (f.minScore) {
    where.push("COALESCE(j.match_score, j.screen_score, j.prescore, 0) >= ?");
    params.push(f.minScore);
  }
  return { from: `${tables} WHERE ${where.join(" AND ")}`, params };
}

export function countJobs(f: JobFilter): number {
  const { from, params } = filteredJobs(f);
  return get<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...params)!.n;
}

/** Checking saved searches is explicit. Reuse expensive location classifications across the list. */
export function searchTotals(filters: JobFilter[], asOf = new Date()) {
  const places = new Map<LocationFilter, string[]>();
  function locationIds(location: LocationFilter) {
    if (!places.has(location)) places.set(location, idsByLocation(location));
    return places.get(location)!;
  }
  const start = ukDayStart(asOf);
  return filters.map(filter => {
    const { from, params } = filteredJobs({ ...filter, asOf }, locationIds);
    return get<{ total: number; today: number }>(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE j.created_at >= ?) AS today ${from}`, start, ...params,
    )!;
  });
}

export const CLOSING_SOON = { view: "saved", tracking: "shortlist", closing: "week", sort: "closing" } as const;

/** Use the same filters as the Overview link without loading advert text or scores for the calendar. */
export function savedDeadlines(asOf = new Date()) {
  const { from, params } = filteredJobs({ ...CLOSING_SOON, asOf });
  return all<{ id: string; title: string; company: string | null; closingDate: string; preparing: number }>(
    `SELECT j.id, j.title, j.company, j.closing_date AS closingDate, (a.id IS NOT NULL) AS preparing
     ${from} ORDER BY julianday(j.closing_date), COALESCE(j.posted_at, j.created_at) DESC, j.id`, ...params,
  );
}

export type RankedJob = Job & { rankShift?: number; cvMatch?: CvMatch; deprioritised?: string | null };

/** Score the full filtered set against today's CV. Stream the descriptions
 * so memory scales with IDs and scores, not the size of the advert archive. */
function listByCv(from: string, params: (string | number)[], limit: number, offset: number, evidence?: AdaptiveEvidence): RankedJob[] {
  const matcher = discoveryMatcher(getCv().cv);
  const profile = getProfile();
  const { includeROI, includeRemote, broadDiscovery, cvDiscovery } = getConfig().search;
  const today = ukDate();
  if (!matcher.ready) {
    return all<JobRow>(`SELECT ${columns} ${from} ORDER BY COALESCE(j.posted_at, j.created_at) DESC, j.id LIMIT ? OFFSET ?`,
      ...params, limit, offset).map(jobReader());
  }
  const rows = db().prepare(`SELECT j.id, ${adaptiveColumns}, j.description, j.closing_date, j.remote, j.remote_regions,
    j.found_near, j.salary_min, j.salary_max, j.salary_period, j.salary_currency, j.salary_text, a.id AS tracked, COALESCE(j.posted_at, j.created_at) AS recent ${from}`).iterate(...params);
  type Candidate = Pick<JobRow, "salary_min" | "salary_max" | "salary_period" | "salary_currency" | "salary_text" | "id" | "title" | "description" | "closing_date" | "remote" | "remote_regions" | "found_near" | "location">
    & AdaptiveAttributes & { tracked: string | null; recent: string };
  const ranked = [];
  for (const row of rows) {
    const job = row as Candidate;
    const place = assessLocation({ ...job, foundNear: job.found_near, remoteRegions: regionsOf(job) }, profile, { includeROI });
    const reason = deadlinePassed(job.closing_date, today) ? "Closing date passed" : !place.ok ? "Outside your current locations or work modes"
      : broadDiscovery && cvDiscovery && job.remote === "remote" && !includeRemote ? "Remote jobs excluded"
      : belowSalary({ salaryMin: job.salary_min, salaryMax: job.salary_max, salaryPeriod: job.salary_period,
          salaryCurrency: job.salary_currency, salaryText: job.salary_text }, profile.salaryMin) ? "Below your minimum salary"
      : keywordExclusion(job, profile);
    const base = matcher.score(job.description);
    const shift = !reason && base && !job.tracked && evidence ? adaptiveShift(job, evidence) : 0;
    ranked.push({ id: job.id, recent: job.recent, score: base + shift, shift, reason });
  }
  ranked.sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || b.score - a.score ||
    b.recent.localeCompare(a.recent) || a.id.localeCompare(b.id));
  const page = new Map(ranked.slice(offset, limit < 0 ? undefined : offset + limit).map(j => [j.id, j]));
  return jobsById([...page.keys()]).map(job => ({
    ...job, rankShift: page.get(job.id)?.shift, deprioritised: page.get(job.id)?.reason, cvMatch: matcher.match(job.description),
  }));
}

export function listJobs(f: JobFilter = {}, evidence?: AdaptiveEvidence): RankedJob[] {
  const { from, params } = filteredJobs(f);
  const baseScore = "COALESCE(j.match_score, j.screen_score, j.prescore * 0.8, 0)";
  const recent = "COALESCE(j.posted_at, j.created_at) DESC, j.id";
  let order = f.sort === "recent" ? recent : `${baseScore} DESC, ${recent}`;
  if (f.sort === "closing") {
    // Upcoming dates first, then undated adverts, with past dates at the end.
    order = `CASE WHEN julianday(j.closing_date) >= julianday(?) THEN 0
      WHEN julianday(j.closing_date) IS NULL THEN 1 ELSE 2 END, julianday(j.closing_date), ${recent}`;
    params.push(ukDayStart(f.asOf));
  }
  const limit = f.limit ?? 200;
  const offset = Math.max(0, f.offset ?? 0);
  if (f.sort === "cv") return listByCv(from, params, limit, offset, evidence);
  if (!evidence || f.sort === "recent" || f.sort === "closing" || !Array.from(evidence.groups.values()).some((g) => g.shift)) {
    return all<JobRow>(`SELECT ${columns} ${from} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset).map(jobReader());
  }

  // Rank the complete filtered pool before limiting. Read the large advert and
  // assessment fields only for the rows that will actually be displayed.
  const candidates = all<AdaptiveAttributes & { id: string; base: number; prospective: number }>(
    `SELECT j.id, ${adaptiveColumns}, ${baseScore} AS base,
       (a.id IS NULL AND COALESCE(j.match_score, j.screen_score, j.prescore) IS NOT NULL) AS prospective
     ${from} ORDER BY ${order}`, ...params,
  );
  const ranked = candidates.map((job) => {
    const shift = job.prospective ? adaptiveShift(job, evidence) : 0;
    return { id: job.id, score: job.base + shift, shift };
  }).sort((a, b) => b.score - a.score).slice(offset, limit < 0 ? undefined : offset + limit);
  const shifts = new Map(ranked.map((j) => [j.id, j.shift]));
  return jobsById(ranked.map((job) => job.id)).map((job) => ({ ...job, rankShift: shifts.get(job.id) }));
}

export function jobCounts(): Record<"new" | "saved" | "dismissed" | "all" | "unscored" | "hidden", number> {
  const hidden = hiddenByTitle();
  const r = get<Record<string, number>>(
    `SELECT
      SUM(CASE WHEN j.triage = 'new' AND a.id IS NULL AND ${NOT_HIDDEN} THEN 1 ELSE 0 END) AS new,
      SUM(CASE WHEN j.triage = 'saved' THEN 1 ELSE 0 END) AS saved,
      SUM(CASE WHEN j.triage = 'dismissed' THEN 1 ELSE 0 END) AS dismissed,
      COUNT(*) AS "all",
      SUM(CASE WHEN ${PENDING_ASSESSMENT} THEN 1 ELSE 0 END) AS unscored
     FROM jobs j LEFT JOIN applications a ON a.job_id = j.id WHERE j.location_ok = 1`,
    hidden, ukDayStart(), hidden,
  );
  return { new: r?.new ?? 0, saved: r?.saved ?? 0, dismissed: r?.dismissed ?? 0, all: r?.all ?? 0, unscored: r?.unscored ?? 0,
    hidden: (JSON.parse(hidden) as string[]).length };
}

export function setTriage(id: string, triage: Triage) {
  run("UPDATE jobs SET triage = ?, updated_at = ? WHERE id = ?", triage, now(), id);
}

/** A stale list or Undo must not overwrite a subsequent change to this job. */
export interface TriageChange { id: string; from: Triage; to: Triage; updatedAt: string }

/** Reads "id|from|to|updatedAt" from a form. */
export function parseTriageChange(value: string): TriageChange | null {
  const [id, from, to, updatedAt, ...rest] = value.split("|");
  const valid = (s?: string): s is Triage => ["new", "saved", "dismissed"].includes(s ?? "");
  return id && updatedAt && !rest.length && valid(from) && valid(to) ? { id, from, to, updatedAt } : null;
}

export function changeTriage(id: string, from: Triage, to: Triage, updatedAt: string) {
  return get<{ title: string; updated_at: string }>(
    "UPDATE jobs SET triage = ?, updated_at = ? WHERE id = ? AND triage = ? AND updated_at = ? RETURNING title, updated_at",
    to, now(), id, from, updatedAt,
  );
}

export function deleteJob(id: string) {
  run("DELETE FROM jobs WHERE id = ?", id);
}

/** Cover the exact advert, including the tail beyond the prompt limit and both links. */
export function advertRevision(job: Job) {
  return sha256(JSON.stringify([jobBlock(job), job.description, job.url, job.applyUrl, job.closingDate]));
}

/** An edit in another tab must not attach a result or error to the wrong vacancy.
 * Triage alone is independent and shouldn't discard a paid result. */
function withSameAdvert(job: Job, save: () => void) {
  return tx(() => {
    const [current] = jobsById([job.id]);
    if (!current || advertRevision(current) !== advertRevision(job)) return false;
    save();
    return true;
  });
}

export function saveMatch(job: Job, match: MatchResult, model: string, basis: string | null = null) {
  return withSameAdvert(job, () => run(
    `UPDATE jobs SET match_score = ?, match_verdict = ?, match_json = ?, match_model = ?, matched_at = ?, match_error = NULL,
       cover_letter_requested = ?, match_basis = ?, updated_at = ? WHERE id = ?`,
    Math.max(0, Math.min(100, Math.round(match.score))),
    match.verdict,
    sealJSON(match, `job.match:${job.id}`),
    model,
    now(),
    match.coverLetterRequested ? 1 : 0,
    basis,
    now(),
    job.id,
  ));
}

export function saveMatchError(job: Job, error: string) {
  return withSameAdvert(job, () => run("UPDATE jobs SET match_error = ?, updated_at = ? WHERE id = ?", error.slice(0, 500), now(), job.id));
}

/** Above this probability of a hard blocker, a screened job isn't auto-assessed. */
export const SCREEN_BLOCKER_CUTOFF = 0.8;

/**
 * Jobs waiting for a full assessment, best first. With `minScreen`, a job that has been screened is
 * judged on its screen score (and hard-blocker probability) instead of the keyword prescore; jobs
 * whose screen failed or never ran still fall back to the prescore threshold.
 */
export function unscoredCandidates(minPrescore: number, limit: number, minScreen: number | null = null, automatic = false): Job[] {
  const base = `${SELECT} WHERE ${PENDING_ASSESSMENT}${automatic ? " AND j.screen_review_only = 0" : ""}`;
  if (minScreen === null) {
    return all<JobRow>(`${base} AND COALESCE(j.prescore, 0) >= ? ORDER BY j.prescore DESC, j.created_at DESC LIMIT ?`, ...pendingParams(), minPrescore, limit).map(jobReader());
  }
  return all<JobRow>(
    `${base} AND CASE WHEN j.screen_score IS NOT NULL
         THEN j.screen_score >= ? AND COALESCE(j.screen_blocker, 0) < ?
         ELSE COALESCE(j.prescore, 0) >= ? END
       ORDER BY (j.screen_score IS NULL), COALESCE(j.screen_score, j.prescore) DESC, j.created_at DESC LIMIT ?`,
    ...pendingParams(),
    minScreen,
    SCREEN_BLOCKER_CUTOFF,
    minPrescore,
    limit,
  ).map(jobReader());
}

/** Re-rank outstanding broad searches against today's CV and preferences.
 * Never spend the automatic allowance on expired, tracked or review-only jobs. */
export function broadCandidates(limit: number, stage: "screen" | "assess", screening: boolean, onlyId?: string) {
  const { search, ai } = getConfig();
  const profile = getProfile();
  const matcher = discoveryMatcher(getCv().cv);
  if (!matcher.ready) return [];
  const today = ukDate();
  const cutoff = Date.now() - search.maxAgeDays * 86400_000;
  const rows = db().prepare(`${SELECT} WHERE ${HAS_VACANCY} AND j.location_ok = 1 AND j.triage != 'dismissed'
    AND a.id IS NULL AND j.match_score IS NULL AND j.match_error IS NULL AND j.screen_review_only = 0
    ${stage === "screen" ? "AND j.screened_at IS NULL AND j.screen_error IS NULL" : ""}
    AND ${NOT_HIDDEN} ${onlyId ? "AND j.id = ?" : ""}`).iterate(hiddenByTitle(), ...(onlyId ? [onlyId] : []));
  const ranked = [];
  for (const row of rows) {
    // Only ids and scores leave this scan. Resolve document rules when
    // a job is read, without filling the policy cache with the backlog.
    const job = jobDetails(row as unknown as JobRow);
    if (deadlinePassed(job.closingDate, today) || Date.parse(job.postedAt ?? job.createdAt) < cutoff ||
        (!search.includeRemote && job.remote === "remote") || !assessLocation(job, profile, search).ok ||
        belowSalary(job, profile.salaryMin) || keywordExclusion(job, profile)) continue;
    const score = matcher.score(job.description);
    if (score < ai.minPrescoreForAI) continue;
    if (stage === "assess" && screening && job.screenScore !== null &&
        (job.screenScore < ai.screen.minScore || (job.screenBlocker ?? 0) >= SCREEN_BLOCKER_CUTOFF)) continue;
    ranked.push({ id: job.id, score, recent: job.createdAt });
  }
  return ranked.sort((a, b) => b.score - a.score || b.recent.localeCompare(a.recent)).slice(0, limit);
}

/** Jobs that haven't been screened or assessed yet, newest first. Failed screens aren't retried automatically. */
export function unscreenedCandidates(limit: number): Job[] {
  return all<JobRow>(
    `${SELECT} WHERE ${PENDING_SCREEN} ORDER BY j.created_at DESC LIMIT ?`, ...pendingParams(), limit,
  ).map(jobReader());
}

export function saveScreen(job: Job, screen: ScreenResult, model: string) {
  return withSameAdvert(job, () => run(
    `UPDATE jobs SET screen_score = ?, screen_blocker = ?, screen_json = ?, screen_model = ?, screened_at = ?, screen_error = NULL,
       updated_at = ? WHERE id = ?`,
    Math.max(0, Math.min(100, Math.round(screen.score))),
    screen.hardBlocker,
    sealJSON(screen, `job.screen:${job.id}`),
    model,
    now(),
    now(),
    job.id,
  ));
}

export function saveScreenError(job: Job, error: string) {
  return withSameAdvert(job, () => run("UPDATE jobs SET screen_error = ?, updated_at = ? WHERE id = ?", error.slice(0, 500), now(), job.id));
}
