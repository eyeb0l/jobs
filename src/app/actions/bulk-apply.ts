"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { ActionResult } from "@/components/forms";
import { requireAuth } from "@/lib/auth";
import type { BulkChoice } from "@/lib/bulk-pack";
import { reviewBulkBatch } from "@/lib/bulk-review";
import { bulkBlocker, createBulkBatch, markPackApplied, retryBulkBatch, runBulkQueue } from "@/lib/bulk-apply";

/** Start once the response has gone out. Not awaited, so a long batch can't hold up a server shutdown: the next start marks it interrupted. */
function startQueue() {
  after(() => {
    runBulkQueue().catch(err => console.error("[bulk-apply]", err));
  });
}

const failure = (err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : "Something went wrong. Try again." });

export async function reviewBulkApplyAction(jobIds: string[]) {
  await requireAuth();
  try {
    return { ok: true as const, review: { ...reviewBulkBatch(jobIds), blocker: bulkBlocker() } };
  } catch (err) {
    return failure(err);
  }
}

export async function startBulkApplyAction(token: string, choices: BulkChoice[]) {
  await requireAuth();
  try {
    const id = createBulkBatch(token, choices);
    if (choices.includes("new")) startQueue();
    return { ok: true as const, id };
  } catch (err) {
    return failure(err);
  }
}

export async function retryBulkApplyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const batch = String(fd.get("batch"));
  const job = fd.get("job");
  try {
    if (retryBulkBatch(batch, job === null ? null : String(job))) startQueue();
  } catch (err) {
    return { ...failure(err), at: Date.now() };
  }
  revalidatePath(`/jobs/bulk/${batch}`);
  return null;
}

export async function markBulkAppliedAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  try {
    markPackApplied(String(fd.get("batch")), String(fd.get("job")), {
      id: String(fd.get("document")), version: String(fd.get("version")),
    });
  } catch (err) {
    return { ...failure(err), at: Date.now() };
  }
  revalidatePath("/", "layout");
  return null;
}
