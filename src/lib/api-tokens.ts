import "server-only";
import { newId, randomToken, sha256 } from "./crypto";
import { all, get, now, run } from "./db";

/**
 * Bearer tokens for the browser extension. Each connected browser gets its own token, which is
 * shown once and stored only as a SHA-256 hash. A token can only call the /api/extension/* import
 * endpoints. It is not a session, so it can't read your profile, CV or documents.
 */
export const TOKEN_PREFIX = "jobs_ext_";

export interface ApiToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export function createApiToken(name: string): { id: string; token: string } {
  const id = newId();
  const token = TOKEN_PREFIX + randomToken(32);
  run("INSERT INTO api_tokens (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)", id, name.slice(0, 80), sha256(token), now());
  return { id, token };
}

export function listApiTokens(): ApiToken[] {
  return all<{ id: string; name: string; created_at: string; last_used_at: string | null }>(
    "SELECT id, name, created_at, last_used_at FROM api_tokens ORDER BY created_at DESC",
  ).map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}

export function revokeApiToken(id: string) {
  run("DELETE FROM api_tokens WHERE id = ?", id);
}

/** Returns the token's record if the request carries a valid `Authorization: Bearer` token. */
export function tokenFromRequest(req: Request): ApiToken | null {
  const m = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
  if (!m || !m[1]!.startsWith(TOKEN_PREFIX) || m[1]!.length > 200) return null;
  const hash = sha256(m[1]!);
  const row = get<{ id: string; name: string; created_at: string; last_used_at: string | null }>(
    "SELECT id, name, created_at, last_used_at FROM api_tokens WHERE token_hash = ?",
    hash,
  );
  if (!row) return null;
  // Touch at most every 10 minutes.
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 600_000) run("UPDATE api_tokens SET last_used_at = ? WHERE id = ?", now(), row.id);
  return { id: row.id, name: row.name, createdAt: row.created_at, lastUsedAt: row.last_used_at };
}
