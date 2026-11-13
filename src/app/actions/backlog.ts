"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/components/forms";
import { requireAuth } from "@/lib/auth";
import { confirmBacklog, quoteBacklog } from "@/lib/matching/backlog";

export async function estimateBacklogAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  let id: string;
  try {
    id = quoteBacklog({ limit: Number(fd.get("limit")), q: String(fd.get("q") ?? ""), includeClosed: fd.get("includeClosed") === "on" }).id;
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not estimate this batch.", at: Date.now() };
  }
  redirect(`/jobs/skipped?batch=${id}`);
}

export async function screenBacklogAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  try {
    const result = await confirmBacklog(String(fd.get("batch")), fd.get("confirmed") === "on");
    revalidatePath("/", "layout");
    return { ok: result.failed === 0, message: `${result.screened} screened, ${result.failed} failed, ${result.unattempted} not attempted.${result.errors.length ? ` ${result.errors.join("; ")}` : ""}`, at: Date.now() };
  } catch (err) {
    revalidatePath("/jobs/skipped");
    return { ok: false, message: err instanceof Error ? err.message : "Screening failed.", at: Date.now() };
  }
}
