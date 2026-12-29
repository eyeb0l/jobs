import "server-only";
import { newId, openJSON, sealJSON } from "./crypto";
import { tx } from "./db";
import { jobSearch, jobsHref, searchFilter, type JobSearch } from "./job-search";
import { searchTotals } from "./jobs";
import { getMeta, setMeta } from "./settings";
import { normaliseSpace } from "./text";

const storage = "saved_searches";
export const SEARCH_LIMIT = 20;
export const SEARCH_NAME_LIMIT = 60;
type SavedSearch = { id: string; name: string; href: string };

/** Pin the actual sort even when the preferred discovery mode later changes. Relative dates stay relative. */
export function savedHref(search: JobSearch) {
  return jobsHref({ ...search, page: 1, cvDefault: true });
}

export function savedFilters(href: string) {
  return jobSearch(Object.fromEntries(new URLSearchParams(href.slice("/jobs?".length))));
}

export function savedSearches() {
  return openJSON<SavedSearch[]>(getMeta(storage), storage) ?? [];
}

function store(searches: SavedSearch[]) {
  setMeta(storage, sealJSON(searches, storage));
}

export function saveSearch(name: string, href: string, replace?: string) {
  const label = normaliseSpace(name);
  if (!label || label.length > SEARCH_NAME_LIMIT) return "Give this search a name of up to 60 characters.";
  // Only store a canonical local list URL, never an arbitrary destination submitted by the browser.
  if (href !== savedHref(savedFilters(href))) return "Apply your filters again before saving.";
  return tx(() => {
    const searches = savedSearches();
    const index = searches.findIndex(s => s.id === replace);
    if (replace !== undefined && index < 0) return "This saved search changed or was removed. Refresh the list.";
    if (index < 0 && searches.length >= SEARCH_LIMIT) return "Remove a saved search before adding another.";
    const others = searches.filter(s => s.id !== replace);
    if (others.some(s => s.name.toLowerCase() === label.toLowerCase())) return "You already have a search with this name.";
    const existing = others.find(s => s.href === href);
    if (existing) return `These filters are already saved as “${existing.name}”.`;
    // Only filters appear in the link. Rotate this private ID so stale tabs cannot replace or remove an edit.
    searches[index < 0 ? searches.length : index] = { id: newId(), name: label, href };
    store(searches);
  });
}

export function removeSearch(id: string) {
  return tx(() => {
    const searches = savedSearches();
    const kept = searches.filter(s => s.id !== id);
    if (kept.length === searches.length) return "This saved search changed or was removed. Refresh the list.";
    store(kept);
  });
}

/** Only read filters saved by the signed-in account. Reuse Jobs semantics without ranking the results. */
export function checkSavedSearches(asOf = new Date()) {
  const searches = savedSearches();
  const filters = searches.map(item => savedFilters(item.href));
  const totals = searchTotals(filters.map(searchFilter), asOf);
  return searches.map(({ id }, i) => ({
    id, ...totals[i], todayHref: savedHref({ ...filters[i], added: "today" }),
  }));
}
