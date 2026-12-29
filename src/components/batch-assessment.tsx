"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { assessBatchAction, reviewAssessmentsAction } from "@/app/actions/jobs";
import type { AssessmentReview } from "@/lib/matching/assessment-batch";
import { Spinner, type ActionResult } from "./forms";
import { ClosingDate } from "./job-meta";
import { Button, Notice } from "./ui";

function Review({ review, pending, cancel, confirm }: {
  review: AssessmentReview;
  pending: boolean;
  cancel: () => void;
  confirm: (ids: string[], confirmed: boolean) => void;
}) {
  const [picked, setPicked] = useState(() => new Set(review.items.map(job => job.id)));
  const [consent, setConsent] = useState(false);
  function select(ids: Set<string>) {
    setPicked(ids);
    setConsent(false);
  }
  const estimate = review.items.reduce((sum, job) => sum + (picked.has(job.id) ? job.usd : 0), 0);
  const over = !review.mock && review.remaining !== null && estimate > review.remaining;
  return (
    <fieldset disabled={pending} className="min-w-0 space-y-3">
      <legend className="mb-2 text-base font-semibold text-ink">{review.page ? "Jobs on this page" : "Jobs across all lists"}</legend>
      <p>Jobs will send each selected advert, your CV facts and your preferences to {review.mock ? "mock AI" : review.model} for a fit assessment. This won’t submit applications.</p>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <strong>{picked.size} of {review.items.length} selected</strong>
        <Button variant="ghost" size="sm" onClick={() => select(new Set(picked.size ? [] : review.items.map(item => item.id)))}>
          {picked.size ? "Clear selection" : "Select all"}
        </Button>
      </div>
      <div className="max-h-[min(22rem,40dvh)] divide-y divide-line overflow-y-auto border-y border-line">
        {review.items.map(item => (
          <label key={item.id} className="flex items-start gap-3 py-3 pr-2 hover:bg-sunken">
            <input aria-label={`Assess ${item.title}${item.company ? " at " + item.company : ""}`} className="mt-1 ml-1" type="checkbox"
              checked={picked.has(item.id)} onChange={event => {
                const next = new Set(picked);
                if (event.target.checked) next.add(item.id);
                else next.delete(item.id);
                select(next);
              }} />
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-medium text-ink">{item.title}</span>
              {[item.company, item.location, item.status].filter(Boolean).join(" · ")}
              {item.closingDate && <span className="mt-1 block text-xs"><ClosingDate date={item.closingDate} /></span>}
            </span>
            <span className="text-xs tabular-nums">${item.usd.toFixed(4)}</span>
          </label>
        ))}
      </div>
      <p className="font-semibold text-ink">Estimated cost US ${estimate.toFixed(4)}
        {review.mock ? " (mock AI)" : review.remaining !== null ? ` · $${review.remaining.toFixed(4)} left this month` : ""}
      </p>
      <p className="text-[0.84rem]">Includes a margin for input tokens and the full output allowance. Actual charges can differ. This review expires after 15 minutes.</p>
      {over && <Notice tone="warn">Select fewer jobs to stay within your remaining monthly budget.</Notice>}
      <label className="flex items-start gap-2 py-1 text-ink-2">
        <input className="mt-0.5" type="checkbox" disabled={over || !picked.size} checked={consent}
          onChange={event => setConsent(event.target.checked)} />
        I confirm the selected jobs and the estimated cost.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!consent || over || !picked.size} onClick={() => confirm([...picked], consent)}>
          {pending ? <><Spinner /> Assessing…</> : `Assess ${picked.size} ${picked.size === 1 ? "job" : "jobs"}`}
        </Button>
        <Button variant="ghost" onClick={cancel}>Cancel</Button>
      </div>
    </fieldset>
  );
}

export function BatchAssessment({ ids, total, limit }: { ids: string[]; total: number; limit: number }) {
  const [review, setReview] = useState<AssessmentReview | null>(null);
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  function preview(scope: string[] | "all") {
    setResult(null);
    start(async () => {
      try {
        const response = await reviewAssessmentsAction(scope);
        if ("error" in response) setResult({ ok: false, message: response.error });
        else setReview(response);
      } catch (err) {
        unstable_rethrow(err);
        setResult({ ok: false, message: "Couldn’t load this estimate. Check your connection and try again." });
      }
    });
  }
  function confirm(selected: string[], confirmed: boolean) {
    if (!review) return;
    start(async () => {
      try {
        setResult(await assessBatchAction(review.token, selected, confirmed));
      } catch (err) {
        unstable_rethrow(err);
        setResult({ ok: false, message: "Couldn’t confirm the result. Reload Jobs and check assessments before retrying." });
      }
      setReview(null);
    });
  }
  if (!total && !result && !review) return null;
  return (
    <details className="min-w-0 text-muted open:basis-full">
      <summary className="min-h-10 w-fit py-2.5 font-medium text-ink-2">Assess in bulk</summary>
      <div className="panel mb-3 max-w-2xl space-y-3 p-4">
        {result && <Notice tone={result.ok ? "good" : "bad"}>{result.message}</Notice>}
        {review ? <Review review={review} pending={pending} cancel={() => setReview(null)} confirm={confirm} /> : total > 0 && (
          <>
            <p>Review unassessed jobs and estimate the cost for free. Dismissed jobs, past closing dates and failed assessments are excluded.</p>
            <div className="flex flex-wrap gap-2">
              {ids.length > 0 && <Button size="sm" variant="primary" disabled={pending} onClick={() => preview(ids)}>Review this page ({Math.min(ids.length, limit)})</Button>}
              <Button size="sm" disabled={pending} onClick={() => preview("all")}>Review across all lists ({Math.min(total, limit)})</Button>
              {pending && <span className="self-center"><Spinner /> Estimating…</span>}
            </div>
            <p className="text-[0.84rem]">Across all lists ignores these filters. You can review up to {limit} jobs at a time.</p>
          </>
        )}
      </div>
    </details>
  );
}
