import { execFileSync } from "node:child_process";
import { expect, login, shot, test } from "./helpers";

function fixture(command: string) {
  execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/adaptive-jobs.ts", command], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_KEY_FILE: "" },
  });
}

test("adaptive fit uses recorded outcomes and can switch back to best fit", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  fixture("seed");
  try {
    await login(page);
    await page.goto("/jobs?q=Research+assistant");
    const results = page.getByRole("link", { name: /Research assistant ·/ });
    await expect(results.first()).toHaveText(/Meadow Press/);
    await page.getByLabel("Sort").selectOption("adaptive");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(results.first()).toHaveText(/Harbour Studio/);
    await page.getByText("View ranking evidence").click();
    await expect(page.getByRole("row", { name: /Employer Harbour Studio/ })).toContainText("10/10 (100%)");
    await shot(page, "adaptive-fit", info.project.name);
    await page.setViewportSize({ width: 393, height: 851 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await shot(page, "adaptive-fit-mobile", info.project.name);
    await page.getByLabel("Sort").selectOption("score");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(results.first()).toHaveText(/Meadow Press/);
    await results.first().click();
    await page.getByLabel("Status", { exact: true }).selectOption("agency_contact");
    await page.getByRole("button", { name: "Track this application" }).click();
    await expect(page.getByText("Marked as agency contact.")).toBeVisible();
    await page.goto("/applications");
    const status = page.getByLabel("Status for Research assistant · Meadow Press", { exact: true });
    const save = page.getByRole("button", { name: "Save status for Research assistant · Meadow Press" });
    await status.selectOption("employer_contact");
    await save.click();
    await expect(page.getByRole("region", { name: /Employer contact/ }).getByRole("link", { name: /Research assistant/ })).toBeVisible();
    await status.focus();
    for (const value of ["screening", "interviewing", "offer", "accepted", "rejected"]) {
      await status.press("ArrowDown");
      await expect(status).toHaveValue(value);
    }
    await save.click();
    await page.getByRole("heading", { name: "Closed", exact: true }).locator("..")
      .getByRole("link", { name: /Research assistant · Meadow Press/ }).click();
    await expect(page.getByText("Status changed", { exact: false }).filter({ hasText: "Rejected" })).toBeVisible();
    for (const stage of ["Screening", "Interviewing", "Offer", "Accepted"]) {
      await expect(page.locator("li", { hasText: `Status changed · ${stage}` })).toHaveCount(0);
    }
    await page.goto("/jobs?sort=adaptive");
    await page.getByText("View ranking evidence").click();
    await expect(page.getByRole("row", { name: /Employer Meadow Press/ })).toContainText("0/11");
  } finally { fixture("clean"); }
});
