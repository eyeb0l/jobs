import type { ApplicationStatus } from "./types";

/** Client-safe shape of a bulk-apply pack, shared by the page, the status API and the server code. */
export const MAX_BULK_JOBS = 20;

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
  /** Where to apply, or the advert if no separate application link is known. */
  link: string | null;
  applicationStatus: ApplicationStatus | null;
  status: BulkItemStatus;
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

export const hasApplied = (status: ApplicationStatus | null) => !!status && status !== "preparing";

export const canRetry = (item: BulkItem) => item.status === "failed" || item.status === "interrupted";

export function packCounts(items: BulkItem[]) {
  const count = (test: (item: BulkItem) => boolean) => items.filter(test).length;
  const ready = count(i => i.status === "ready");
  const sendable = count(readyToSend);
  const retryable = count(canRetry);
  return {
    total: items.length, ready, sendable, toCheck: ready - sendable, retryable, finished: ready + retryable,
    applied: count(i => hasApplied(i.applicationStatus)),
  };
}
