"use client";

import { ArrowUpRight, Check, Download, FileText, MapPin, RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { markBulkAppliedAction } from "@/app/actions/bulk-apply";
import { canRetry, packCounts, pastPreparing, pollDelay, readyToSend, type BulkItem, type BulkPack } from "@/lib/bulk-pack";
import { jobHref, withJobList } from "@/lib/job-search";
import { APPLICATION_STATUSES } from "@/lib/types";
import { usePackReview } from "./bulk-select";
import { ActionForm, Spinner, SubmitButton } from "./forms";
import { ClosingDate, DocumentBadges, statusTone } from "./job-meta";
import { Badge, Button, EmptyState, LinkButton, Notice, ScoreChip, buttonClass } from "./ui";

/** The newest snapshot from either the server render (after an action) or the status API. */
function useLivePack(initial: BulkPack) {
  const [latest, setLatest] = useState(initial);
  const [offline, setOffline] = useState(false);
  const pack = latest.at > initial.at ? latest : initial;
  const { id, running } = pack;
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let failures = 0;
    async function poll() {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        const res = await fetch(`/api/bulk-apply/${id}`, { cache: "no-store", signal: abort.signal });
        // Signed out, or the pack has gone: let the page itself show the right screen.
        if (res.status === 401 || res.status === 404) return location.reload();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setLatest(await res.json() as BulkPack);
        setOffline(false);
        failures = 0;
      } catch {
        failures++;
        if (!abort.signal.aborted) setOffline(true);
      } finally {
        busy = false;
      }
      if (running && !abort.signal.aborted) timer = setTimeout(poll, pollDelay(failures));
    }
    if (running) timer = setTimeout(poll, pollDelay(0));
    // A CV or application may have changed in another tab, including the one opened to apply.
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      abort.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, running]);
  return { pack, offline: offline && running };
}

function StatusBadge({ item }: { item: BulkItem }) {
  if (item.status === "held") return <Badge tone="warn">Writing on hold</Badge>;
  if (item.status === "queued") return <Badge>Queued</Badge>;
  if (item.status === "running") return <Badge tone="accent"><Spinner className="size-3" /> Tailoring CV…</Badge>;
  if (item.status === "failed") return <Badge tone="bad">Failed</Badge>;
  if (item.status === "interrupted") return <Badge tone="warn">Stopped</Badge>;
  if (item.document?.errors) return <Badge tone="warn">Ready · {item.document.errors} to check</Badge>;
  return <Badge tone="good"><Check size={13} aria-hidden /> Ready</Badge>;
}

function Actions({ batch, item, from, retry }: { batch: string; item: BulkItem; from: string; retry: () => void }) {
  const { document: doc, title } = item;
  const sendable = readyToSend(item);
  const canApply = sendable && !pastPreparing(item.applicationStatus);
  const review = doc && withJobList(`/documents/${doc.id}`, from);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.status === "held" && <LinkButton href={jobHref(item.jobId, from)} size="sm">
        {item.documentCheck === "incomplete" ? "Check full advert" : "Check writing rules"}
      </LinkButton>}
      {canRetry(item) && (
        <Button type="button" variant="secondary" size="sm" onClick={retry} aria-label={`Retry ${title}`} aria-haspopup="dialog">
          <RotateCcw size={14} aria-hidden /> Retry
        </Button>
      )}
      {doc && sendable && (
        <>
          {(["pdf", "docx"] as const).map(format => (
            <a key={format} href={`/api/bulk-apply/${batch}/documents/${doc.id}?format=${format}&rev=${encodeURIComponent(doc.version)}`} className={buttonClass("secondary", "sm")}
              aria-label={`${format === "pdf" ? "PDF" : "Word"} CV for ${title}`}>
              <Download size={14} aria-hidden /> {format === "pdf" ? "PDF" : "Word"}
            </a>
          ))}
          <LinkButton href={review!} size="sm" aria-label={`Review CV for ${title}`}><FileText size={14} aria-hidden /> Review CV</LinkButton>
        </>
      )}
      {doc && !sendable && (
        <LinkButton href={review!} size="sm" variant="primary" aria-label={`Review & fix CV for ${title}`}>
          <TriangleAlert size={14} aria-hidden /> Review &amp; fix CV
        </LinkButton>
      )}
      {item.link && (
        <a href={item.link} target="_blank" rel="noopener noreferrer" className={buttonClass(canApply && !item.autoApply ? "primary" : "secondary", "sm")}
          aria-label={`${canApply ? "Apply for" : "View advert for"} ${title} (opens in a new tab)`}>
          {canApply ? "Apply" : "View advert"} <ArrowUpRight size={14} aria-hidden />
        </a>
      )}
      {canApply && item.submissionRecorded && (
        <LinkButton href={`${jobHref(item.jobId, from)}#application-settings`} size="sm" aria-label={`Update application for ${title}`}>Update application</LinkButton>
      )}
      {doc && canApply && !item.submissionRecorded && (
        <ActionForm action={markBulkAppliedAction} className="contents">
          <input type="hidden" name="batch" value={batch} />
          <input type="hidden" name="job" value={item.jobId} />
          <input type="hidden" name="document" value={doc.id} />
          <input type="hidden" name="version" value={doc.version} />
          <SubmitButton variant="secondary" size="sm" pendingText="Saving…" aria-label={`Mark as applied: ${title}`}>
            <Check size={14} aria-hidden /> Mark as applied
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

function PackItem({ batch, item, from, retry }: { batch: string; item: BulkItem; from: string; retry: () => void }) {
  const { document: doc } = item;
  const href = jobHref(item.jobId, from);
  const notes = doc ? [
    doc.draft > 1 && `Draft ${doc.draft}`,
    doc.final && "Marked final",
    doc.warnings > 0 && `${doc.warnings} ${doc.warnings === 1 ? "warning" : "warnings"} to review`,
    doc.factCheckFailed && "AI fact-check couldn’t run, automatic checks only",
  ].filter(Boolean) : [];
  return (
    <li className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-3 p-3 sm:gap-x-4 sm:px-5 sm:py-4" data-testid="pack-item">
      <ScoreChip score={item.score} estimated={item.scoreEstimated} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <Link href={href} className="min-w-0 text-[1.05rem] font-semibold leading-snug tracking-[-0.01em] hover:text-accent hover:underline">{item.title}</Link>
          <div className="flex flex-wrap gap-1.5">
            {item.applicationStatus && (
              <Link href={`${href}#application-settings`} className="hover:underline" title="Open the application record">
                <Badge tone={statusTone(item.applicationStatus)}>{APPLICATION_STATUSES[item.applicationStatus]}</Badge>
              </Link>
            )}
            <StatusBadge item={item} />
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.88rem] text-muted">
          {item.company && <span className="text-ink-2">{item.company}</span>}
          {item.location && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{item.location}</span>}
          {item.closingDate && <ClosingDate date={item.closingDate} />}
          <DocumentBadges requested={item.coverLetterRequested} check={item.documentCheck} held={item.status === "held"} />
        </div>
        {notes.length > 0 && <p className="mt-1.5 text-[0.84rem] text-muted">{notes.join(" · ")}</p>}
        {!!doc?.errors && (
          <p className="mt-1.5 text-[0.88rem] text-warn">
            {doc.errors === 1 ? "One statement isn’t" : `${doc.errors} statements aren’t`} backed by your CV. Fix or confirm {doc.errors === 1 ? "it" : "them"} before sending.
          </p>
        )}
        {item.submissionRecorded && !pastPreparing(item.applicationStatus) && (
          <p className="mt-1.5 text-[0.88rem] text-muted">An earlier application or submitted CV is already recorded. If you apply again, update it on the job.</p>
        )}
        {item.autoApply && (
          <Notice tone="warn" className="mt-2 w-fit">
            <p className="font-medium">
              <Link href="/settings?tab=auto-apply#activity" className="underline">{item.autoApply.site} auto-apply</Link>: <span>{item.autoApply.label}</span>
            </p>
            <p>{item.autoApply.message}</p>
          </Notice>
        )}
        {item.error && <p className={`mt-1.5 text-[0.88rem] ${item.status === "failed" ? "text-bad" : "text-warn"}`}>{item.error}</p>}
      </div>
      <div className="max-sm:col-span-2 sm:col-start-2"><Actions batch={batch} item={item} from={from} retry={retry} /></div>
    </li>
  );
}

export function BulkPackView({ initial }: { initial: BulkPack }) {
  const { pack, offline } = useLivePack(initial);
  const { id, items, running, stopped } = pack;
  const counts = packCounts(items);
  const { checkSelection, reviewDialog } = usePackReview({ batch: id });
  const from = `/jobs/bulk/${id}`;
  if (!items.length) {
    return <EmptyState title="This pack is empty" description="The jobs in it have been deleted." action={<LinkButton href="/jobs">Browse jobs</LinkButton>} />;
  }
  const extras = [
    counts.toCheck > 0 && `${counts.toCheck} to check`,
    counts.retryable > 0 && `${counts.retryable} not written`,
    counts.applied > 0 && `${counts.applied} applied`,
  ].filter(Boolean);
  return (
    <>
      <section aria-label="Progress" className="panel p-4 sm:p-5">
        <div role="status" className="flex flex-wrap items-baseline gap-x-2">
          <p id="pack-progress" className="text-lg font-semibold tracking-tight tabular-nums">
            {running ? `Generating tailored CVs… ${counts.ready} of ${counts.total} ready` : `${counts.ready} of ${counts.total} ${counts.total === 1 ? "CV" : "CVs"} ready`}
          </p>
          {extras.length > 0 && <p className="text-sm text-muted">{extras.join(" · ")}</p>}
        </div>
        <progress className="progress mt-3" max={counts.total} value={counts.finished} aria-labelledby="pack-progress" />
        {running && (
          <p className="mt-3 text-sm text-muted">
            {offline ? "Can’t reach Jobs right now. Still trying." : "You can use finished CVs straight away or leave this page. The rest carry on."}
          </p>
        )}
        {(counts.sendable > 0 || (counts.retryable > 1 && !running)) && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {counts.sendable > 0 && (["pdf", "docx"] as const).map(format => (
              <a key={format} href={`/api/bulk-apply/${id}/zip?format=${format}`} className={buttonClass(format === "pdf" ? "primary" : "secondary", "md", "max-sm:w-full")}>
                <Download size={16} aria-hidden /> Download all ready CVs ({format === "pdf" ? "PDF" : "Word"} .zip)
              </a>
            ))}
            {counts.retryable > 1 && !running && (
              <Button type="button" variant="secondary" size="sm" aria-haspopup="dialog"
                onClick={() => checkSelection(items.filter(canRetry).map(item => item.jobId))}>
                <RotateCcw size={14} aria-hidden /> Retry {counts.retryable} unfinished CVs
              </Button>
            )}
          </div>
        )}
        {counts.toCheck > 0 && counts.sendable > 0 && (
          <p className="mt-3 text-sm text-muted">ZIP files exclude CVs on hold or with unresolved fact-check errors.</p>
        )}
      </section>
      {stopped && (
        <Notice tone="warn" className="mt-4">
          Stopped early: {stopped}{" "}
          {/profile/i.test(stopped)
            ? <Link href="/profile" className="font-medium underline">Open your profile</Link>
            : <Link href="/settings?tab=ai" className="font-medium underline">Open AI settings</Link>}
        </Notice>
      )}
      <ol className="panel mt-4 divide-y divide-line">
        {items.map(item => <PackItem key={item.jobId} batch={id} item={item} from={from} retry={() => checkSelection([item.jobId])} />)}
      </ol>
      {reviewDialog}
    </>
  );
}
