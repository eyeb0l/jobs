"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/forms";
import { requireAuth } from "@/lib/auth";
import { checkSavedSearches, removeSearch, saveSearch } from "@/lib/saved-searches";

export async function savedSearchAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const removing = fd.has("remove");
  const replace = fd.has("replace") ? String(fd.get("replace")) : undefined;
  const href = String(fd.get("current") ?? fd.get("href") ?? "");
  const error = removing ? removeSearch(String(fd.get("remove"))) : saveSearch(String(fd.get("name") ?? ""), href, replace);
  // Refreshing the list after a stale edit would unmount the editor and discard its error and draft.
  if (error) return { ok: false, message: error };
  revalidatePath("/jobs");
  return { ok: true, message: removing ? "Search removed." : replace ? "Search updated." : "Search saved." };
}

export async function checkSavedSearchesAction() {
  await requireAuth();
  return checkSavedSearches();
}
