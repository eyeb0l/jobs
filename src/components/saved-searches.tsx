import { Bookmark, ChevronDown } from "lucide-react";
import { savedSearchAction } from "@/app/actions/saved-searches";
import { ADDED, ASSESSMENTS, DEADLINES, SORT_LABELS, TRACKING, VIEW_LABELS, type JobSearch } from "@/lib/job-search";
import { LOCATION_FILTERS } from "@/lib/jobs";
import { savedFilters, savedHref, savedSearches, SEARCH_LIMIT, SEARCH_NAME_LIMIT } from "@/lib/saved-searches";
import { SOURCE_LABELS } from "@/lib/sources";
import { ActionForm, SubmitButton } from "./forms";
import { SavedSearchList } from "./saved-search-list";
import { Input } from "./ui";

function summary(s: JobSearch) {
  return [
    VIEW_LABELS[s.view], s.q && `“${s.q}”`, s.inAdvert && "Include advert text",
    s.location && LOCATION_FILTERS[s.location], s.source && (Object.hasOwn(SOURCE_LABELS, s.source) ? SOURCE_LABELS[s.source] : s.source),
    s.minScore && `${s.minScore}+ fit`, s.closing && DEADLINES[s.closing], s.added && ADDED[s.added],
    s.tracking && TRACKING[s.tracking], s.assessment && ASSESSMENTS[s.assessment], SORT_LABELS[s.sort],
  ].filter(Boolean).join(" · ");
}

export function SavedSearches({ search }: { search: JobSearch }) {
  const items = savedSearches();
  const href = savedHref(search);
  const current = items.find(s => s.href === href);
  return (
    <details className="group min-w-0 open:basis-full">
      <summary className="flex min-h-10 w-fit items-center gap-1.5 text-sm font-medium text-accent hover:underline">
        <Bookmark size={15} aria-hidden /> Saved searches{items.length > 0 && ` (${items.length})`}
        <ChevronDown size={15} className="group-open:rotate-180" aria-hidden />
      </summary>
      <div className="panel mb-3 divide-y divide-line text-sm">
        {items.length > 0 && <SavedSearchList key={items.map(i => i.id).join(",")}
          maxLength={SEARCH_NAME_LIMIT} filters={current ? undefined : { href, summary: summary(search) }}
          items={items.map(item => ({ ...item, summary: summary(savedFilters(item.href)) }))} current={current?.id} />}
        {!current && items.length < SEARCH_LIMIT && (
          <ActionForm action={savedSearchAction} className="grid items-center gap-2 p-4 sm:grid-cols-[1fr_minmax(12rem,18rem)_auto] sm:gap-4">
            <input type="hidden" name="href" value={href} />
            <div>
              <p className="font-medium">Save these filters</p>
              <p className="mt-1 text-muted">{summary(search)}</p>
            </div>
            <Input aria-label="Search name" name="name" placeholder="Name this search" required maxLength={SEARCH_NAME_LIMIT} />
            <SubmitButton size="sm">Save search</SubmitButton>
          </ActionForm>
        )}
        <p className="px-4 py-3 text-muted">
          {items.length === SEARCH_LIMIT && "Edit or remove a search to make room for new filters. "}
          Update the results before saving any filter changes. Saved searches only run on jobs already here.
        </p>
      </div>
    </details>
  );
}
