"use client";

import { FileStack } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ComponentProps } from "react";
import { startBulkApplyAction } from "@/app/actions/bulk-apply";
import type { bulkBlocker } from "@/lib/bulk-apply";
import { MAX_BULK_JOBS } from "@/lib/bulk-pack";
import { Spinner } from "./forms";
import { Button, cx } from "./ui";

/**
 * Jobs ticked for bulk apply, and whether each already has a tailored CV. Kept outside React so the
 * selection survives paging, filtering and opening a job. A full page load clears it.
 */
type Selection = ReadonlyMap<string, boolean>;
const none: Selection = new Map();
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

function toggle(jobs: { id: string; hasCv: boolean }[], on: boolean) {
  const next = new Map(selection);
  for (const { id, hasCv } of jobs) {
    if (!on) next.delete(id);
    else if (next.size < MAX_BULK_JOBS) next.set(id, hasCv);
  }
  select(next);
}

export function deselectJob(id: string) {
  if (selection.has(id)) toggle([{ id, hasCv: false }], false);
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
export function SelectJob({ id, title, hasCv }: { id: string; title: string; hasCv: boolean }) {
  const selected = useSelection();
  const checked = selected.has(id);
  return (
    <label className="relative z-10 -m-3 flex size-11 items-center justify-center">
      <Checkbox aria-label={`Select ${title}`} checked={checked} disabled={!checked && selected.size >= MAX_BULK_JOBS}
        onChange={event => toggle([{ id, hasCv }], event.target.checked)} />
    </label>
  );
}

export function SelectPage({ jobs }: { jobs: { id: string; hasCv: boolean }[] }) {
  const selected = useSelection();
  const batch = jobs.slice(0, MAX_BULK_JOBS);
  const some = jobs.some(job => selected.has(job.id));
  const all = batch.every(job => selected.has(job.id));
  // At the limit there's nothing left to add, so the next click clears this page.
  const clears = all || (some && selected.size >= MAX_BULK_JOBS);
  return (
    <label className="-my-1 flex min-h-11 w-fit items-center gap-3 pr-3 text-sm text-ink-2 sm:gap-4">
      <Checkbox checked={all} ref={el => { if (el) el.indeterminate = some && !all; }} onChange={() => toggle(clears ? jobs : batch, !clears)} />
      {jobs.length > MAX_BULK_JOBS ? `Select first ${MAX_BULK_JOBS} on page` : "Select all on page"}
    </label>
  );
}

export function BulkBar({ blocker, pageIds }: { blocker: ReturnType<typeof bulkBlocker>; pageIds: string[] }) {
  const selected = useSelection();
  const router = useRouter();
  const [reuse, setReuse] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const launched = useRef(false);
  // Keep the bar in place until the pack opens, then start the next visit with nothing selected.
  useEffect(() => () => { if (launched.current) select(none); }, []);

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
  const ids = [...selected.keys()];
  const withCv = [...selected.values()].filter(Boolean).length;
  const elsewhere = ids.filter(id => !pageIds.includes(id)).length;

  function launch() {
    setError("");
    start(async () => {
      try {
        const result = await startBulkApplyAction(ids, reuse && withCv > 0);
        if (!result.ok) return setError(result.message);
        launched.current = true;
        start(() => router.push(`/jobs/bulk/${result.id}`));
      } catch (err) {
        unstable_rethrow(err); // an expired session redirects to sign-in
        setError("Couldn’t reach Jobs. Check your connection and try again.");
      }
    });
  }

  return (
    <div ref={measure} role="region" aria-label="Bulk apply"
      className="fade-in fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-4xl rounded-xl border border-line-strong bg-surface p-3 shadow-lg md:bottom-4 md:pl-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <p role="status" className="text-[0.94rem] font-semibold tabular-nums">
          {ids.length} {ids.length === 1 ? "job" : "jobs"} selected
          {ids.length >= MAX_BULK_JOBS && <span className="font-normal text-muted"> (the most per batch)</span>}
          {elsewhere > 0 && <span className="font-normal text-muted"> · {elsewhere} not on this page</span>}
        </p>
        <Button type="button" size="sm" variant="ghost" className="max-md:ml-auto" disabled={pending} onClick={() => select(none)}>Clear selection</Button>
        {withCv > 0 && (
          <label className="flex min-h-10 items-center gap-2 text-sm text-ink-2" title="Uses the final version if there is one, otherwise the newest draft">
            <input type="checkbox" checked={reuse} disabled={pending} onChange={event => setReuse(event.target.checked)} />
            Reuse existing CVs ({withCv})
          </label>
        )}
        <Button type="button" variant="primary" className="max-md:w-full md:ml-auto" disabled={!!blocker || pending} aria-busy={pending}
          aria-describedby={blocker ? "bulk-blocker" : undefined} onClick={launch}>
          {pending ? <Spinner /> : <FileStack size={17} aria-hidden />} Bulk apply — tailor CVs
        </Button>
      </div>
      {blocker && (
        <p id="bulk-blocker" className="mt-2 text-sm text-warn">
          {blocker.message} <Link href={blocker.href} className="font-medium underline">{blocker.action}</Link> to continue.
        </p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
    </div>
  );
}
