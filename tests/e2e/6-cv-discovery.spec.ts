import { execFileSync } from "node:child_process";
import { expect, login, test } from "./helpers";

function fixture(command: string, previous = "") {
  return execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/cv-discovery.ts", command, previous], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
    encoding: "utf8",
  }).trim();
}

test("CV discovery ranks unfamiliar titles, explains evidence and only searches approved skills", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const previous = fixture("seed");
  try {
    await login(page);
    await page.goto("/jobs?q=Kestrel");
    const results = page.getByRole("listitem").filter({ hasText: "Kestrel House" });
    const order = page.getByRole("combobox", { name: "Sort" });
    await expect(results.first()).toContainText("Data Analyst");
    await order.selectOption("cv");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(results.first()).toContainText("Service Improvement Officer");
    await expect(results.first()).toContainText("Power BI");
    const screens = async (name: string) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 950 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const focus = name === "sources" ? page.getByRole("group", { name: /Skills to send/ })
          : name === "evidence" ? page.locator("details[open]").filter({ hasText: "What matches your CV" })
          : results.first();
        await focus.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.screenshot({ path: info.outputPath(`cv-${name}-${width}.png`) });
      }
    };
    await expect(results.first()).toContainText("Estimated fit 11");
    await expect(results.first().getByTitle("CV overlap")).toContainText("54");
    await screens("results");
    await results.first().getByRole("link").click();
    await page.getByText(/What matches your CV/).click();
    await expect(page.getByRole("row", { name: /monthly KPI pack.*Experience/i })).toBeVisible();
    await screens("evidence");
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(order).toHaveValue("cv");
    await page.getByRole("link", { name: "Use CV discovery for new jobs" }).click();
    const toggle = page.getByRole("checkbox", { name: /Discover jobs by CV/ });
    await expect(toggle).not.toBeChecked();
    const keywords = page.getByLabel("Search keywords", { exact: true });
    await keywords.fill("Original term");
    await toggle.check();
    await expect(page.getByText(/No skills selected/)).toBeVisible();
    for (const name of ["Python", "Power BI"]) await page.getByRole("checkbox", { name, exact: true }).check();
    const save = async () => {
      await page.getByRole("button", { name: "Save sources" }).click();
      await expect(page.getByText("Sources saved.")).toBeVisible();
      await page.reload();
    };
    await save();
    await expect(toggle).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Power BI", exact: true })).toBeChecked();
    expect(JSON.parse(fixture("terms"))).toEqual(["Python", "Power BI"]);
    await screens("sources");
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "New CV matches" })).toBeVisible();
    await page.goto("/jobs?q=Kestrel");
    await expect(order).toHaveValue("cv");
    await expect(results.first()).toContainText("Service Improvement Officer");
    await order.selectOption("score");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(results.first()).toContainText("Data Analyst");
    await page.goto("/settings?tab=sources");
    await toggle.uncheck();
    await expect(keywords).toHaveValue("Original term");
    await save();
    expect(JSON.parse(fixture("terms"))).toEqual(["Original term"]);
  } finally {
    fixture("clean", previous);
  }
});

test("transferable skills need review before matching, and a second choice before board searches", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const previous = fixture("seed");
  try {
    await login(page);
    const phrase = "management information reporting";
    const review = page.locator("#transferable");
    const approval = review.getByRole("checkbox", { name: new RegExp(phrase) });
    const row = page.getByRole("listitem").filter({ hasText: "Insight Coordinator" });
    const results = "/jobs?q=Kestrel&sort=cv";
    await page.goto(results);
    await page.getByRole("link", { name: "Find transferable skills" }).click();
    const consent = review.getByRole("checkbox", { name: /Send my CV/ });
    await expect(consent).not.toBeChecked();
    await expect(review).toContainText("Estimated cost US $0.0000");
    await consent.check();
    await review.getByRole("button", { name: "Suggest phrases" }).click();
    await expect(approval).toBeVisible();
    await expect(approval).not.toBeChecked();
    await expect(review).toContainText("Built weekly Power BI dashboards");
    await page.goto(results);
    await expect(row).toContainText("No shared terms");
    await page.goto("/settings?tab=sources#transferable");
    await approval.check();
    const save = review.getByRole("button", { name: "Save transferable skills" });
    await save.click();
    await expect(review.getByText("Transferable skills saved.")).toBeVisible();
    await page.reload();
    await expect(approval).toBeChecked();
    const capture = async (selector: string, name: string) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 950 });
        await page.locator(selector).evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`cv-transfer-${name}-${width}.png`) });
      }
    };
    await capture("#transferable", "review");
    await page.getByRole("checkbox", { name: /Discover jobs by CV/ }).check();
    const board = page.getByRole("group", { name: /Skills to send/ }).getByRole("checkbox", { name: new RegExp(phrase) });
    await expect(board).not.toBeChecked();
    await board.check();
    await page.getByRole("button", { name: "Save sources" }).click();
    await expect(page.getByText("Sources saved.")).toBeVisible();
    expect(JSON.parse(fixture("terms"))).toEqual([phrase]);
    await page.goto(results);
    await expect(row).toContainText("Transferable · " + phrase);
    await row.getByRole("link").click();
    await page.getByText(/What matches your CV/).click();
    await expect(page.getByRole("row", { name: /Power BI dashboards.*Transferable skill.*management information reporting/i })).toBeVisible();
    await capture("details[open]:has-text('What matches your CV')", "evidence");
    await page.goto("/settings?tab=sources#transferable");
    await approval.uncheck();
    await save.click();
    await expect(review.getByText("Transferable skills saved.")).toBeVisible();
    await expect(board).toHaveCount(0);
    expect(JSON.parse(fixture("terms"))).toEqual([]);
    await page.goto(results);
    await expect(row).toContainText("No shared terms");
  } finally {
    fixture("clean", previous);
  }
});

test("semantic matching explains duties, collects without terms and distinguishes attainable skills", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const previous = fixture("seed");
  try {
    await login(page);
    const capture = async (selector: string, name: string) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 950 });
        await page.locator(selector).evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`semantic-${name}-${width}.png`) });
      }
    };
    await page.goto("/settings?tab=sources#search");
    await page.getByRole("checkbox", { name: /Discover jobs by CV/ }).check();
    await page.getByRole("checkbox", { name: "Power BI", exact: true }).check();
    const broad = page.getByRole("checkbox", { name: /Collect all vacancies/ });
    await broad.check();
    await expect(page.getByRole("group", { name: /Skills to send/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Save sources" }).click();
    await expect(page.getByText("Sources saved.")).toBeVisible();
    await page.reload();
    await expect(broad).toBeChecked();
    expect(JSON.parse(fixture("terms"))).toEqual([]);
    await capture("label:has(input[name=broadDiscovery])", "sources");
    await page.goto("/jobs?q=Kestrel");
    const row = page.getByRole("listitem").filter({ hasText: "Planning Partner" });
    await expect(row).toContainText("Similar duty");
    await row.getByRole("link").click();
    await page.getByText(/What matches your CV/).click();
    await expect(page.getByRole("row", { name: /Power BI dashboards.*Similar responsibility.*Produce a dashboard/i })).toBeVisible();
    await capture("details[open]:has-text('What matches your CV')", "evidence");
    await page.getByRole("button", { name: "Assess fit" }).click();
    await expect(page.getByText("Demonstrated skills", { exact: true })).toBeVisible();
    await expect(page.getByText("Transferable", { exact: true })).toBeVisible();
    await expect(page.getByText("Attainable before starting", { exact: true })).toBeVisible();
    await capture("h3:has-text('On their wishlist')", "assessment");
  } finally {
    fixture("clean", previous);
  }
});
