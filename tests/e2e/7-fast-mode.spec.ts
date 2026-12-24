import type { Page } from "@playwright/test";
import { expect, login, shot, test } from "./helpers";

const ADVERT = `Reporting Analyst
Lough Data, Belfast (hybrid)
We are looking for a Reporting Analyst to join our team in Belfast.
Essential: SQL, Power BI, stakeholder communication. Desirable: Tableau.
Please apply with your CV and a covering letter explaining your interest.`;

type Task = "Tailor CV" | "Write cover letter";
type Choice = { model: string; fast?: boolean };

const model = (page: Page, task: Task) => page.getByRole("combobox", { name: `Model for ${task}`, exact: true });
const settingsToggle = (page: Page, task: Task) => page.getByRole("checkbox", { name: `Fast mode for ${task}`, exact: true });
const effort = (page: Page, task: Task) => page.getByRole("combobox", { name: `Reasoning effort for ${task}`, exact: true });
/** The per-run toggles on the job and document pages. */
const runToggle = (page: Page) => page.getByRole("checkbox", { name: /^Fast mode/ });

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
}

async function configure(page: Page, choices: Partial<Record<Task, Choice>>) {
  await page.goto("/settings?tab=ai");
  for (const [task, { model: id, fast }] of Object.entries(choices) as [Task, Choice][]) {
    await model(page, task).selectOption(id);
    if (fast !== undefined) await settingsToggle(page, task).setChecked(fast);
  }
  await save(page);
}

/** Check the server's copy of the CV settings in a second tab, leaving this one as it is. */
async function expectStored(page: Page, id: string, level: string, fast: boolean) {
  const other = await page.context().newPage();
  await other.goto("/settings?tab=ai");
  await expect(model(other, "Tailor CV")).toHaveValue(id);
  await expect(effort(other, "Tailor CV")).toHaveValue(level);
  await expect(settingsToggle(other, "Tailor CV")).toBeChecked({ checked: fast });
  await other.close();
}

async function restoreDefaults(page: Page) {
  await configure(page, defaults);
  await effort(page, "Tailor CV").selectOption("medium");
  await save(page);
}

const defaults = { "Tailor CV": { model: "gpt-6.1-terra", fast: false }, "Write cover letter": { model: "gpt-6.1-terra", fast: false } };

test("fast mode: settings offer it only where the task and model support it", async ({ page }, info) => {
  await login(page);
  await page.goto("/settings?tab=ai");
  const toggle = settingsToggle(page, "Tailor CV");
  const cv = model(page, "Tailor CV");
  try {
    // Only the two document tasks have a toggle.
    await expect(page.getByRole("checkbox", { name: /^Fast mode/ })).toHaveCount(2);
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(/2× cost \(\$2\/\$10 per MTok\)/);
    await toggle.check();
    await cv.selectOption("claude-opus-5-5");
    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(/2× cost \(\$8\/\$40 per MTok\)/);
    for (const [id, name] of [["claude-haiku-5-5", "Claude Haiku 5.5"], ["claude-sonnet-5-5", "Claude Sonnet 5.5"], ["claude-fable-5-1", "Claude Fable 5.1"]]) {
      await cv.selectOption(id!);
      await expect(toggle).toBeDisabled();
      await expect(toggle).not.toBeChecked();
      await expect(toggle).toHaveAccessibleDescription(`· Not available for ${name}`);
    }
    // Custom IDs are checked as they are typed.
    await cv.selectOption("__custom");
    await expect(toggle).toHaveAccessibleDescription("· Enter a model ID to check");
    const custom = page.getByLabel("Custom model ID for Tailor CV");
    await custom.fill("gpt-6.2-sol");
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveAccessibleDescription(/2× cost \(estimated \$20\/\$100 per MTok\)/);
    await custom.fill("ft:gpt-6.2-sol:a-long-fine-tuned-model-name::abcdef");
    await expect(toggle).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await page.setViewportSize({ width: 1440, height: 1000 });

    await cv.selectOption("claude-opus-5-5");
    await toggle.check();
    await save(page);
    // Saving again without reloading must keep what was saved, however many times.
    for (const budget of ["21", "20"]) {
      await expect(toggle).toBeChecked();
      await expect(cv).toHaveValue("claude-opus-5-5");
      await page.getByLabel("Monthly budget (USD)").fill(budget);
      await expect(page.getByText("Unsaved changes")).toBeVisible();
      await save(page);
    }
    await expect(cv).toHaveValue("claude-opus-5-5");
    await page.reload();
    await expect(cv).toHaveValue("claude-opus-5-5");
    await expect(toggle).toBeChecked();
    await expect(settingsToggle(page, "Write cover letter")).not.toBeChecked();

    // A supported and an unsupported model side by side.
    await model(page, "Write cover letter").selectOption("claude-haiku-5-5");
    await shot(page, "fast-mode-settings", info.project.name);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await shot(page, "fast-mode-settings-mobile-dark", info.project.name);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "light" });

    // Saving with an unsupported model forgets fast mode rather than hiding it.
    await configure(page, { "Tailor CV": { model: "claude-haiku-5-5" } });
    await page.reload();
    await expect(toggle).toBeDisabled();
    await cv.selectOption("gpt-6.1-terra");
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
  } finally {
    await configure(page, defaults);
  }
});

test("fast mode: a saved unsupported model forgets the toggle without a reload", async ({ page }) => {
  await login(page);
  await page.goto("/settings?tab=ai");
  const cv = model(page, "Tailor CV");
  const toggle = settingsToggle(page, "Tailor CV");
  const level = effort(page, "Tailor CV");
  try {
    await cv.selectOption("gpt-6.1-terra");
    await level.selectOption("high");
    await toggle.check();
    await save(page);
    // Saving something else straight after must not change the model's settings.
    for (const budget of ["21", "20"]) {
      await expect(cv).toHaveValue("gpt-6.1-terra");
      await expect(level).toHaveValue("high");
      await expect(toggle).toBeChecked();
      await page.getByLabel("Monthly budget (USD)").fill(budget);
      await save(page);
      await expectStored(page, "gpt-6.1-terra", "high", true);
    }

    // Comparing models without saving keeps the choice.
    await cv.selectOption("claude-haiku-5-5");
    await expect(toggle).not.toBeChecked();
    await cv.selectOption("gpt-6.1-terra");
    await expect(toggle).toBeChecked();

    await cv.selectOption("claude-haiku-5-5");
    await save(page);
    await expectStored(page, "claude-haiku-5-5", "high", false);
    await cv.selectOption("gpt-6.1-terra");
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await expect(level).toHaveValue("high");

    // The same when the saved values don't change: trying fast mode, then saving Haiku again.
    await toggle.check();
    await level.selectOption("none");
    await cv.selectOption("claude-haiku-5-5");
    await level.selectOption("high");
    await save(page);
    await cv.selectOption("gpt-6.1-terra");
    await expect(toggle).not.toBeChecked();
    await save(page);
    await expectStored(page, "gpt-6.1-terra", "high", false);
  } finally {
    await restoreDefaults(page);
  }
});

test("fast mode: a rejected save keeps the toggle and effort without a reload", async ({ page }) => {
  await login(page);
  await page.goto("/settings?tab=ai");
  const cv = model(page, "Tailor CV");
  const toggle = settingsToggle(page, "Tailor CV");
  const level = effort(page, "Tailor CV");
  try {
    await cv.selectOption("gpt-6.1-terra");
    await level.selectOption("high");
    await toggle.check();
    await save(page);

    // gpt-6-luna only supports Decisions, so the server refuses it as a writing model.
    await cv.selectOption("__custom");
    await page.getByLabel("Custom model ID for Tailor CV").fill("gpt-6-luna");
    await expect(toggle).toBeDisabled();
    await page.getByRole("button", { name: "Save AI settings" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Choose a writing model for “Tailor CV”." })).toBeVisible();
    await expect(cv).toHaveValue("__custom");
    await expectStored(page, "gpt-6.1-terra", "high", true);

    await cv.selectOption("gpt-6.1-terra");
    await expect(level).toHaveValue("high");
    await expect(toggle).toBeChecked();
    await save(page);
    await expectStored(page, "gpt-6.1-terra", "high", true);

    // Once a save goes through, the unsupported model's settings are the ones that count.
    await cv.selectOption("claude-haiku-5-5");
    await save(page);
    await cv.selectOption("gpt-6.1-terra");
    await expect(toggle).not.toBeChecked();
  } finally {
    await restoreDefaults(page);
  }
});

test("fast mode: each run starts from the saved setting and can override it", async ({ page }, info) => {
  await login(page);
  try {
    await configure(page, { "Tailor CV": { model: "gpt-6.1-terra", fast: true }, "Write cover letter": { model: "gpt-6.1-terra", fast: true } });
    await page.goto("/jobs/new");
    await page.getByRole("link", { name: "Paste the advert" }).click();
    await page.getByLabel("Advert text").fill(ADVERT);
    await page.getByRole("button", { name: "Add job" }).click();
    await expect(page).toHaveURL(/\/jobs\/[\w-]+\?added=1/);
    const jobUrl = page.url().replace(/\?.*$/, "");
    const writtenBy = page.getByText(/^Written by mock/);

    // On in Settings, turned off for this run.
    await expect(runToggle(page)).toHaveCount(1);
    await expect(runToggle(page)).toBeChecked();
    await expect(page.locator("#documents").getByText("2× cost ($2/$10 per MTok)")).toBeVisible();
    await page.locator("#documents").scrollIntoViewIfNeeded();
    await shot(page, "fast-mode-job", info.project.name);
    await runToggle(page).uncheck();
    await page.getByRole("button", { name: "Tailor my CV" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tailored CV" })).toBeVisible();
    await expect(writtenBy).toHaveText(/^Written by mock on /);

    // The revision form starts from Settings again, not from the last run.
    await expect(runToggle(page)).toBeChecked();
    await page.getByLabel("Anything else the writer should know?").fill("Ran weekly SQL training sessions for new starters.");
    await shot(page, "fast-mode-revision", info.project.name);
    await page.getByRole("button", { name: "Write draft 2" }).click();
    await expect(page.getByRole("heading", { name: "Tailored CV · draft 2" })).toBeVisible();
    await expect(writtenBy).toHaveText(/^Written by mock \(fast mode\) on /);
    await shot(page, "fast-mode-document", info.project.name);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await shot(page, "fast-mode-document-mobile-dark", info.project.name);
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByLabel("What should the writer know?").fill("Trained two colleagues in Power BI.");
    await runToggle(page).uncheck();
    await page.getByRole("button", { name: "Write draft 3" }).click();
    await expect(page.getByRole("heading", { name: "Tailored CV · draft 3" })).toBeVisible();
    await expect(writtenBy).toHaveText(/^Written by mock on /);

    await page.goto(jobUrl);
    await expect(runToggle(page)).toBeChecked();
    await page.getByRole("button", { name: "Write cover letter" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Cover letter" })).toBeVisible();
    await expect(writtenBy).toHaveText(/^Written by mock \(fast mode\) on /);
    // Letters have no revision form, so no toggle either.
    await expect(runToggle(page)).toHaveCount(0);

    // Off in Settings for letters only: each document keeps its own default.
    await configure(page, { "Tailor CV": { model: "claude-opus-5-5", fast: true }, "Write cover letter": { model: "gpt-6.1-terra", fast: false } });
    await page.goto(jobUrl);
    await expect(runToggle(page)).toHaveCount(2);
    await expect(page.getByRole("checkbox", { name: /^Fast mode · CV/ })).toBeChecked();
    const letter = page.getByRole("checkbox", { name: /^Fast mode · Cover letter/ });
    await expect(letter).not.toBeChecked();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await fits(page);
    await shot(page, "fast-mode-job-split-mobile-dark", info.project.name);
    await letter.check();
    await page.getByRole("button", { name: "Write cover letter" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Cover letter" })).toBeVisible();
    await expect(writtenBy).toHaveText(/^Written by mock \(fast mode\) on /);
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 1000 });

    // Same default, different prices.
    await configure(page, { "Write cover letter": { model: "gpt-6.1-terra", fast: true } });
    await page.goto(jobUrl);
    await expect(runToggle(page)).toHaveCount(1);
    await expect(page.getByText("CV: 2× cost ($8/$40 per MTok)")).toBeVisible();
    await expect(page.getByText("Cover letter: 2× cost ($2/$10 per MTok)")).toBeVisible();

    // Only one of the two models supports it.
    await configure(page, { "Write cover letter": { model: "claude-haiku-5-5" } });
    await page.goto(jobUrl);
    await expect(runToggle(page)).toHaveCount(1);
    await expect(page.getByText("CV only · 2× cost ($8/$40 per MTok)")).toBeVisible();
    await shot(page, "fast-mode-job-cv-only", info.project.name);

    // Neither does.
    await configure(page, { "Tailor CV": { model: "claude-sonnet-5-5" } });
    await page.goto(jobUrl);
    await expect(page.getByRole("button", { name: "Tailor my CV" })).toBeEnabled();
    await expect(runToggle(page)).toHaveCount(0);
    await page.getByRole("link", { name: /Tailored CV · draft 3/ }).click();
    await expect(page.getByRole("button", { name: "Write draft 4" })).toBeEnabled();
    await expect(runToggle(page)).toHaveCount(0);

    await page.goto("/settings?tab=ai#spend");
    const usage = page.getByRole("table", { name: "AI usage by task and model" });
    const row = (name: RegExp) => usage.getByRole("row").filter({ has: page.getByRole("cell", { name }) });
    await expect(row(/^Tailor CV Fast/).getByRole("cell").nth(2)).toHaveText("1");
    await expect(row(/^Write cover letter Fast/).getByRole("cell").nth(2)).toHaveText("2");
    await expect(row(/^Tailor CV(?! Fast)/)).toHaveCount(1);
    await shot(page, "fast-mode-spend", info.project.name);
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await usage.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.E2E_ARTIFACT_DIR || "test-results"}/screens/${info.project.name}-fast-mode-spend-mobile.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.goto(jobUrl);
    await page.getByText("Edit details", { exact: true }).click();
    await page.getByRole("button", { name: "Delete job and its documents" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page).toHaveURL(/\/jobs(\?|$)/);
  } finally {
    await configure(page, defaults);
  }
});
