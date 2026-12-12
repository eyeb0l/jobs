import "server-only";
import { newId, randomToken, sha256 } from "./crypto";
import { all, get, now, run } from "./db";

/**
 * Bearer tokens for the browser extension. Each connected browser gets its own token, which is
 * shown once and stored only as a SHA-256 hash. Every token can call the /api/extension/* import
 * endpoints. Only a token with form filling turned on can also call /api/extension/autofill, which
 * returns your contact details and answers written from your CV. A separate opt-in selects one
 * such browser to collect only the generated files for its current automatic application.
 */
export const TOKEN_PREFIX = "jobs_ext_";

export interface ApiToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** May fill application forms (reads contact details and writes answers from the CV). */
  autofill: boolean;
}

interface TokenRow {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  autofill: number;
}

const toToken = (r: TokenRow): ApiToken => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at, autofill: !!r.autofill });

export function createApiToken(name: string, opts: { autofill?: boolean } = {}): { id: string; token: string } {
  const id = newId();
  const token = TOKEN_PREFIX + randomToken(32);
  run("INSERT INTO api_tokens (id, name, token_hash, created_at, autofill) VALUES (?, ?, ?, ?, ?)", id, name.slice(0, 80), sha256(token), now(), opts.autofill ? 1 : 0);
  return { id, token };
}

export function listApiTokens(): ApiToken[] {
  return all<TokenRow>("SELECT id, name, created_at, last_used_at, autofill FROM api_tokens ORDER BY created_at DESC").map(toToken);
}

export function revokeApiToken(id: string) {
  run("DELETE FROM api_tokens WHERE id = ?", id);
}

export function setTokenAutofill(id: string, on: boolean) {
  run("UPDATE api_tokens SET autofill = ? WHERE id = ?", on ? 1 : 0, id);
}

/** Returns the token's record if the request carries a valid `Authorization: Bearer` token. */
export function tokenFromRequest(req: Request): ApiToken | null {
  const m = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
  if (!m || !m[1]!.startsWith(TOKEN_PREFIX) || m[1]!.length > 200) return null;
  const hash = sha256(m[1]!);
  const row = get<TokenRow>("SELECT id, name, created_at, last_used_at, autofill FROM api_tokens WHERE token_hash = ?", hash);
  if (!row) return null;
  // Touch at most every 10 minutes.
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 600_000) run("UPDATE api_tokens SET last_used_at = ? WHERE id = ?", now(), row.id);
  return toToken(row);
}
