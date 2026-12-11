import { test as base, expect, type Page } from "@playwright/test";
import fs from "node:fs";

export const PASSPHRASE = "correct horse battery staple";

/** Records console errors, page errors and failed requests; fails the test if any occur. */
export const test = base.extend<{ health: { errors: string[] } }>({
  health: [
    async ({ page }, use, testInfo) => {
      const errors: string[] = [];
      page.on("console", (m) => {
        // Playwright's own injected scripts are blocked inside the (script-less) sandboxed preview iframe.
        if (m.type() === "error" && !m.text().includes("Blocked script execution in 'about:srcdoc'")) errors.push(`console: ${m.text()}`);
      });
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("requestfailed", (r) => {
        const f = r.failure()?.errorText ?? "";
        if (!f.includes("ERR_ABORTED")) errors.push(`requestfailed: ${r.method()} ${r.url()} ${f}`);
      });
      page.on("response", (r) => {
        if (r.status() >= 500) errors.push(`HTTP ${r.status()}: ${r.url()}`);
      });
      const h = { errors };
      await use(h);
      fs.writeFileSync(testInfo.outputPath("browser-health.json"), JSON.stringify({ errors }, null, 2));
      expect(errors, "browser console/network errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function login(page: Page) {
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
