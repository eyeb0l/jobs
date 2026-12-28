import { execFileSync } from "node:child_process";
import type { Locator, Page } from "@playwright/test";
import { expect, login, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(command: "pages" | "editor" | "clean") {
  const output = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/browsing.ts", command], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
  });
  return JSON.parse(output.toString()) as { id?: string };
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

async function receivesTap(target: Locator) {
  await expect.poll(() => target.evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })).toBe(true);
}

test("usability: page past 200, keep context, undo and safely delete a job on a phone", async ({ page }, info) => {
  fixture("pages");
  try {
    await login(page);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.goto("/jobs?q=Northstar&sort=recent&page=8");
    await expect(page.getByText("176–200 of 201 jobs")).toBeVisible();
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await expect(page.getByText("201 of 201 jobs")).toBeVisible();
    const last = page.getByRole("link", { name: "Northstar 1", exact: true });
    await last.click();
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(page.getByLabel("Search jobs")).toHaveValue("Northstar");
    await expect(page.getByLabel("Sort", { exact: true })).toHaveValue("recent");
    await expect(page.getByText("Page 9 of 9")).toBeVisible();
    await page.getByRole("button", { name: "Save Northstar 1", exact: true }).click();
    await expect(page.getByText("Page 8 of 8")).toBeVisible();
    const undo = page.getByRole("button", { name: "Undo" });
    await receivesTap(undo);
    await undo.click();
    await expect(last).toBeVisible();
    await page.goto("/jobs?q=Northstar+201");
    await page.getByRole("button", { name: "Dismiss Northstar 201" }).click();
    await expect(page.getByText("No jobs match these filters")).toBeVisible();
    await receivesTap(page.getByRole("link", { name: "Clear filters" }));
    await undo.click();
    await expect(page.getByRole("link", { name: "Northstar 201" })).toBeVisible();
    await page.getByRole("link", { name: "Add job" }).first().click();
    await expect(page.getByRole("main").getByRole("link", { name: /Jobs$/ })).toHaveAttribute("href", "/jobs?q=Northstar+201");
    await page.getByLabel("Link to the job advert").fill("https://careers.example/role/201?utm_source=duplicate");
    await page.getByRole("button", { name: "Import job" }).click();
    await expect(page.getByText(/already in your list/)).toBeVisible();
    const existing = page.url();
    await page.getByText("Edit details", { exact: true }).click();
    const remove = page.getByRole("button", { name: "Delete job and its documents" });
    await remove.click();
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    await remove.click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page).toHaveURL(/\/jobs\?q=Northstar\+201$/);
    await page.goto(existing);
    await expect(page.getByRole("heading", { name: "Item not found" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await page.getByRole("link", { name: "All jobs", exact: true }).click();
    await expect(page).toHaveURL(/view=all/);
    await page.goto("/jobs?q=Northstar+201");
    await expect(page.getByText("No jobs match these filters")).toBeVisible();

    await page.goto("/");
    await page.getByRole("link", { name: "All follow-ups" }).click();
    await expect(page.getByLabel("Filter applications")).toHaveValue("followups");
    await page.getByLabel("Search applications").fill("Studio assistant");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page).toHaveURL(/q=Studio\+assistant&stage=followups/);
    await expect(page.getByText(/1 of \d+ applications/)).toBeVisible();
    await page.getByRole("link", { name: /Arrange a call/ }).click();
    await expect(page).toHaveURL(/#application-settings$/);
    await expect(page.getByRole("main").getByRole("link", { name: "Applications", exact: true }))
      .toHaveAttribute("href", "/applications?q=Studio+assistant&stage=followups");
    await page.getByRole("main").getByRole("link", { name: "Applications", exact: true }).click();
    await expect(page.getByLabel("Search applications")).toHaveValue("Studio assistant");
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/jobs?q=Long+title");
    await fits(page);
    await expect(page.getByRole("link", { name: /Long title A/ })).toBeVisible();
    await shot(page, "jobs-narrow-dark", info.project.name);
  } finally {
    fixture("clean");
  }
});

test("usability: preserve failed entries, guard navigation and validate settings before saving", async ({ page }, info) => {
  await login(page);
  await page.setViewportSize({ width: 393, height: 851 });
  await page.goto("/jobs/new?method=paste");
  const paste = page.getByLabel("Advert text");
  await paste.fill("A short and incomplete job advert.");
  await page.getByRole("button", { name: "Add job", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Paste the full advert text.");
  await expect(paste).toHaveValue("A short and incomplete job advert.");
  const leave = page.getByRole("link", { name: "Profile", exact: true });
  page.once("dialog", d => d.dismiss());
  await leave.click();
  await expect(paste).toHaveValue("A short and incomplete job advert.");
  page.once("dialog", d => d.accept());
  await leave.click();
  await page.getByRole("link", { name: "Personal details" }).click();
  const salary = page.getByLabel("Minimum salary");
  const previousSalary = await salary.inputValue();
  await salary.fill("35-40k");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/Enter a yearly salary/);
  await expect(salary).toHaveValue("35-40k");
  await salary.fill("35.5k");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(salary).toHaveValue("35500");
  await salary.fill(previousSalary);
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  await page.goto("/settings?tab=unknown");
  const model = page.getByLabel("Model for Assess job fit", { exact: true });
  const effort = page.getByLabel("Reasoning effort for Assess job fit");
  const save = page.getByRole("button", { name: "Save AI settings" });
  const original = { model: await model.inputValue(), effort: await effort.inputValue() };
  const custom = page.getByLabel("Custom model ID for Assess job fit");
  await expect(custom).toHaveCount(0);
  await effort.selectOption("none");
  await model.selectOption("claude-haiku-5-5");
  await expect(effort).toHaveValue("medium");
  await expect(effort.locator('option[value="none"]')).toHaveCount(0);
  await model.selectOption("__custom");
  await expect(custom).toHaveJSProperty("required", true);
  await custom.fill("gpt-6-luna");
  await expect(effort).toBeDisabled();
  await save.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Choose a writing model");
  await expect(custom).toHaveValue("gpt-6-luna");
  await model.selectOption(original.model);
  await effort.selectOption(original.effort);
  const budget = page.getByLabel("Monthly budget");
  const amount = await budget.inputValue();
  await budget.fill("");
  await save.click();
  await expect(budget).toBeFocused();
  expect(await budget.evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
  // Exercise the server guard even if browser validation is bypassed.
  await budget.evaluate((el: HTMLInputElement) => { el.form!.noValidate = true; });
  await save.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Enter a monthly budget");
  await fits(page);
  await budget.fill(amount);
  await save.click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await page.reload();
  await expect(budget).toHaveValue(amount);

  await page.goto("/settings?tab=security");
  await page.setViewportSize({ width: 320, height: 700 });
  await fits(page);
  const settingsLinks = page.getByRole("navigation", { name: "Sections" }).getByRole("link");
  await expect(settingsLinks).toHaveText(["AI models", "Job sources", "Browser extension", "Auto-apply", "Security and data"]);
  for (const link of await settingsLinks.all()) await receivesTap(link);
  await shot(page, "security-narrow", info.project.name);
});

test("usability: review warnings, resize the document and protect edits in two tabs", async ({ page }, info) => {
  const { id } = fixture("editor");
  const other = await page.context().newPage();
  try {
    await login(page);
    await page.goto("/jobs?q=Editor+test");
    await page.getByRole("link", { name: "Editor test" }).click();
    await page.getByRole("link", { name: /Tailored CV/ }).click();
    await expect(page).toHaveURL(new RegExp(`/documents/${id}\\?`));
    await page.getByRole("link", { name: /Editor test/ }).click();
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(page.getByLabel("Search jobs")).toHaveValue("Editor test");
    await page.getByRole("link", { name: "Editor test" }).click();
    await page.getByRole("link", { name: /Tailored CV/ }).click();
    await expect(page.getByLabel("Headline", { exact: true })).toBeVisible();
    const stale = other.getByLabel("Headline", { exact: true });
    // The server-rendered editor can appear well before the JS that tracks edits.
    const scripts = Promise.withResolvers<void>();
    await other.route("**/*.js*", async route => {
      await scripts.promise;
      await route.continue();
    });
    try {
      await other.goto(page.url(), { waitUntil: "commit" });
      await expect(stale).toBeDisabled();
    } finally {
      scripts.resolve();
    }
    const summary = page.getByLabel("Profile", { exact: true });
    await stale.fill("An edit in another tab");
    await expect(stale).toHaveValue("An edit in another tab");
    await expect(other.getByText("Unsaved changes")).toBeVisible();
    await expect(page.getByText(/All \d+ statements checked/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mark final" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Review 1 warning" })).toBeVisible();
    await shot(page, "review-warning", info.project.name);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.frameLocator('iframe[title="Document preview"]');
    await expect(preview.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await preview.locator("html").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole("button", { name: "Review 1 warning" }).click();
    await expect(summary).toBeFocused();
    await receivesTap(summary);
    await fits(page);
    for (const width of [1440, 768, 393, 320]) {
      await page.setViewportSize({ width, height: 820 });
      await expect.poll(() => summary.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    }
    await summary.fill("This statement is my own wording.");
    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await expect(page.getByRole("button", { name: "Review 1 warning" })).toHaveCount(0);
    await expect(page.getByText("PDF", { exact: true })).not.toHaveAttribute("href");
    const answer = page.getByLabel("A training example");
    await answer.fill("I taught database skills.");
    await page.getByRole("button", { name: "Refresh contact details" }).click();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    await expect(summary).toHaveValue("This statement is my own wording.");
    await expect(answer).toHaveValue("I taught database skills.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(answer).toHaveValue("I taught database skills.");
    await expect(page.getByRole("link", { name: "PDF" })).toHaveAttribute("href", /format=pdf/);
    await other.getByRole("button", { name: "Save", exact: true }).click();
    await expect(other.getByText(/Document changed elsewhere/)).toBeVisible();
    await expect(stale).toHaveValue("An edit in another tab");
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(preview.getByText("This statement is my own wording.")).toBeVisible();
    await shot(page, "document-preview-narrow", info.project.name);
  } finally {
    await other.close();
    fixture("clean");
  }
});

test("usability: keep pending skills and flag a conflicting CV save", async ({ page }) => {
  await login(page);
  await page.goto("/profile");
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.getByLabel("Headline", { exact: true }).fill("Unsaved second-tab headline");
    await page.getByLabel("Add skills").fill("Reporting, reporting, SQL");
    const save = page.getByRole("button", { name: "Save facts" });
    await save.click();
    await expect(page.getByText("Fact base saved.")).toBeVisible();
    await page.reload();
    const remove = page.getByRole("button", { name: "Remove Reporting", exact: true });
    await expect(remove).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Remove SQL", exact: true })).toHaveCount(1);
    await other.getByRole("button", { name: "Save facts" }).click();
    await expect(other.getByText(/CV facts changed elsewhere/)).toBeVisible();
    await expect(other.getByLabel("Headline", { exact: true })).toHaveValue("Unsaved second-tab headline");
    other.once("dialog", dialog => dialog.accept());
    await other.getByRole("button", { name: "Re-read stored CV" }).click();
    await expect(other.getByText(/Your stored CV changed in another tab/)).toBeVisible();
    await other.getByText("…or paste the text").click();
    const paste = other.getByLabel("Paste CV text");
    const replacement = "New details entered in the older tab. ".repeat(4);
    await paste.fill(replacement);
    other.once("dialog", dialog => dialog.accept());
    await other.getByRole("button", { name: "Upload and read" }).click();
    await expect(other.getByText(/Your stored CV changed in another tab/)).toHaveCount(2);
    await expect(paste).toHaveValue(replacement);
    await expect(other.getByLabel("Headline", { exact: true })).toHaveValue("Unsaved second-tab headline");
    await page.reload();
    await expect(remove).toBeVisible();
    await remove.click();
    await save.click();
    await expect(page.getByText("Fact base saved.")).toBeVisible();
  } finally {
    await other.close();
  }
});

test("usability: offer manual selection when the clipboard is unavailable", async ({ page }) => {
  await login(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/settings?tab=extension");
  await page.getByLabel("Name this browser").fill("Clipboard test");
  await page.getByRole("button", { name: "Create connection code" }).click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText(/Copy the selected code manually/)).toBeVisible();
  const code = page.getByLabel("Connection code", { exact: true });
  await expect(code).toBeFocused();
  expect(await code.evaluate((el: HTMLInputElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value.length > 0)).toBe(true);
  const connection = page.getByRole("listitem").filter({ hasText: "Clipboard test" });
  await connection.getByRole("button", { name: "Disconnect" }).click();
  await expect(connection).toHaveCount(0);
  await expect(code).toHaveCount(0);
});

test("a clipped advert stays on hold until corrected, then links to conflicting instructions", async ({ page }, info) => {
  await login(page);
  await page.setViewportSize({ width: 393, height: 851 });
  await page.goto("/jobs/new?method=paste");
  const body = "Venue assistant\nFleet Hall, Belfast\nSet up our meeting rooms and welcome visiting teams.";
  const paste = page.getByLabel("Advert text");
  await paste.focus();
  await page.keyboard.insertText(body.padEnd(60_000, " ") + "No cover letters.");
  expect((await paste.inputValue()).length).toBe(60_000);
  await page.getByRole("button", { name: "Add job", exact: true }).click();
  await expect(page.locator("#documents")).toContainText("Incomplete advert.");
  await expect(page.locator("#documents")).not.toContainText("Auto-apply will skip");
  await expect(page.getByText(/If the text already matches the original, check the instructions and apply manually/)).toBeVisible();
  await expect(page.getByRole("link", { name: "See wording in advert" })).toHaveCount(0);
  await page.getByText("Edit details", { exact: true }).click();
  const confirm = page.getByLabel(/replaced the incomplete text/);
  await confirm.check();
  const save = page.getByRole("button", { name: "Save details" });
  await save.click();
  await expect(page.getByText(/Replace the incomplete text/)).toBeVisible();
  await page.getByLabel("Advert text").fill(body + "\n\nSend a cover letter. No covering letters.");
  await page.getByLabel("Link to advert").fill("https://www.nijobs.com/job/venue-assistant/fleet-hall-job900099810");
  await confirm.check();
  await save.click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText(/conflicting cover letter instructions.*Auto-apply will skip this job/)).toBeVisible();
  await page.getByRole("link", { name: "See instruction 2" }).click();
  await expect(page.locator("#instruction-1")).toBeInViewport();
  await expect(page.locator("#instruction-1")).toHaveText("No covering letters.");
  await fits(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await shot(page, "advert-conflict", info.project.name);
  await page.getByRole("button", { name: "Delete job and its documents" }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page).toHaveURL(/\/jobs(?:\?|$)/);
});
