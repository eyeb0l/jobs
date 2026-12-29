import type { ApplySite } from "./job-url";
import type { documentCheck } from "./jobs";
import type { ApplicationStatus } from "./types";

/** Client-safe shape of a bulk-apply pack, shared by the page, the status API and the server code. */
export const MAX_BULK_JOBS = 20;

export type BulkChoice = "new" | "reuse" | "remove";

/** Only the remaining rows that need a new CV contribute to the estimate. */
export function newCvCost(items: { id: string; usd: number }[], reuse: ReadonlySet<string>) {
  return items.reduce((sum, item) => reuse.has(item.id) ? sum : sum + item.usd, 0);
}

export type BulkItemStatus = "queued" | "running" | "ready" | "failed" | "interrupted";

export interface BulkItem {
  jobId: string;
  title: string;
  company: string | null;
  location: string | null;
  score: number | null;
  scoreEstimated: boolean;
  closingDate: string | null;
  coverLetterRequested: boolean;
  documentCheck: ReturnType<typeof documentCheck>;
  /** Where to apply, or the advert if no separate application link is known. */
  link: string | null;
  applicationStatus: ApplicationStatus | null;
  /** An application was made. A recruiter call or agency contact alone doesn't count. */
  applied: boolean;
  /** A submitted CV, or an earlier application, is already on record and mustn't be replaced from here. */
  submissionRecorded: boolean;
  /** An automatic application the employer has, or may have, received, unless it is already tracked as applied. */
  autoApply: { site: ApplySite; label: string; message: string } | null;
  /** A current writing restriction overrides a previously ready CV, including in an old pack. */
  status: BulkItemStatus | "held";
  error: string | null;
  document: {
    id: string;
    /** Changes with every save, so "Mark as applied" records the version shown. */
    version: string;
    draft: number;
    final: boolean;
    /** Statements with unresolved errors. The CV is held back from quick download until these are fixed. */
    errors: number;
    warnings: number;
    factCheckFailed: boolean;
  } | null;
}

export interface BulkPack {
  id: string;
  createdAt: string;
  /** When this snapshot was read, so a slower response can't replace a newer one. */
  at: string;
  running: boolean;
  /** Why the rest of the batch wasn't attempted, if it stopped early. */
  stopped: string | null;
  items: BulkItem[];
}

/** A CV with no unresolved errors, so it can be downloaded and sent straight from the pack. */
export const readyToSend = (item: BulkItem) => item.status === "ready" && item.document?.errors === 0;

/** Tracked at any later stage, applied or not, so the pack mustn't move it back to applied. */
export const pastPreparing = (status: ApplicationStatus | null) => !!status && status !== "preparing";

export const canRetry = (item: BulkItem) => item.status === "failed" || item.status === "interrupted";

export function packCounts(items: BulkItem[]) {
  const count = (test: (item: BulkItem) => boolean) => items.filter(test).length;
  const ready = count(i => i.status === "ready");
  const sendable = count(readyToSend);
  const retryable = count(canRetry);
  const held = count(i => i.status === "held");
  return {
    total: items.length, ready, sendable, toCheck: ready - sendable + held, retryable, finished: ready + retryable + held,
    applied: count(i => i.applied),
  };
}

/** How long to wait before the next status check. Doubles after each failure in a row, up to 30 seconds. */
export const pollDelay = (failures: number) => Math.min(1200 * 2 ** failures, 30_000);
