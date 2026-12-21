import { expect, login, test } from "./helpers";

test("NI sources: opt in, persist and filter", async ({ page }, info) => {
  const live = process.env.E2E_NI_LIVE === "1";
  if (live && process.env.E2E_BASE_URL) throw new Error("Use the managed mock server for live NI sources.");
  await login(page);
  await page.goto("/settings?tab=sources");
  const labels = ["JobApplyNI", "Northern Ireland Civil Service", "HSCNI Jobs"];
  const boxes = labels.map((name) => page.getByRole("checkbox", { name: new RegExp("^" + name) }));
  const save = async () => {
    await page.getByRole("button", { name: "Save sources" }).click();
    await expect(page.getByText("Sources saved.")).toBeVisible();
    await page.reload();
  };

  for (const box of boxes) {
    await expect(box).not.toBeChecked();
    await box.check();
  }
  if (live) {
    await page.getByLabel("Search keywords", { exact: true }).fill("officer");
    await page.getByLabel(/Include remote jobs/).uncheck();
  }
  await save();
  for (const box of boxes) await expect(box).toBeChecked();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("#ni")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator("#ni").screenshot({ path: info.outputPath(`ni-${width}.png`) });
  }

  await page.goto("/jobs");
  const filter = page.getByRole("combobox", { name: "Source", exact: true });
  for (const label of labels) await filter.selectOption({ label });
  if (live) {
    await page.getByRole("button", { name: "Fetch new jobs" }).click();
    await expect(page.getByText(/new jobs? added/)).toBeVisible({ timeout: 60_000 });
    await page.goto("/settings?tab=sources");
    const summary = page.locator("#fetches");
    console.log(await summary.innerText());
    for (const name of labels) await expect(summary).toContainText(new RegExp(name + ": \\d+ found"));
    await summary.screenshot({ path: info.outputPath("ni-live.png") });
    if (/JobApplyNI: \d+ found, [1-9]/.test(await summary.innerText())) {
      await page.goto("/jobs");
      await filter.selectOption("jobapplyni");
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page).toHaveURL(/source=jobapplyni/);
      const row = page.getByRole("listitem").filter({ hasText: "JobApplyNI ·" }).first();
      await row.getByRole("link").first().click();
      await expect(page.getByRole("link", { name: "View advert" })).toHaveAttribute("href", /^https:\/\/www\.jobapplyni\.com\/Vacancy\/VacancyDetail\?Id=\d+$/);
    }
  }

  await page.goto("/settings?tab=sources");
  for (const box of boxes) await box.uncheck();
  await save();
  for (const box of boxes) await expect(box).not.toBeChecked();
});
