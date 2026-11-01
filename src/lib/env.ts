import os from "node:os";
import path from "node:path";

/** Directory holding the SQLite database. Created with 0700 permissions. */
export function dataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.JOBS_DATA_DIR || path.join(os.homedir(), ".local/share/jobs"));
}

/**
 * The 256-bit data-encryption key. Keep it outside the data directory in production
 * (JOBS_KEY_FILE) so that a copy of the database alone cannot be decrypted.
 */
export function keyFile(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.JOBS_KEY_FILE || path.join(dataDir(), "master.key"));
}

export const isMockAI = () => process.env.JOBS_AI_PROVIDER === "mock";
export const secureCookies = () => process.env.JOBS_SECURE_COOKIES === "1";
