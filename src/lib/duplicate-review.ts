import "server-only";
import { all, db, get, now, tx } from "./db";
import { byRole, compareListings, employerKey, worthComparing, type Listing } from "./dedupe";
import { changeTriage, HAS_VACANCY, jobsById, matchingJobs, parseTriageChange, type Job, type TriageChange } from "./jobs";

/** `held` copies have an application, or one that may have been sent. The review never dismisses them. */
export type Copy = Job & { held: boolean; documents: number };

export interface DuplicateGroup {
  keep: Copy;
  /** Why this copy is suggested, compared with the next best. */
  reason: string;
  extras: Copy[];
  /** Some copies differ in ways that need a person to check. */
  uncertain: boolean;
}

export const dismissible = (copies: Copy[]) => copies.filter(copy => !copy.held && copy.triage !== "dismissed");

function copiesOf(ids: string[]): Copy[] {
  const extra = new Map(all<{ id: string; sent: number; documents: number }>(
    `SELECT j.id, EXISTS (SELECT 1 FROM auto_apply_attempts t WHERE t.job_id = j.id AND t.state IN ('sending','unknown','sent')) AS sent,
      (SELECT COUNT(*) FROM documents d WHERE d.job_id = j.id) AS documents
     FROM jobs j WHERE j.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).map(row => [row.id, row]));
  return jobsById(ids).map(job => {
    const { sent, documents } = extra.get(job.id)!;
    return { ...job, held: !!sent || !!job.applicationStatus, documents };
  });
}

const score = (job: Job) => job.matchScore ?? job.screenScore ?? job.prescore ?? 0;
const details = (job: Job) => [job.location, job.salaryText ?? job.salaryMin, job.contractType, job.closingDate, job.postedAt].filter(v => v !== null).length;

// Most important first. Your own work comes before anything the listing offers.
const preferences: [(copy: Copy) => number, (copy: Copy) => string][] = [
  // A dismissed copy is only here because you're tracking it. It can't be the one left in your lists.
  [c => Number(c.triage !== "dismissed"), () => "You haven’t dismissed this one"],
  [c => Number(c.held), c => c.applicationStatus ? "You’re tracking this application" : "An application may have been sent"],
  [c => Number(c.documents > 0), () => "Has documents you’ve drafted"],
  [c => Number(!c.descriptionTruncated && c.description.length >= 200), () => "Has the full advert"],
  [c => Number(c.matchScore !== null), () => "Fit has been assessed"],
  [score, () => "Highest fit score"],
  [c => Number(c.triage === "saved"), () => "You saved this one"],
  [details, () => "Has the most details"],
  [c => -Date.parse(c.createdAt), () => "Added first"],
];

function better(a: Copy, b: Copy) {
  for (const [value] of preferences) if (value(a) !== value(b)) return value(b) - value(a);
  return a.id < b.id ? -1 : 1;
}

function group(copies: Copy[], uncertain: boolean): DuplicateGroup {
  const [keep, ...extras] = copies.sort(better) as [Copy, ...Copy[]];
  const decisive = preferences.find(([value]) => value(keep) !== value(extras[0]!)) ?? preferences.at(-1)!;
  return { keep, extras, uncertain, reason: decisive[1](keep) };
}

type Row = Omit<Listing, "description"> & { id: string; urlIdentity: string | null; applyIdentity: string | null; updatedAt: string };
type Pair = [string, string, "duplicate" | "possible"];

const cache = new WeakMap<object, { stamp: string; groups: DuplicateGroup[] }>();
/** Matching pairs in each set of listings, from the last run. Every edit to a compared field changes updated_at. */
const compared = new WeakMap<object, Map<string, Pair[]>>();

/** Kept until something is written to the database, by this process or another. The Jobs page shows the count. */
export function duplicateGroups(): DuplicateGroup[] {
  const { changes } = get<{ changes: number }>("SELECT total_changes() AS changes")!;
  const stamp = changes + ":" + get<{ data_version: number }>("PRAGMA data_version")!.data_version;
  let result = cache.get(db());
  if (result?.stamp !== stamp) cache.set(db(), result = { stamp, groups: findGroups() });
  return result.groups;
}

/**
 * Listings in the job lists that look like one vacancy. Every copy in a group matches every other, so
 * a vague listing can't join two vacancies that are known to be different.
 */
function findGroups(): DuplicateGroup[] {
  const started = now();
  const rows = all<Row>(`SELECT j.id, j.source, j.external_id AS externalId, j.url, j.apply_url AS applyUrl, j.title, j.company, j.location,
      j.contract_type AS contractType, j.description_truncated AS descriptionTruncated, j.created_at AS createdAt, j.updated_at AS updatedAt,
      j.url_identity AS urlIdentity, j.apply_identity AS applyIdentity
    FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
    WHERE j.location_ok = 1 AND (j.triage != 'dismissed' OR a.id IS NOT NULL) AND ${HAS_VACANCY}`);
  const byLink = new Map<string, Row[]>();
  for (const row of rows) {
    for (const key of new Set([row.urlIdentity, row.applyIdentity])) {
      // Only adverts on known boards. Several vacancies can share any other page.
      if (!key || key.startsWith("url:")) continue;
      const linked = byLink.get(key);
      if (linked) linked.push(row);
      else byLink.set(key, [row]);
    }
  }
  const employers = Map.groupBy(rows, row => employerKey(row.company)).values();

  const matches = new Map<string, Map<string, "duplicate" | "possible">>();
  const full = new Map<string, Listing>();
  const listing = (row: Row) => {
    let job = full.get(row.id);
    if (!job) full.set(row.id, job = { ...row, ...get<{ description: string }>("SELECT description FROM jobs WHERE id = ?", row.id)! });
    return job;
  };
  const record = (a: string, b: string, match: "duplicate" | "possible") => matches.set(a, (matches.get(a) ?? new Map()).set(b, match));
  const previous = compared.get(db());
  const next = new Map<string, Pair[]>();
  const compare = (shared: "link" | "employer", rows: Row[], split: (rows: Row[]) => Row[][]) => {
    if (rows.length < 2) return;
    // The same listings can share both, and are split differently for each.
    const key = shared + JSON.stringify(rows.map(row => [row.id, row.updatedAt]));
    let pairs = previous?.get(key);
    if (!pairs) {
      pairs = [];
      for (const bucket of split(rows)) for (const [i, a] of bucket.entries()) for (const b of bucket.slice(i + 1)) {
        if (!worthComparing(a, b)) continue;
        const match = compareListings(listing(a), listing(b));
        if (match !== "distinct") pairs.push([a.id, b.id, match]);
      }
    }
    // A later edit in the same millisecond would leave updated_at unchanged, so compare very recent edits again.
    if (rows.every(row => row.updatedAt < started)) next.set(key, pairs);
    for (const [a, b, match] of pairs) {
      record(a, b, match);
      record(b, a, match);
    }
  };
  for (const linked of byLink.values()) compare("link", linked, rows => [rows]);
  for (const jobs of employers) compare("employer", jobs, byRole);
  // Replaced each time, so sets that no longer exist are dropped.
  compared.set(db(), next);

  const pending = new Set(copiesOf([...matches.keys()]).sort(better));
  const groups: DuplicateGroup[] = [];
  for (const best of pending) {
    pending.delete(best);
    const members = [best];
    for (const copy of pending) if (members.every(m => matches.get(m.id)!.has(copy.id))) members.push(copy);
    if (members.length < 2) continue;
    for (const copy of members) pending.delete(copy);
    // Nothing to tidy up when you're tracking every copy, or only one is left in your lists.
    if (!dismissible(members).length || members.filter(c => c.triage !== "dismissed").length < 2) continue;
    groups.push(group(members, members.some(a => members.some(b => matches.get(a.id)!.get(b.id) === "possible"))));
  }
  const newest = (g: DuplicateGroup) => [g.keep, ...g.extras].map(c => c.createdAt).sort().at(-1)!;
  return groups.sort((a, b) => newest(b).localeCompare(newest(a)));
}

/** This job and its likely copies, or null if there are none in your lists or Applications. */
export function duplicatesOf(job: Job): DuplicateGroup | null {
  if (job.triage === "dismissed") return null;
  const matches = new Map(matchingJobs(job, job.id).map(m => [m.id, m.match]));
  const others = copiesOf([...matches.keys()]).filter(c => c.locationOk && (c.triage !== "dismissed" || c.applicationStatus));
  if (!others.length) return null;
  return group([...copiesOf([job.id]), ...others], others.some(c => matches.get(c.id) === "possible"));
}

/** What the review's form asks for: one copy, every extra copy of the job named first, or an undo.
 * Null unless every part is valid, so a damaged request changes nothing. */
export function copyRequest(fd: FormData): { changes: TriageChange[]; keep?: string; undoing: boolean } | null {
  const sent = (["change", "extras", "undo"] as const).flatMap(name => fd.getAll(name).map(value => ({ name, value: String(value) })));
  if (sent.length !== 1) return null;
  const { name, value } = sent[0]!;
  const parts = value.split(">");
  if (parts.length !== (name === "extras" ? 2 : 1) || !parts[0]) return null;
  const parsed = parts.at(-1)!.split(",").map(parseTriageChange);
  const changes = parsed.filter(change => change !== null);
  const undoing = name === "undo";
  if (changes.length !== parsed.length || (name === "change" && changes.length !== 1) || new Set(changes.map(c => c.id)).size !== changes.length) return null;
  if (changes.some(({ from, to }) => from === to || (undoing ? from : to) !== "dismissed")) return null;
  return { changes, undoing, ...(name === "extras" && { keep: parts[0] }) };
}

class Stale extends Error {}

/**
 * Applies every change or none. Copies with an application, or that were edited or dismissed in another
 * tab, are left alone. Each dismissed job must leave a matching copy that you haven't dismissed: the one
 * named by `keep`, or any other. Otherwise two tabs could each dismiss the copy the other one kept.
 */
export function changeCopies(changes: TriageChange[], keep?: string): { title: string; undo: TriageChange[] } | null {
  try {
    return tx(() => {
      const changing = new Set(changes.map(c => c.id));
      if (!changes.length || changing.size !== changes.length) throw new Stale();
      for (const { id, to } of changes) {
        const [copy] = copiesOf([id]);
        // Tracking a saved or dismissed job doesn't change its updated_at.
        if (!copy || copy.held) throw new Stale();
        if (to !== "dismissed") continue;
        const group = duplicatesOf(copy);
        const staying = group ? [group.keep, ...group.extras].filter(c => !changing.has(c.id) && c.triage !== "dismissed") : [];
        if (!staying.some(c => keep === undefined || c.id === keep)) throw new Stale();
      }
      let title = "";
      const undo = changes.map(({ id, from, to, updatedAt }) => {
        const changed = changeTriage(id, from, to, updatedAt);
        if (!changed) throw new Stale();
        title = changed.title;
        return { id, from: to, to: from, updatedAt: changed.updated_at };
      });
      return { title, undo };
    });
  } catch (err) {
    if (err instanceof Stale) return null;
    throw err;
  }
}
