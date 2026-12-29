import { test as base, expect, type BrowserContext, type ConsoleMessage, type Page, type Request } from "@playwright/test";
import fs from "node:fs";

export const PASSPHRASE = "correct horse battery staple";

function expectedCancellation(request: Request) {
  const method = request.method();
  const headers = request.headers();
  if (method === "GET") {
    if (request.isNavigationRequest()) return "navigation or download";
    if (headers["next-router-prefetch"] || /prefetch/.test(headers["sec-purpose"] || headers.purpose)) return "prefetch";
  }
  // Next can stop reading the tail of a component stream after navigation or a server action.
  // An HTTP 200 alone does not establish success. Each flow checks its own result in the UI.
  const response = request.existingResponse();
  if (response?.status() !== 200 || !response.headers()["content-type"]?.startsWith("text/x-component")) return;
  if (method === "GET") {
    if (headers.rsc === "1") return "component navigation";
    // Chromium can omit the original prefetch headers on the redirects after sign-out.
    for (let from = request.redirectedFrom(); from; from = from.redirectedFrom()) {
      if (from.method() !== "GET" || new URL(from.url()).origin !== new URL(request.url()).origin) break;
      const original = from.headers();
      if (original.rsc === "1" && original["next-router-prefetch"] === "1") return "prefetch";
    }
  }
  if (method === "POST" && headers["next-action"]) {
    if (response.headers()["x-action-redirect"]) return "redirected action";
    if (response.headers()["x-action-revalidated"]) return "revalidated action";
    // A validation result can be read without redirecting or revalidating.
    return "action result";
  }
}

export function watch(context: BrowserContext, ignoreConsole?: (message: ConsoleMessage) => boolean) {
  const errors: string[] = [];
  const pending = new Set<Request>();
  const cancellations: string[] = [];
  context.on("weberror", event => errors.push(`pageerror: ${event.error().message}`));
  context.on("console", m => {
    if (m.type() === "error" && !ignoreConsole?.(m)) errors.push(`console: ${m.text()}`);
  });
  // Chromium does not always emit requestfailed when navigation cancels a write.
  context.on("request", r => {
    if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) pending.add(r);
  });
  context.on("requestfailed", r => {
    pending.delete(r);
    const failure = r.failure()?.errorText ?? "";
    const message = `requestfailed: ${r.method()} ${r.resourceType()} ${r.url()} ${failure}`;
    const reason = failure === "net::ERR_ABORTED" && expectedCancellation(r);
    if (!reason) errors.push(message);
    else cancellations.push(`${reason}: ${message}`);
  });
  context.on("response", r => {
    pending.delete(r.request());
    if (r.status() >= 500) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  function report() {
    for (const r of pending) errors.push(`unanswered: ${r.method()} ${r.resourceType()} ${r.url()}`);
    pending.clear();
    return { errors, cancellations };
  }
  return { errors, cancellations, report };
}

export const test = base.extend<{ health: void }>({
  health: [
    async ({ context }, use, testInfo) => {
      // Playwright's injected scripts are blocked inside the script-free preview iframe.
      const health = watch(context, m => m.text().includes("Blocked script execution in 'about:srcdoc'"));
      await use();
      fs.writeFileSync(testInfo.outputPath("browser-health.json"), JSON.stringify(health.report(), null, 2));
      expect(health.errors, "browser console/network errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

// Worker-local and in memory only. Each test still starts with a fresh,
// unauthenticated context until it explicitly calls login().
let session: Awaited<ReturnType<BrowserContext["cookies"]>>[number] | undefined;

// For tests that navigate to their own destination or use page.request.
export async function login(page: Page) {
  if (process.env.E2E_BASE_URL) return signIn(page);
  if (session) return page.context().addCookies([session]);
  await signIn(page);
  session = (await page.context().cookies(page.url())).find(cookie => cookie.name === "jobs_session");
  expect(session).toBeDefined();
}

// Always exercise the form and land on the overview with a separate session.
export async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

export async function shot(page: Page, name: string, project: string) {
  const dir = process.env.E2E_ARTIFACT_DIR || "test-results";
  fs.mkdirSync(`${dir}/screens`, { recursive: true });
  // Playwright's default hides carets with inline styles, which can race React hydration.
  await page.screenshot({ path: `${dir}/screens/${project}-${name}.png`, fullPage: true, caret: "initial" });
}
