import "server-only";
import { all, get } from "../db";
import type { Job } from "../jobs";
import { decodeEntities } from "../text";

type Vacancy = Pick<Job, "id" | "company" | "title" | "location" | "contractType">;

function words(text: string | null) {
  return decodeEntities(text ?? "").normalize("NFKC").toLowerCase()
    .replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function employer(company: string | null) {
  return words(company).replace(/^the /, "").replace(/\b(?:ltd|limited|plc|llp|llc|inc|group|northern ireland|uk|ni)\b/g, "").replaceAll(" ", "");
}

function place(location: string | null) {
  return words(location).replace(/\b(?:northern ireland|united kingdom|uk|ni|hybrid|remote|on site|onsite)\b/g, "")
    .replace(/\s+/g, " ").trim();
}

// Only use labelled references, never a bare listing number or source ID.
const reference = /\b(?:(?:job|vacancy)\s+)?(?:ref(?:erence)?|requisition)\b\.?(?:\s*(?:no\b\.?|number\b|id\b))?\s*(?:[:#-]\s*)?((?=[a-z0-9_./-]*\d)[a-z0-9_/-]+(?:\.[a-z0-9_/-]+)*)\b/i;

const contractTypes = /\b(?:permanent|temporary|fixed term)\b/g;
const workingHours = /\b(?:full time|part time)\b/g;

function role(job: Vacancy, locality: string) {
  // "Contractor" can itself be the role, as well as an employment annotation.
  const raw = job.title.replace(reference, "");
  const annotation = /\(\s*contractor\s*\)|\[\s*contractor\s*\]|\s[-–—|]\s*contractor(?=\s+-|-\s|\s*(?:[–—|]|$))/i;
  const title = words(raw);
  const employment = words(job.contractType);
  const terms = employment + " " + title;
  const contracts = new Set(terms.match(contractTypes));
  if (/\bcontractor\b/.test(employment)) contracts.add("contractor");
  // A board can append a region to the town even when its location field omits it.
  // Only drop that suffix after a known place, keeping qualifiers such as "UK Tax".
  const location = place(job.location);
  const localTitle = title.replace(/ (?:northern ireland|united kingdom|uk|ni)$/, "");
  const hasPlace = [location, locality].some(value => value && localTitle.endsWith(" " + value));
  const name = (" " + (hasPlace ? localTitle : title) + " ")
    .replace(" " + location + " ", " ").replace(" " + locality + " ", " ")
    .replace(contractTypes, " ").replace(workingHours, " ")
    .replace(/\b(?:hybrid|remote|on site|onsite|and)\b/g, " ").trim();
  const tokens = name.split(/\s+/);
  if (tokens.length > 1 && annotation.test(raw) && tokens.includes("contractor")) {
    tokens.splice(tokens.indexOf("contractor"), 1);
    contracts.add("contractor");
  }
  // Keep grades, specialisms and seniority even on otherwise identical templates.
  return {
    name: tokens.sort().join(" "),
    contracts,
    hours: new Set(terms.match(workingHours)),
  };
}

function compatible(a: Vacancy, b: Vacancy) {
  const x = place(a.location);
  const y = place(b.location);
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short && !(" " + long + " ").includes(" " + short + " ")) return false;
  const locality = short || long;
  const first = role(a, locality);
  const second = role(b, locality);
  // JSON-LD can list several employment types in any order.
  if (first.contracts.size && second.contracts.size && first.contracts.isDisjointFrom(second.contracts)) return false;
  if (first.hours.size && second.hours.size && first.hours.isDisjointFrom(second.hours)) return false;
  return !!first.name && first.name === second.name;
}

function phrases(text: string) {
  const tokens = words(text).split(" ");
  const result = new Set<string>();
  for (let i = 2; i < tokens.length; i++) result.add(tokens[i - 2] + " " + tokens[i - 1] + " " + tokens[i]);
  return result;
}

type Advert = Pick<Job, "title" | "description">;

function similarAdvert(a: Advert, b: Advert) {
  const ref = (job: Advert) => reference.exec(job.title + "\n" + job.description)?.[1]?.toLowerCase();
  const first = ref(a), second = ref(b);
  if (first && second) return first === second;
  // Count distinct three-word sequences so that repetitions add no weight.
  // Compare with the larger set to require substantial overlap in both directions.
  const left = phrases(a.description), right = phrases(b.description);
  const shared = left.intersection(right).size;
  return shared >= 12 && shared >= 0.7 * Math.max(left.size, right.size);
}

// A preview can share this index. Rebuild it inside each transaction that
// revalidates an attempt, including the final grant. No capture-age cut-off.
export function submissionHistory() {
  const history = new Map<string, Vacancy[]>();
  const rows = all<Vacancy>(`SELECT j.id, j.company, j.title, j.location, j.contract_type AS contractType
    FROM jobs j JOIN (
      SELECT job_id FROM applications
      UNION SELECT job_id FROM auto_apply_attempts WHERE state IN ('sending','unknown','sent')
    ) h ON h.job_id = j.id ORDER BY j.created_at DESC, j.id`);
  for (const row of rows) {
    const key = employer(row.company);
    if (!key) continue;
    const group = history.get(key) ?? [];
    group.push(row);
    history.set(key, group);
  }
  return history;
}

export function possibleDuplicateId(job: Job, history = submissionHistory()) {
  return history.get(employer(job.company))?.find(other => {
    if (other.id === job.id || !compatible(job, other)) return false;
    const prior = get<{ description: string }>("SELECT description FROM jobs WHERE id = ?", other.id);
    return prior && similarAdvert(job, { title: other.title, description: prior.description });
  })?.id ?? null;
}
