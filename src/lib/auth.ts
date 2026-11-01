import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hashPassphrase, randomToken, sha256, verifyPassphrase } from "./crypto";
import { get, now, run } from "./db";
import { secureCookies } from "./env";

export const SESSION_COOKIE = "jobs_session";
const SESSION_DAYS = 30;
export const MIN_PASSPHRASE = 10;

export function isSetUp(): boolean {
  return !!get("SELECT 1 AS x FROM auth WHERE id = 1");
}

export function setPassphrase(passphrase: string) {
  const hash = hashPassphrase(passphrase);
  const ts = now();
  run(
    `INSERT INTO auth (id, passphrase_hash, created_at, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET passphrase_hash = excluded.passphrase_hash, updated_at = excluded.updated_at`,
    hash,
    ts,
    ts,
  );
}

export function checkPassphrase(passphrase: string): boolean {
  const row = get<{ passphrase_hash: string }>("SELECT passphrase_hash FROM auth WHERE id = 1");
  return !!row && verifyPassphrase(passphrase, row.passphrase_hash);
}

// Simple in-process throttle against passphrase guessing.
const g = globalThis as unknown as { __jobsLoginFailures?: { count: number; until: number } };
export function loginThrottled(): number {
  const s = g.__jobsLoginFailures;
  return s && s.until > Date.now() ? Math.ceil((s.until - Date.now()) / 1000) : 0;
}
export function recordLoginFailure() {
  const s = (g.__jobsLoginFailures ??= { count: 0, until: 0 });
  s.count += 1;
  if (s.count >= 5) s.until = Date.now() + Math.min(15 * 60_000, 2 ** (s.count - 5) * 30_000);
}
export function clearLoginFailures() {
  g.__jobsLoginFailures = { count: 0, until: 0 };
}

export async function createSession() {
  const token = randomToken();
  const ts = new Date();
  const expires = new Date(ts.getTime() + SESSION_DAYS * 86400_000);
  const ua = (await headers()).get("user-agent")?.slice(0, 200) ?? null;
  run(
    "INSERT INTO sessions (token_hash, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?)",
    sha256(token),
    ts.toISOString(),
    expires.toISOString(),
    ts.toISOString(),
    ua,
  );
  run("DELETE FROM sessions WHERE expires_at < ?", ts.toISOString());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) run("DELETE FROM sessions WHERE token_hash = ?", sha256(token));
  jar.delete(SESSION_COOKIE);
}

export function destroyAllSessions() {
  run("DELETE FROM sessions");
}

export async function hasValidSession(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const row = get<{ expires_at: string; last_seen_at: string }>(
    "SELECT expires_at, last_seen_at FROM sessions WHERE token_hash = ?",
    sha256(token),
  );
  if (!row || row.expires_at < now()) return false;
  // Touch at most every 10 minutes.
  if (Date.now() - Date.parse(row.last_seen_at) > 600_000) {
    run("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?", now(), sha256(token));
  }
  return true;
}

/** Call at the top of every protected page, server action and route handler. */
export async function requireAuth() {
  if (!(await hasValidSession())) redirect(isSetUp() ? "/login" : "/setup");
}

/** For route handlers: returns a 401 response instead of redirecting. */
export async function authOr401(): Promise<Response | null> {
  return (await hasValidSession()) ? null : new Response("Unauthorised", { status: 401 });
}
