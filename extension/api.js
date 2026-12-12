// Connection settings and calls to the Jobs app. The connection code is "<app address>#<token>".

export const TOKEN_PREFIX = "jobs_ext_";

export async function loadConnection() {
  const { connection } = await chrome.storage.local.get("connection");
  return connection && connection.baseUrl && connection.token ? connection : null;
}

// Each board requires both a local Start and an optional origin grant.
export const boards = [
  { site: "NIJobs", run: "niJobsRun", origin: "https://www.nijobs.com", start: "ni-start" },
  { site: "NIJobFinder", run: "niJobFinderRun", origin: "https://www.nijobfinder.co.uk", start: "finder-start" },
];
export const access = board => ({ origins: [board.origin + "/*"] });
export const runKeys = boards.map(board => board.run);
export async function activeBoards() {
  const local = await chrome.storage.local.get(runKeys);
  const active = [];
  for (const board of boards) {
    if (local[board.run] && await chrome.permissions.contains(access(board))) active.push({ ...board, key: local[board.run] });
  }
  return active;
}

// A new connection never inherits permission to run unattended checks.
export const saveConnection = (connection) => chrome.storage.local.set({ connection, niJobsRun: null, niJobFinderRun: null });
export const clearConnection = () => chrome.storage.local.remove(["connection", ...runKeys]);

export function parseCode(code) {
  const s = (code || "").trim();
  const i = s.lastIndexOf("#");
  if (i < 0) return null;
  const token = s.slice(i + 1).trim();
  let url;
  try {
    url = new URL(s.slice(0, i));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !token.startsWith(TOKEN_PREFIX)) return null;
  return { baseUrl: url.origin, token };
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Calls the app. Throws ApiError with status 0 when it can't be reached. */
export async function call(connection, path, init = {}) {
  let res;
  try {
    res = await fetch(connection.baseUrl + path, {
      ...init,
      credentials: "omit",
      headers: { Authorization: `Bearer ${connection.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch {
    throw new ApiError(`Can't reach Jobs at ${connection.baseUrl}. Check this device is on your tailnet and the app is running.`, 0);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON (e.g. 403 from the Tailscale identity check)
  }
  if (res.status === 403 && !body) throw new ApiError("Jobs refused the connection. Sign in to Tailscale as the app's owner on this device.", 403);
  if (!res.ok || !body?.ok) throw new ApiError(body?.error || `Jobs returned HTTP ${res.status}.`, res.status);
  return body;
}
