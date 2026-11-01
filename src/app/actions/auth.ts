"use server";

import { redirect } from "next/navigation";
import {
  MIN_PASSPHRASE,
  checkPassphrase,
  clearLoginFailures,
  createSession,
  destroyAllSessions,
  destroySession,
  isSetUp,
  loginThrottled,
  recordLoginFailure,
  requireAuth,
  setPassphrase,
} from "@/lib/auth";
import type { ActionResult } from "@/components/forms";

export async function setupAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (isSetUp()) redirect("/login");
  const pass = String(fd.get("passphrase") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (pass.length < MIN_PASSPHRASE) return { ok: false, message: `Use at least ${MIN_PASSPHRASE} characters.`, at: Date.now() };
  if (pass !== confirm) return { ok: false, message: "The passphrases don't match.", at: Date.now() };
  setPassphrase(pass);
  await createSession();
  redirect("/profile?welcome=1");
}

export async function loginAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!isSetUp()) redirect("/setup");
  const wait = loginThrottled();
  if (wait) return { ok: false, message: `Too many attempts. Try again in ${wait} seconds.`, at: Date.now() };
  const pass = String(fd.get("passphrase") ?? "");
  if (!checkPassphrase(pass)) {
    recordLoginFailure();
    await new Promise((r) => setTimeout(r, 400));
    return { ok: false, message: "That passphrase isn't right.", at: Date.now() };
  }
  clearLoginFailures();
  await createSession();
  redirect("/");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function changePassphraseAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  if (!checkPassphrase(current)) return { ok: false, message: "Current passphrase is incorrect.", at: Date.now() };
  if (next.length < MIN_PASSPHRASE) return { ok: false, message: `Use at least ${MIN_PASSPHRASE} characters.`, at: Date.now() };
  if (next !== String(fd.get("confirm") ?? "")) return { ok: false, message: "New passphrases don't match.", at: Date.now() };
  setPassphrase(next);
  destroyAllSessions();
  await createSession();
  return { ok: true, message: "Passphrase changed. Other devices have been signed out.", at: Date.now() };
}
