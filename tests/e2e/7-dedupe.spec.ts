import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, login, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(...command: string[]) {
  const output = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/duplicates.ts", ...command], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
  });
  return JSON.parse(output.toString()) as Record<string, string>;
}

async function look(page: Page, width: number, scheme: "light" | "dark") {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test("dedupe: review copies, keep the best one and undo", async ({ page, browser, baseURL }, info) => {
  const ids = fixture("seed");
  try {
    const visitor = await browser.newContext({ baseURL });
    const outside = await visitor.newPage();
    await outside.goto("/jobs/duplicates");
    await expect(outside).toHaveURL(/\/login/);
    await visitor.close();

    await login(page);
    await page.goto("/jobs");
    await page.getByRole("link", { name: "Review possible duplicates (3)" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Possible duplicates" })).toBeVisible();
    await expect(page.getByText("3 vacancies with extra copies")).toBeVisible();
    const group = (name: RegExp) => page.getByRole("region", { name });
    const operations = group(/^Operations Analyst/);
    const payroll = group(/^Payroll Officer/);
    await expect(operations.getByTestId("duplicate-copy")).toHaveCount(3);
    await expect(operations.getByTestId("duplicate-copy").first()).toContainText("Best to keep: fit has been assessed");
    await expect(page.locator(`a[href^="/jobs/${ids.derry}"]`)).toHaveCount(0);
    // An application is never dismissed from here.
    await expect(payroll.getByTestId("duplicate-copy").first()).toContainText("Best to keep: you’re tracking this application");
    await expect(payroll.getByTestId("duplicate-copy").first().getByRole("button")).toHaveCount(0);
    await expect(payroll.getByText("In Applications")).toBeVisible();
    await expect(group(/^Regional Learning/)).toContainText("Check the adverts before dismissing one.");
    for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [390, "light"], [390, "dark"]] as const) {
      await look(page, width, scheme);
      await shot(page, `duplicates-${width}-${scheme}`, info.project.name);
    }

    // A job opened from here leads back here.
    await operations.getByRole("link", { name: "Operations Analyst", exact: true }).click();
    const back = page.getByRole("main").getByRole("link", { name: "Possible duplicates", exact: true });
    await expect(back).toHaveAttribute("href", "/jobs/duplicates");
    await expect(page.getByRole("region", { name: "2 other listings look like this vacancy" })).toBeVisible();
    await back.click();
    await expect(page.getByText("3 vacancies with extra copies")).toBeVisible();

    // The page is now out of date: another tab starts tracking one of the extras.
    fixture("track", ids.reed!);
    const extras = operations.getByRole("button", { name: /^Keep the best copy/ });
    await extras.click();
    await expect(page.getByText(/changed elsewhere. Nothing was dismissed/)).toBeVisible();
    expect(fixture("read")).toMatchObject({ [ids.snippet!]: "new", [ids.reed!]: "saved", [ids.assessed!]: "new" });
    await expect(operations.getByTestId("duplicate-copy").first()).toContainText("you’re tracking this application");

    await extras.click();
    await expect(page.getByText(/^Dismissed 2 copies of “Operations Analyst/)).toBeVisible();
    await expect(operations).toHaveCount(0);
    await shot(page, "duplicates-undo-390-dark", info.project.name);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("2 copies restored.")).toBeVisible();
    await expect(operations.getByTestId("duplicate-copy")).toHaveCount(3);
    await extras.click();
    await expect(operations).toHaveCount(0);

    await payroll.getByRole("button", { name: /^Dismiss “Payroll Officer – Permanent/ }).click();
    await expect(payroll).toHaveCount(0);
    await group(/^Regional Learning/).getByRole("button", { name: /from Adzuna/ }).click();
    await expect(page.getByText("No duplicates to review")).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await look(page, 390, "light");
    await shot(page, "duplicates-empty-390", info.project.name);
    expect(fixture("read")).toMatchObject({ [ids.reed!]: "saved", [ids.tracked!]: "saved", [ids.derry!]: "new", [ids.payroll!]: "dismissed", [ids.vague!]: "dismissed" });

    await page.goto("/jobs");
    await expect(page.getByRole("link", { name: /possible duplicates/ })).toHaveCount(0);
    await page.goto("/jobs?view=dismissed&q=Payroll+Officer");
    await expect(page.getByRole("button", { name: /^Restore Payroll Officer/ })).toBeVisible();
  } finally {
    fixture("clean");
  }
});

test("dedupe: a job page lists its other copies and dismisses them safely", async ({ page }, info) => {
  const ids = fixture("seed");
  try {
    await login(page);
    await page.goto(`/jobs/${ids.derry}`);
    await expect(page.getByRole("heading", { level: 1, name: "Operations Analyst" })).toBeVisible();
    await expect(page.getByText(/looks? like this vacancy/)).toHaveCount(0);

    await page.goto(`/jobs/${ids.payroll}`);
    const notice = page.getByRole("region", { name: "Another listing looks like this vacancy" });
    await expect(notice).toContainText("Adzuna · adzuna.co.uk");
    await expect(notice).toContainText("Applied");
    await expect(notice).toContainText("Best to keep: you’re tracking this application");
    for (const [width, scheme] of [[1440, "light"], [390, "dark"]] as const) {
      await look(page, width, scheme);
      await shot(page, `duplicate-notice-${width}-${scheme}`, info.project.name);
    }
    await notice.getByRole("button", { name: "Dismiss this copy" }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(notice).toBeVisible();

    await page.goto(`/jobs/${ids.assessed}`);
    const others = page.getByRole("region", { name: "2 other listings look like this vacancy" });
    await expect(others).toContainText("This looks like the best copy to keep: fit has been assessed.");
    await others.getByRole("button", { name: /from Adzuna/ }).click();
    await expect(page.getByText(/^Dismissed “Operations Analyst - Belfast/)).toBeVisible();
    await page.getByRole("button", { name: /^Dismiss “Operations Analyst” from Reed/ }).click();
    await expect(page.getByText(/looks? like this vacancy/)).toHaveCount(0);
    await look(page, 390, "light");
    const undo = await page.getByRole("button", { name: "Undo" }).boundingBox();
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(title!.y - (undo!.y + undo!.height)).toBeGreaterThan(20);
    await shot(page, "duplicate-notice-done-390", info.project.name);
  } finally {
    fixture("clean");
  }
});

test("dedupe: later pages of the review are reachable, and two tabs can't dismiss both copies", async ({ page, context }, info) => {
  fixture("many");
  try {
    await login(page);
    await page.goto("/jobs/duplicates");
    await expect(page.getByText("1–25 of 26 vacancies with extra copies")).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(25);
    await look(page, 390, "light");
    const pages = page.getByRole("navigation", { name: "Duplicate pages" });
    await pages.scrollIntoViewIfNeeded();
    await pages.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/\/jobs\/duplicates\?page=2$/);
    await expect(page.getByText("26 of 26 vacancies with extra copies")).toBeVisible();
    await expect(page.getByRole("region", { name: "Accounts Officer" })).toBeVisible();
    await expect(pages).toContainText("Page 2 of 2");
    await shot(page, "duplicates-page-2-390", info.project.name);
    await look(page, 1440, "dark");
    await shot(page, "duplicates-page-2-1440-dark", info.project.name);

    // A job opened from here leads back to the same page.
    await page.getByRole("link", { name: "Accounts Officer" }).first().click();
    const back = page.getByRole("main").getByRole("link", { name: "Possible duplicates", exact: true });
    await expect(back).toHaveAttribute("href", "/jobs/duplicates?page=2");
    await back.click();

    // Both tabs show both copies. Each tries to dismiss a different one.
    const other = await context.newPage();
    await other.goto("/jobs/duplicates?page=2");
    await expect(other.getByText("26 of 26 vacancies with extra copies")).toBeVisible();
    await page.getByRole("button", { name: /from Reed/ }).click();
    await expect(page.getByText(/^Dismissed “Accounts Officer/)).toBeVisible();
    // With one page left, the last page number still shows something.
    await expect(page.getByText("25 vacancies with extra copies")).toBeVisible();
    await expect(pages).toHaveCount(0);
    await other.getByRole("button", { name: /from Adzuna/ }).click();
    await expect(other.getByText(/changed elsewhere. Nothing was dismissed/)).toBeVisible();

    // Tracking the dismissed copy doesn't put it back in the lists, so the other one still has to stay.
    for (const tab of [page, other]) await tab.goto("/jobs/duplicates");
    const training = (tab: Page) => tab.getByRole("region", { name: "Training Officer" });
    const remaining = await training(page).getByTestId("duplicate-copy").filter({ hasText: "Adzuna" }).getByRole("link").getAttribute("href");
    const tracked = await training(page).getByTestId("duplicate-copy").filter({ hasText: "Reed" }).getByRole("link").getAttribute("href");
    await training(page).getByRole("button", { name: /from Reed/ }).click();
    await expect(page.getByText(/^Dismissed “Training Officer/)).toBeVisible();
    fixture("track", tracked!.split(/[/?]/)[2]!);
    await training(other).getByRole("button", { name: /from Adzuna/ }).click();
    await expect(other.getByText(/changed elsewhere. Nothing was dismissed/)).toBeVisible();
    await expect(training(other)).toHaveCount(0);
    await other.close();
    await page.goto(remaining!);
    const notice = page.getByRole("region", { name: "Another listing looks like this vacancy" });
    await expect(notice).toContainText("This looks like the best copy to keep: you haven’t dismissed this one.");
    await expect(notice).toContainText("In Applications");
    await expect(notice.getByRole("button")).toHaveCount(0);
    for (const [width, scheme] of [[1440, "dark"], [390, "light"]] as const) {
      await look(page, width, scheme);
      await shot(page, `duplicate-notice-tracked-${width}-${scheme}`, info.project.name);
    }
    await page.goto("/jobs?q=Accounts+Officer");
    await expect(page.getByRole("link", { name: "Accounts Officer" })).toHaveCount(1);
  } finally {
    fixture("clean");
  }
});

test("dedupe: saving recognises other links and reworded copies, but keeps different vacancies", async ({ page }, info) => {
  await login(page);
  try {
    await page.goto("/settings?tab=extension");
    await page.getByLabel("Name this browser").fill("Dedupe check");
    await page.getByRole("button", { name: "Create connection code" }).click();
    const code = await page.getByLabel("Connection code").inputValue();
    const headers = { Authorization: "Bearer " + code.split("#")[1] };
    const text = `Dedupe Test Foods needs a stock controller for its Belfast warehouse. You will count deliveries, resolve shortages with suppliers,
      keep the stock system accurate and prepare the weekly variance report for the site manager. Forklift training is provided and the shifts rotate monthly.`;
    const capture = async (url: string, fields: Record<string, string> = {}, body = text) => {
      const response = await page.request.post("/api/extension/capture", { headers, data: {
        url, text: body, selection: true, fields: { title: "Stock Controller", company: "Dedupe Test Foods", location: "Belfast", ...fields } } });
      expect(response.ok()).toBe(true);
      return await response.json() as { id: string; duplicate: boolean };
    };
    const existing = async (url: string) => (await (await page.request.get("/api/extension/status?url=" + encodeURIComponent(url), { headers })).json()).existing?.id;
    const lever = "https://jobs.lever.co/dedupetest/0b9f2c1e-4d5a-4c3b-9a8e-123456789abc";
    const first = await capture(lever + "/apply?lever-source=LinkedIn");
    expect(first.duplicate).toBe(false);
    expect(await existing(lever)).toBe(first.id);
    expect(await existing(lever + "/apply")).toBe(first.id);
    expect(await existing("https://jobs.lever.co/dedupetest/0b9f2c1e-4d5a-4c3b-9a8e-123456789abd")).toBeUndefined();
    expect(await capture("https://www.reed.co.uk/jobs/stock/51999999", { title: "Stock Controller - Belfast (Permanent, Full Time)", company: "Dedupe Test Foods (NI) Ltd" }))
      .toMatchObject({ id: first.id, duplicate: true });
    expect((await capture("https://www.reed.co.uk/jobs/stock/51999998", { location: "Derry" })).duplicate).toBe(false);

    // Pasting the same advert without its link opens the stored job.
    await page.goto("/jobs/new?method=paste");
    await page.getByLabel("Advert text").fill(`Stock Controller (Hybrid)\nDedupe Test Foods, Belfast\n${text}`);
    await page.getByRole("button", { name: "Add job", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${first.id}\\?existing=1`));
    await expect(page.getByText(/already in your list/)).toBeVisible();
    await shot(page, "duplicate-paste", info.project.name);
  } finally {
    fixture("clean");
  }
});
