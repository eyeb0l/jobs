import { PASSPHRASE, expect, test } from "./helpers";

// Opt-in (E2E_LIVE=1): hits real public job sources and a real job page. Still uses the mock AI.
test.describe.configure({ mode: "serial" });

test("live: fetch from public sources and import a job URL", async ({ page }) => {
  test.setTimeout(300_000);
  // Warm up the dev server (first compile triggers reloads that clear inputs).
  await page.goto("/setup");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await page.goto("/profile?tab=preferences");
  await page.getByLabel("Roles you're targeting").fill("Software Engineer\nBackend Engineer");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto("/settings?tab=sources");
  await page.getByLabel("Greenhouse", { exact: true }).check();
  await page.getByLabel("Greenhouse boards").fill(process.env.E2E_LIVE_GREENHOUSE ?? "monzo");
  await page.getByRole("button", { name: "Save sources" }).click();
  await expect(page.getByText("Sources saved.")).toBeVisible();

  await page.goto("/jobs");
  await page.getByRole("button", { name: "Fetch new jobs" }).click();
  await expect(page.getByText(/new jobs? added/)).toBeVisible({ timeout: 180_000 });
  await page.goto("/settings?tab=sources");
  console.log(await page.locator("section", { has: page.getByRole("heading", { name: "Recent fetches" }) }).innerText());
  await page.goto("/jobs?view=all");
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: test.info().outputPath("live-jobs.png"), fullPage: true });

  await page.goto("/jobs/new?method=link");
  await page.getByLabel("Link to the job advert").fill(process.env.E2E_LIVE_URL ?? "https://job-boards.greenhouse.io/monzo/jobs/7343996");
  await page.getByRole("button", { name: "Import job" }).click();
  await expect(page).toHaveURL(/\/jobs\/(?!new)[\w-]+\?added=1/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/back to jobs/i);
  console.log("Imported:", await page.getByRole("heading", { level: 1 }).innerText());
});
