import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, login, shot, test } from "./helpers";

function fixture(seed = false): { calls: number; applications: number; jobs: { title: string; screened_at: string | null; match_score: number | null; screen_review_only: number }[] } {
  return JSON.parse(execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/skipped-jobs.ts", ...(seed ? ["seed"] : [])], {
    encoding: "utf8",
    env: { ...process.env, JOBS_DATA_DIR: path.resolve(`.data/e2e-${process.env.E2E_PORT || 3247}`), JOBS_KEY_FILE: "", JOBS_AI_PROVIDER: "mock", JOBS_SCHEDULER: "off", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" },
  }));
}

test("skipped vacancies: estimate, confirm bounded batch, persist and review", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const before = fixture(true);
  const capture = async (name: string) => {
    await page.getByRole("heading", { level: 1 }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, name, info.project.name);
  };
  // The review route must enforce the existing session boundary.
  await page.goto("/jobs/skipped");
  await expect(page).toHaveURL(/\/login$/);
  await login(page);
  await page.goto("/jobs");
  await page.getByRole("link", { name: "Review skipped vacancies" }).click();
  await page.getByLabel("Title, employer or location").fill("Bangor");
  await page.getByLabel("Batch size").fill("2");
  await page.getByRole("button", { name: "Estimate batch cost" }).click();
  await expect(page.getByRole("heading", { name: "Review before screening" })).toBeVisible();
  await expect(page.getByText("Estimated screening cost:")).toContainText("US $0.0000");
  await expect(page.getByTestId("backlog-job")).toHaveCount(2);
  await expect(page.getByText("Expired Administrator", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Above keyword gate", { exact: true })).toHaveCount(0);
  const confirm = page.getByRole("button", { name: "Confirm and screen 2 jobs" });
  // Browser validation and server-side tests both require explicit consent.
  await confirm.click();
  expect(fixture().calls).toBe(before.calls);
  await expect(page.getByRole("checkbox", { name: /I confirm screening/ })).not.toBeChecked();
  await capture("backlog-estimate");
  await page.getByRole("checkbox", { name: /I confirm screening/ }).check();
  await confirm.click();
  await expect(page.getByRole("heading", { name: "Batch results" })).toBeVisible();
  await expect(page.getByText("2 screened, 0 failed, 0 not attempted.").first()).toBeVisible();
  await expect(page.getByTestId("backlog-job")).toHaveCount(1);
  const screened = fixture();
  expect(screened.calls).toBe(before.calls + 2);
  expect(screened.applications).toBe(0);
  expect(screened.jobs.every((j) => j.match_score === null)).toBe(true);
  expect(screened.jobs.filter((j) => j.screened_at !== null)).toHaveLength(2);
  const batchUrl = page.url();
  await page.reload();
  await expect(page.getByText(/AI screen estimate/)).toBeVisible();
  await capture("backlog-results");
  await page.getByRole("link", { name: "All batch jobs, failures and flags" }).click();
  await expect(page.getByTestId("backlog-job")).toHaveCount(2);
  const promising = page.getByTestId("backlog-job").filter({ hasText: "Part-time Data Analyst" });
  await expect(promising.getByRole("link", { name: "Original advert" })).toHaveAttribute("href", "https://example.com/jobs/Part-time%20Data%20Analyst");
  await expect(promising).toContainText("1 Nov 2026");
  await expect(promising).toContainText("Availability unverified");
  await promising.getByText("Stored advert and eligibility requirements").click();
  await expect(promising).toContainText("UK right to work required");
  await promising.getByRole("button", { name: "Save", exact: true }).click();
  await expect(promising.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  await promising.getByRole("link", { name: "Review details and assess fit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Part-time Data Analyst" })).toBeVisible();
  await expect(page.getByText(/suitability scores are AI estimates/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Assess fit", exact: true })).toBeVisible();
  await capture("backlog-job-detail");
  // Both viewports exercise a persisted batch, original text and navigation.
  await page.goto(batchUrl);
  await page.setViewportSize({ width: 393, height: 851 });
  await expect(page.getByTestId("backlog-job")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.getByText("Stored advert and eligibility requirements").click();
  await capture("backlog-results-mobile");
  expect(fixture().calls).toBe(before.calls + 2);
});
