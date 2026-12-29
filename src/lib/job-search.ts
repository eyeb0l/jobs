import type { JobFilter, LocationFilter } from "./jobs";

export const JOBS_PER_PAGE = 25;
export const MAX_COMPARISON = 4;
export const SORT_LABELS = { score: "Best fit", cv: "CV match", adaptive: "Adaptive fit", recent: "Newest", closing: "Closing soon" };
export const DEADLINES = { current: "Hide past dates", today: "Closes today", week: "Next 7 days", past: "Past closing dates", unknown: "No date recorded" };
export const ADDED = { today: "Added today", week: "Last 7 days", month: "Last 30 days" };
export const TRACKING = { shortlist: "Untracked or preparing", untracked: "Untracked", tracked: "Tracked" };
export const ASSESSMENTS = { assessed: "Assessed", unassessed: "Not assessed", failed: "Assessment failed" };
const views = ["new", "saved", "dismissed", "all"] as const;
const locations: LocationFilter[] = ["local", "relocation", "remote"];
type JobView = (typeof views)[number];
export type SearchParams = Record<string, string | string[] | undefined>;

export function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export function pageNumber(value: string | string[] | undefined) {
  const page = Math.floor(Number(param(value)));
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function option<T extends string>(choices: Record<T, string>, value: SearchParams[string]) {
  return typeof value === "string" && Object.hasOwn(choices, value) ? value as T : undefined;
}

export function jobSearch(params: SearchParams, cvDefault = false) {
  const min = Number(param(params.min));
  return {
    view: views.find(view => view === params.view) ?? "new",
    q: param(params.q).slice(0, 200),
    location: locations.find(location => location === params.location),
    source: param(params.source).slice(0, 100),
    minScore: min > 0 && min <= 100 ? min : undefined,
    closing: option(DEADLINES, params.closing),
    added: option(ADDED, params.added),
    tracking: option(TRACKING, params.tracking),
    assessment: option(ASSESSMENTS, params.assessment),
    inAdvert: params.advert === "1",
    sort: option(SORT_LABELS, params.sort) ?? (cvDefault ? "cv" : "score"),
    cvDefault,
    page: pageNumber(params.page),
  } as const;
}

export type JobSearch = ReturnType<typeof jobSearch>;

export function jobsHref(search: Partial<JobSearch>) {
  const query = new URLSearchParams();
  if (search.view && search.view !== "new") query.set("view", search.view);
  if (search.q) query.set("q", search.q);
  if (search.location) query.set("location", search.location);
  if (search.source) query.set("source", search.source);
  if (search.minScore) query.set("min", String(search.minScore));
  if (search.closing) query.set("closing", search.closing);
  if (search.added) query.set("added", search.added);
  if (search.tracking) query.set("tracking", search.tracking);
  if (search.assessment) query.set("assessment", search.assessment);
  if (search.inAdvert) query.set("advert", "1");
  if (search.sort && (search.sort !== "score" || search.cvDefault)) query.set("sort", search.sort);
  if (search.page && search.page > 1) query.set("page", String(search.page));
  return query.size ? `/jobs?${query}` : "/jobs";
}

export function searchFilter({ sort, page, cvDefault, ...filters }: JobSearch): JobFilter {
  return { ...filters, asOf: new Date(), sort: sort === "adaptive" ? "score" : sort };
}

/** Quote a small part of the original advert without treating punctuation as a pattern. */
export function advertExcerpt(description: string, query?: string) {
  if (!query) return null;
  const match = new RegExp(RegExp.escape(query), "iu").exec(description);
  if (!match) return null;
  const end = match.index + match[0].length;
  const before = description.slice(Math.max(0, match.index - 60), match.index);
  const after = description.slice(end, end + 90);
  return {
    before: match.index > 60 ? "…" + before.replace(/^\S*\s/, "") : before,
    term: match[0],
    after: end + 90 < description.length ? after.replace(/\s\S*$/, "") + "…" : after,
  };
}

export const VIEW_LABELS: Record<JobView, string> = { new: "To review", saved: "Saved", dismissed: "Dismissed", all: "All" };

/** Only return to known list pages. The value may have arrived from a submitted form. */
export function jobBackLink(from?: string | string[]) {
  const href = param(from);
  if (/[\r\n#]/.test(href)) return { href: "/jobs", label: "Jobs" };
  if (href === "/") return { href, label: "Overview" };
  if (href === "/applications" || href.startsWith("/applications?")) return { href, label: "Applications" };
  if (href === "/jobs/skipped" || href.startsWith("/jobs/skipped?")) return { href, label: "Skipped vacancies" };
  if (href === "/jobs/duplicates" || href.startsWith("/jobs/duplicates?")) return { href, label: "Possible duplicates" };
  if (href.startsWith("/jobs/compare?")) return { href, label: "Compare jobs" };
  if (href === "/jobs/bulk") return { href, label: "Bulk apply packs" };
  if (/^\/jobs\/bulk\/[\w-]+$/.test(href)) return { href, label: "Bulk apply pack" };
  return { href: href.startsWith("/jobs?") ? href : "/jobs", label: "Jobs" };
}

/** Preserve a single list URL across a job, its documents and any new drafts. */
export function withJobList(path: string, from: string) {
  const { href } = jobBackLink(from);
  if (href === "/jobs") return path;
  return `${path}${path.includes("?") ? "&" : "?"}from=${encodeURIComponent(href)}`;
}

export function jobHref(id: string, from: string) {
  return withJobList(`/jobs/${id}`, from);
}

export function comparisonHref(ids: string[], from: string) {
  const query = new URLSearchParams();
  for (const id of ids) query.append("job", id);
  return withJobList(`/jobs/compare?${query}`, from);
}

/** Only accept separate, distinct IDs and a return path to the original list. */
export function comparison(params: SearchParams) {
  const { job } = params;
  const back = jobBackLink(params.from);
  const from = back.label === "Jobs" ? back.href : "/jobs";
  const valid = Array.isArray(job) && job.length >= 2 && job.length <= MAX_COMPARISON &&
    job.every(id => /^[\w-]{1,100}$/.test(id)) && new Set(job).size === job.length;
  return { ids: valid ? job : [], from };
}
