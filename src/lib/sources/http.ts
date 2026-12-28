export const USER_AGENT = "jobs-personal/0.1 (single-user personal job search tool)";

export async function getJSON<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
    cache: "no-store",
  });
  if (!res.ok) {
    // Fetch history is plaintext. Error bodies can echo API keys and CV queries.
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  }
  try {
    return (await res.json()) as T;
  } catch {
    // JSON syntax errors can also include a snippet of the response.
    throw new Error(`Could not read JSON from ${new URL(url).host}`);
  }
}

export function inferRemote(...texts: (string | null | undefined)[]): "remote" | "hybrid" | "onsite" | "unknown" {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\b(fully remote|remote[- ]first|100% remote|work from home|remote working|remote role|\bremote\b)/.test(t)) return "remote";
  if (/\b(on[- ]site|office[- ]based|in[- ]office)\b/.test(t)) return "onsite";
  return "unknown";
}

export function toISO(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Parse UK-style dd/mm/yyyy dates. */
export function ukDate(v: string | null | undefined): string | null {
  const m = v?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return toISO(v);
  return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))).toISOString();
}
