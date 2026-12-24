"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { ActionResult } from "@/components/forms";
import { requireAuth } from "@/lib/auth";
import { createBulkBatch, markPackApplied, retryBulkBatch, runBulkQueue } from "@/lib/bulk-apply";

/** Start once the response has gone out. Not awaited, so a long batch can't hold up a server shutdown: the next start marks it interrupted. */
function startQueue() {
  after(() => {
    runBulkQueue().catch(err => console.error("[bulk-apply]", err));
  });
}

const failure = (err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : "Something went wrong. Try again." });

export async function startBulkApplyAction(jobIds: string[], reuseExisting: boolean) {
  await requireAuth();
  if (!Array.isArray(jobIds) || !jobIds.every(id => typeof id === "string")) return { ok: false as const, message: "Invalid selection." };
  try {
    const id = createBulkBatch(jobIds, reuseExisting === true);
    startQueue();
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
    markPackApplied(String(fd.get("batch")), String(fd.get("job")), String(fd.get("version")));
  } catch (err) {
    return { ...failure(err), at: Date.now() };
  }
  revalidatePath("/", "layout");
  return null;
}
