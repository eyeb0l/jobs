import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, login, shot, test } from "./helpers";

function fixture(previous?: unknown) {
  return execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/fact-check-documents.ts", ...(previous ? ["restore"] : [])], {
    encoding: "utf8", input: previous ? JSON.stringify(previous) : undefined,
    env: { ...process.env, JOBS_DATA_DIR: path.resolve(`.data/e2e-${process.env.E2E_PORT || 3247}`), JOBS_KEY_FILE: "", JOBS_AI_PROVIDER: "mock", JOBS_SCHEDULER: "off", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" },
  });
}

test("fact-check: Leicester completion and voluntary experience in document review", async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const { accepted, flagged, aspiration, contextual, previous } = JSON.parse(fixture());
  try {
    await login(page);
    await page.goto(`/documents/${accepted}`);
    await expect(page.getByLabel("Profile", { exact: true })).toHaveValue(/First Class Honours.*University of Leicester in 2026/);
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    const preview = page.frameLocator('iframe[title="Document preview"]');
    await expect(preview.getByText("· University of Leicester", { exact: true })).toBeVisible();
    await expect(preview.getByText(/First Class Honours/).last()).toBeVisible();
    await expect(preview.getByText(/2023 – 2026/)).toBeVisible();
    await shot(page, "fact-check-supported", info.project.name);

    await page.goto(`/documents/${aspiration}`);
    await expect(page.getByLabel("Paragraph 1", { exact: true })).toHaveValue("I would welcome a paid role where I can build on my voluntary administrative experience.");
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    await expect(page.getByText("The cited voluntary experience does not establish paid employment.")).toHaveCount(0);
    await shot(page, "fact-check-aspiration", info.project.name);

    await page.goto(`/documents/${contextual}`);
    await expect(page.getByLabel("Paragraph 1", { exact: true })).toHaveValue("I completed my LLB after enrolling in 2023.");
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    const mixed = page.locator("div.group", { has: page.getByLabel("Paragraph 2", { exact: true }) });
    await mixed.getByRole("button", { name: "Based on 2 facts" }).click();
    await expect(mixed.getByText("Salary: £20,000 per annum.", { exact: true })).toBeVisible();
    await shot(page, "fact-check-context", info.project.name);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.reload();
    await mixed.getByRole("button", { name: "Based on 2 facts" }).click();
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await shot(page, "fact-check-context-mobile", info.project.name);
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.goto(`/documents/${flagged}`);
    await expect(page.getByText("Claims completion in 2023, but the cited qualification ends in 2026.")).toBeVisible();
    await expect(page.getByText("The cited voluntary experience does not establish paid employment.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark final" })).toBeDisabled();
    const summary = page.locator("div.group", { has: page.getByLabel("Profile", { exact: true }) });
    await summary.getByRole("button", { name: "Based on 1 fact" }).click();
    await expect(summary.getByText(/University of Leicester, First Class Honours/)).toBeVisible();
    await shot(page, "fact-check-errors", info.project.name);
    await page.setViewportSize({ width: 393, height: 851 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "Mark final" })).toBeDisabled();
    await shot(page, "fact-check-errors-mobile", info.project.name);

    // Restore the candidate's actual words using the existing review controls.
    await page.getByRole("button", { name: "Use my original wording" }).click();
    await page.getByLabel("Profile", { exact: true }).fill("I graduated with a First Class Honours Law with Criminology LLB from the University of Leicester in 2026.");
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(page.getByText("Unsaved changes")).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel("Volunteer bullet 1", { exact: true })).toHaveValue(/Prepared publications.*helped with events/);
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
  } finally {
    fixture(previous);
  }
});
