import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { keyFile } from "./env";

const g = globalThis as unknown as { __jobsKey?: Buffer };

function loadKey(): Buffer {
  if (g.__jobsKey) return g.__jobsKey;
  const file = keyFile();
  let key: Buffer;
  if (fs.existsSync(/*turbopackIgnore: true*/ file)) {
    const stat = fs.statSync(/*turbopackIgnore: true*/ file);
    if ((stat.mode & 0o077) !== 0) fs.chmodSync(/*turbopackIgnore: true*/ file, 0o600);
    key = Buffer.from(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8").trim(), "base64");
    if (key.length !== 32) throw new Error(`Encryption key at ${file} is not 32 bytes`);
  } else {
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true, mode: 0o700 });
    key = randomBytes(32);
    // wx: never overwrite an existing key (would make all data unreadable).
    fs.writeFileSync(/*turbopackIgnore: true*/ file, key.toString("base64") + "\n", { mode: 0o600, flag: "wx" });
  }
  g.__jobsKey = key;
  return key;
}

/** AES-256-GCM. `context` is bound as associated data so values can't be swapped between fields. */
export function seal(plaintext: string | Buffer, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", loadKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, "utf8");
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function openBuffer(sealed: string, context: string): Buffer {
  const [v, iv, tag, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || ct === undefined) throw new Error("Unrecognised ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", loadKey(), Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]);
}

export const open = (sealed: string, context: string) => openBuffer(sealed, context).toString("utf8");
export const sealJSON = (value: unknown, context: string) => seal(JSON.stringify(value), context);
export function openJSON<T>(sealed: string | null | undefined, context: string): T | null {
  if (!sealed) return null;
  return JSON.parse(open(sealed, context)) as T;
}

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassphrase(passphrase: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(passphrase.normalize("NFKC"), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassphrase(passphrase: string, stored: string): boolean {
  const [alg, N, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = scryptSync(passphrase.normalize("NFKC"), Buffer.from(salt, "base64url"), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(actual, expected);
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const newId = () => randomBytes(9).toString("base64url");
