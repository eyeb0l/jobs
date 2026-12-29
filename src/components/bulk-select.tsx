"use client";

import { Columns2, FileStack, X } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useCallback, useRef, useState, useSyncExternalStore, useTransition, type ComponentProps } from "react";
import { reviewBulkApplyAction, startBulkApplyAction } from "@/app/actions/bulk-apply";
import type { bulkBlocker } from "@/lib/bulk-apply";
import { MAX_BULK_JOBS, newCvCost } from "@/lib/bulk-pack";
import type { BulkReview } from "@/lib/bulk-review";
import { comparisonHref, MAX_COMPARISON } from "@/lib/job-search";
import { formatDate } from "@/lib/text";
import { ClosingDate } from "./job-meta";
import { Spinner } from "./forms";
import { Badge, Button, cx } from "./ui";

/** Keep only the selected IDs across paging, filtering and opening a job. A full page load clears them. */
type Selection = ReadonlySet<string>;
const none: Selection = new Set();
let selection = none;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function select(next: Selection) {
  selection = next;
  for (const listener of listeners) listener();
}

const useSelection = () => useSyncExternalStore(subscribe, () => selection, () => none);
const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);

function toggle(ids: string[], on: boolean) {
  const next = new Set(selection);
  for (const id of ids) {
    if (!on) next.delete(id);
    else if (next.size < MAX_BULK_JOBS) next.add(id);
  }
  select(next);
}

export function deselectJob(id: string) {
  if (selection.has(id)) toggle([id], false);
}

/**
 * These sit inside the triage form without belonging to it: `form` names no form, so they have no owner.
 * Otherwise React's reset after each Save, Dismiss or Undo would untick them, and Enter would press the first Save button.
 */
function Checkbox({ className, disabled, ...props }: ComponentProps<"input">) {
  const ready = useHydrated();
  return (
    <input {...props} type="checkbox" form="bulk-selection" autoComplete="off" disabled={!ready || disabled} className={cx("size-5", className)} />
  );
}

/** Raised above the row's stretched link, with a 44px target that doesn't widen the row. */
export function SelectJob({ id, title }: { id: string; title: string }) {
  const selected = useSelection();
  const checked = selected.has(id);
  return (
    <label className="relative z-10 -m-3 flex size-11 items-center justify-center">
      <Checkbox aria-label={`Select ${title}`} checked={checked} disabled={!checked && selected.size >= MAX_BULK_JOBS}
        onChange={event => toggle([id], event.target.checked)} />
    </label>
  );
}

export function SelectPage({ jobs }: { jobs: string[] }) {
  const selected = useSelection();
  const batch = jobs.slice(0, MAX_BULK_JOBS);
  const some = jobs.some(id => selected.has(id));
  const all = batch.every(id => selected.has(id));
  // At the limit there's nothing left to add, so the next click clears this page.
  const clears = all || (some && selected.size >= MAX_BULK_JOBS);
  return (
    <label className="-my-1 flex min-h-11 w-fit items-center gap-3 pr-3 text-sm text-ink-2 sm:gap-4">
      <Checkbox checked={all} disabled={!some && selected.size >= MAX_BULK_JOBS} ref={el => { if (el) el.indeterminate = some && !all; }} onChange={() => toggle(clears ? jobs : batch, !clears)} />
      {jobs.length > MAX_BULK_JOBS ? `Select first ${MAX_BULK_JOBS} on page` : "Select all on page"}
    </label>
  );
}

type Blocker = ReturnType<typeof bulkBlocker>;

function SetupWarning({ id, blocker }: { id: string; blocker: NonNullable<Blocker> }) {
  return (
    <p id={id} className="mt-2 text-sm text-warn">
      {blocker.message} <Link href={blocker.href} className="font-medium underline">{blocker.action}</Link> to write new CVs.
    </p>
  );
}

export function BulkBar({ blocker, pageIds, from }: { blocker: Blocker; pageIds: string[]; from: string }) {
  const selected = useSelection();
  const { pending, checkSelection, reviewDialog } = usePackReview({ selected });

  // The Undo message, page padding and keyboard scrolling all make room for the bar's actual height.
  const measure = useCallback((bar: HTMLElement | null) => {
    if (!bar) return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() => root.setProperty("--bulk-bar", `${bar.offsetHeight + 12}px`));
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.removeProperty("--bulk-bar");
    };
  }, []);

  if (!selected.size) return null;
  const ids = [...selected];
  const elsewhere = ids.filter(id => !pageIds.includes(id)).length;
  const canCompare = ids.length >= 2 && ids.length <= MAX_COMPARISON;
  return (
    <div ref={measure} role="region" aria-label="Bulk apply"
      className="fade-in fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-4xl rounded-xl border border-line-strong bg-surface p-3 shadow-lg md:bottom-4 md:pl-5">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5 md:gap-x-4">
        <p role="status" className="min-w-0 flex-1 text-sm font-semibold tabular-nums md:text-[0.94rem]">
          {ids.length} {ids.length === 1 ? "job" : "jobs"} selected
          {ids.length >= MAX_BULK_JOBS && <span className="font-normal text-muted"> (the most per batch)</span>}
          {elsewhere > 0 && <span className="font-normal text-muted"> · {elsewhere} not on this page</span>}
        </p>
        {canCompare && (
          <Link prefetch={false} href={comparisonHref(ids, from)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-accent hover:underline">
            <Columns2 size={16} aria-hidden /><span>Compare<span className="max-md:sr-only"> jobs</span></span>
          </Link>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => select(none)}>
          {canCompare && <X size={17} className="md:hidden" aria-hidden />}
          <span className={canCompare ? "max-md:sr-only" : undefined}>Clear selection</span>
        </Button>
        <Button type="button" variant="primary" className="max-md:w-full md:ml-auto" disabled={pending} aria-busy={pending}
          aria-describedby={blocker ? "bulk-blocker" : undefined} aria-haspopup="dialog" onClick={() => checkSelection()}>
          {pending ? <Spinner /> : <FileStack size={17} aria-hidden />} Bulk apply — review jobs
        </Button>
      </div>
      {blocker && <SetupWarning id="bulk-blocker" blocker={blocker} />}
      {reviewDialog}
    </div>
  );
}

/** A retry gets its own selection. Removing a retry must leave the Jobs list alone. */
export function usePackReview(target: { selected: Selection } | { batch: string }) {
  const [retryIds, setRetryIds] = useState<Selection>(none);
  const batch = "batch" in target ? target.batch : undefined;
  const selected = "selected" in target ? target.selected : retryIds;
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<BulkReview & { blocker: Blocker }>();
  const [reuse, setReuse] = useState<Selection>(none);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const items = review?.items.filter(item => selected.has(item.id)) ?? [];
  const blocked = items.filter(item => item.blocked);
  const available = items.filter(item => item.cv && !item.blocked);
  const reused = available.filter(item => reuse.has(item.id)).length;
  const fresh = items.length - blocked.length - reused;
  const estimate = newCvCost(items, reuse);
  const missingSetup = fresh > 0 && !blocked.length && review?.blocker;
  const canLaunch = !pending && !blocked.length && !missingSetup && items.length === selected.size;

  function remove(ids: string[]) {
    if (!batch) return toggle(ids, false);
    const next = new Set(selected);
    for (const id of ids) next.delete(id);
    if (!next.size) dialog.current?.close();
    setRetryIds(next);
  }

  function checkSelection(ids = [...selected]) {
    if (batch) setRetryIds(new Set(ids));
    if (!dialog.current?.open) dialog.current?.showModal();
    setError("");
    setReview(undefined);
    setReuse(none);
    start(async () => {
      try {
        const result = await reviewBulkApplyAction(ids, batch);
        if (!result.ok) return setError(result.message);
        setReview(result.review);
      } catch (err) {
        unstable_rethrow(err);
        setError("Couldn’t check these jobs. Check your connection and try again.");
      }
    });
  }

  function launch() {
    if (!review || !canLaunch) return;
    const choices = review.items.map(item => !selected.has(item.id) ? "remove" : reuse.has(item.id) ? "reuse" : "new");
    start(async () => {
      try {
        const result = await startBulkApplyAction(review.token, choices);
        if (!result.ok) return setError(result.message);
        dialog.current?.close();
        if (batch) return; // The action revalidates this pack in place.
        if (selection === selected) select(none);
        start(() => router.push(`/jobs/bulk/${result.id}`));
      } catch (err) {
        unstable_rethrow(err);
        setError("Couldn’t confirm whether the pack started. Check Bulk packs before trying again.");
      }
    });
  }

  return {
    pending, checkSelection,
    reviewDialog: (
      <dialog ref={dialog} aria-labelledby="pack-review-heading" onCancel={event => { if (pending) event.preventDefault(); }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(38rem,calc(100%-2rem))] rounded-2xl border border-line bg-surface text-ink shadow-xl backdrop:bg-black/45">
        <div className="p-4 sm:px-6 sm:py-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="pack-review-heading" className="text-xl font-semibold tracking-tight">Review CV pack</h2>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button>
          </div>
          <p className="mt-1 text-sm text-muted">{batch
            ? "Update this pack with your current details. An earlier attempt may already have been charged."
            : "Jobs prepares your CVs. You submit each application yourself."}</p>
          {available.length > 1 && (
            <label className="mt-2 flex min-h-10 items-center gap-2 text-sm font-medium">
              <input type="checkbox" disabled={pending} checked={reused === available.length}
                ref={el => { if (el) el.indeterminate = reused > 0 && reused < available.length; }}
                onChange={event => setReuse(event.target.checked ? new Set(available.map(item => item.id)) : none)} />
              Reuse existing CVs ({available.length})
            </label>
          )}
        </div>
        {review ? (
          <ul aria-label="Selected jobs" className="max-h-[45dvh] divide-y divide-line overflow-y-auto overscroll-contain border-y border-line bg-paper px-4 sm:px-6">
            {items.map(({ id, title, company, location, status, closingDate, autoApply, blocked, cv }) => (
              <li key={id} className="flex items-start gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{title}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                    {[company, location].filter(Boolean).join(" · ")}
                    {status && <Badge>{status}</Badge>}
                    {!blocked && !cv && <Badge>New CV</Badge>}
                    {closingDate && <ClosingDate date={closingDate} />}
                  </div>
                  {autoApply && (
                    <p className="mt-1 text-sm text-warn">
                      <strong className="font-semibold">{autoApply.label}.</strong> {autoApply.message}
                    </p>
                  )}
                  {blocked ? <p className="mt-1 text-sm font-medium text-warn">{blocked}</p> : cv && (
                    <>
                      <label className="mt-1 flex min-h-10 items-center gap-2 text-sm">
                        <input type="checkbox" aria-label={`Reuse CV for ${title}`} disabled={pending} checked={reuse.has(id)}
                          onChange={event => {
                            const next = new Set(reuse);
                            if (event.target.checked) next.add(id);
                            else next.delete(id);
                            setReuse(next);
                          }} />
                        Reuse {cv.final ? "final CV" : "latest draft"} · {formatDate(cv.updatedAt)}
                      </label>
                      {reuse.has(id) && (cv.errors > 0 || cv.checkFailed) && (
                        <p className="text-sm text-warn">{cv.errors ? "Fix flagged statements before downloading." : "The fact-check didn’t finish."}</p>
                      )}
                    </>
                  )}
                </div>
                <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${title} from selection`} disabled={pending}
                  className="-mr-2 shrink-0" onClick={() => remove([id])}><X size={17} aria-hidden /></Button>
              </li>
            ))}
          </ul>
        ) : pending && <p role="status" className="px-4 text-sm text-muted sm:px-6">Checking jobs and existing CVs…</p>}
        <div className="p-4 sm:px-6 sm:py-5">
          {error ? (
            <>
              <p role="alert" className="text-sm text-bad">{error}</p>
              <Button type="button" className="mt-3" disabled={pending} onClick={() => checkSelection()}>Review again</Button>
            </>
          ) : review && (
            <>
              {blocked.length ? (
                <p role="status" className="text-sm font-medium text-warn">Remove unavailable jobs to continue.</p>
              ) : (
                <>
                  <div role="status">
                    <p className="font-semibold">{fresh} new {fresh === 1 ? "CV" : "CVs"} · {reused} reused</p>
                    {fresh > 0 && !review.mock && (
                      <p className="mt-1 text-sm font-medium tabular-nums">
                        Estimated cost US ${estimate.toFixed(4)}
                        {review.remaining !== null && ` · $${review.remaining.toFixed(2)} left this month`}
                      </p>
                    )}
                  </div>
                  {missingSetup ? <SetupWarning id="pack-blocker" blocker={missingSetup} /> : (
                    <p className="mt-1 text-sm text-muted">{!fresh ? "No AI calls needed." : review.mock ? "Mock AI is on. No credits will be used."
                      : `Writing with ${review.writer}. ${review.checker ? `Fact-checking with ${review.checker}.` : "AI fact-checking is off."} The estimate allows for full outputs. Actual costs vary with ${review.checker ? "the draft and evidence cited" : "draft length"}.`}</p>
                  )}
                  {!review.mock && review.remaining !== null && estimate > review.remaining && (
                    <p className="mt-1 text-sm font-medium text-warn">This exceeds the remaining budget. The pack may stop early.</p>
                  )}
                </>
              )}
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {blocked.length > 0 && <Button type="button" disabled={pending} className="max-sm:w-full"
                  onClick={() => remove(blocked.map(item => item.id))}>Remove unavailable ({blocked.length})</Button>}
                <Button type="button" variant="primary" className="max-sm:w-full" disabled={!canLaunch} aria-describedby={missingSetup ? "pack-blocker" : undefined}
                  aria-busy={pending} onClick={launch}>{pending ? <Spinner /> : <FileStack size={17} aria-hidden />} {batch ? "Confirm retry" : "Create pack"}</Button>
              </div>
            </>
          )}
        </div>
      </dialog>
    ),
  };
}
