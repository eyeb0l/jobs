"use server";

import { revalidatePath } from "next/cache";
import { changeFollowUp, type FollowUpResult } from "@/lib/applications";
import { requireAuth } from "@/lib/auth";

export async function followUpAction(_: FollowUpResult | null, fd: FormData): Promise<FollowUpResult> {
  await requireAuth();
  const kind = fd.get("kind");
  const jobId = String(fd.get("jobId") ?? "");
  const revision = String(fd.get("revision") ?? "");
  let result: FollowUpResult;
  if (kind === "undo") result = changeFollowUp({ kind, token: String(fd.get("token") ?? "") });
  else if (kind === "complete") result = changeFollowUp({ kind, jobId, revision });
  else if (kind === "reschedule") result = changeFollowUp({ kind, jobId, revision, day: String(fd.get("day") ?? "") });
  else return { message: "Unknown follow-up action.", error: true };
  if (!result.error) revalidatePath("/", "layout");
  return result;
}
