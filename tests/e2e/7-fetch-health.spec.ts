import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { RunSummary, SourceSummary } from "../../src/lib/sources";
import { expect, login, test } from "./helpers";

test("fetch health: check partial results, keys and AI failures from Jobs and Overview", async ({ page, baseURL }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const port = Number(process.env.E2E_PORT || 3247);
  expect(baseURL).toBe(`http://127.0.0.1:${port}`);
  await login(page);
  const db = new DatabaseSync(`.data/e2e-${port}/jobs.db`);
  const latest = randomUUID();
  const earlier = randomUUID();
  const source = (source: string, extra: Partial<SourceSummary>): SourceSummary => ({
    source, fetched: 0, added: 0, duplicates: 0, outOfArea: 0, irrelevant: 0, excluded: 0, tooOld: 0, ...extra,
  });
  const healthy: RunSummary = {
    sources: [source("jobapplyni", { fetched: 3, added: 2, duplicates: 1 })],
    added: 2, screened: 2, scored: 1, scoreFailed: 0, scoreErrors: [], keywords: [],
  };
  const issues: RunSummary = {
    ...healthy, cvDiscovery: true, broadDiscovery: true, screenFailed: 2, scoreFailed: 1,
    scoreErrors: ["Monthly AI budget of $10.00 reached. Raise it in Settings to continue."],
    screenErrors: ["private diagnostic"],
    sources: [
      ...healthy.sources,
      source("greenhouse", { fetched: 7, added: 0, outOfArea: 7, failedBoards: 1, warning: "private diagnostic" }),
      source("reed", { skipped: "Missing Reed API key" }),
      source("nics", { error: "private diagnostic" }),
    ],
  };
  const insert = db.prepare("INSERT INTO fetch_runs (id, trigger, started_at, status, summary, error) VALUES (?, 'schedule', ?, ?, ?, ?)");
  try {
    insert.run(earlier, new Date(Date.now() - 3600_000).toISOString(), "error", null, "private diagnostic");
    insert.run(latest, new Date().toISOString(), "ok", JSON.stringify(issues), null);
    const details = page.getByRole("link", { name: "View fetch details" });
    const fetches = page.locator("#fetches");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 930 });
      await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
      await page.goto(width === 390 ? "/jobs" : "/");
      const notice = page.getByRole("status").filter({ has: details });
      await expect(notice).toContainText("1 source missing a key or app ID");
      await expect(notice).toContainText("1 source failed · 1 partial feed · 3 AI failures");
      expect(await page.content()).not.toContain("private diagnostic");
      await page.screenshot({ path: info.outputPath(`fetch-status-${width}.png`), caret: "initial" });
      await details.click();
      await expect(page).toHaveURL(/\/settings\?tab=sources#fetches$/);
      await expect(fetches.getByRole("heading", { name: "Recent fetches" })).toBeInViewport();
      await expect(fetches).toContainText("Needs attention");
      await expect(fetches).toContainText("JobApplyNI: 3 found, 2 new, 1 already seen");
      await expect(fetches).toContainText("1 company board unavailable");
      await expect(fetches).toContainText("2 screenings failed · 1 assessment failed");
      await expect(fetches).toContainText("Monthly budget reached");
      await expect(fetches).toContainText("This fetch didn’t finish.");
      expect(await page.content()).not.toContain("private diagnostic");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`fetch-details-${width}.png`), caret: "initial" });
      if (width === 390) {
        await fetches.getByRole("link", { name: "Add the Reed API key" }).click();
        await expect(page.locator("#board-keys")).toBeInViewport();
      } else {
        await fetches.getByRole("link", { name: "Review spending" }).click();
        await expect(page.locator("#spend")).toBeInViewport();
      }
    }
    db.prepare("UPDATE fetch_runs SET summary = ? WHERE id = ?").run(JSON.stringify(healthy), latest);
    await page.goto("/jobs");
    await expect(details).toHaveCount(0);
    await page.goto("/settings?tab=sources#fetches");
    await expect(fetches).toContainText("Complete");
  } finally {
    db.prepare("DELETE FROM fetch_runs WHERE id IN (?, ?)").run(latest, earlier);
    db.close();
  }
});
