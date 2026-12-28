import type { JobFilter, LocationFilter } from "./jobs";

export const JOBS_PER_PAGE = 25;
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

export function jobSearch(params: SearchParams, cvDefault = false) {
  const min = Number(param(params.min));
  return {
    view: views.find(view => view === params.view) ?? "new",
    q: param(params.q).slice(0, 200),
    location: locations.find(location => location === params.location),
    source: param(params.source),
    minScore: min > 0 && min <= 100 ? min : undefined,
    sort: params.sort === "adaptive" || params.sort === "recent" || params.sort === "cv" || params.sort === "score"
      ? params.sort : cvDefault ? "cv" : "score",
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
  if (search.sort && (search.sort !== "score" || search.cvDefault)) query.set("sort", search.sort);
  if (search.page && search.page > 1) query.set("page", String(search.page));
  return query.size ? `/jobs?${query}` : "/jobs";
}

export function searchFilter(search: JobSearch): JobFilter {
  const { view, q, location, source, minScore, sort } = search;
  return { view, q, location, source, minScore, sort: sort === "adaptive" ? "score" : sort };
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
