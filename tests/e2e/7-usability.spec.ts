import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, login, signIn, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(command: "pages" | "editor" | "deadlines" | "comparison" | "calls" | "clean" | "unchecked" | "titles") {
  const output = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/browsing.ts", command], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
  });
  return JSON.parse(output.toString()) as { id?: string; calls?: number };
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

test("usability: filter out job titles, see how many are hidden and bring them back", async ({ page }, info) => {
  fixture("titles");
  try {
    await login(page);
    const job = (title: string) => page.getByRole("link", { name: `Quillmark ${title}`, exact: true });
    const titles = page.getByLabel("Job titles to filter out");
    const save = async (value: string) => {
      await titles.fill(value);
      await page.getByRole("button", { name: "Save preferences" }).click();
      await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    };
    await page.goto("/jobs?q=Quillmark");
    await expect(job("Sales Manager")).toBeVisible();
    await page.goto("/profile?tab=preferences");
    await save("manager\nHead, Finance");
    await page.reload();
    await expect(titles).toHaveValue("manager\nHead, Finance");
    for (const [width, height] of [[1440, 1000], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/profile?tab=preferences");
      await titles.scrollIntoViewIfNeeded();
      await fits(page);
      await page.screenshot({ path: info.outputPath(`titles-profile-${width}.png`) });
      await page.goto("/jobs?q=Quillmark");
      await expect(job("Data Analyst")).toBeVisible();
      await expect(job("Sales Manager")).toHaveCount(0);
      await fits(page);
      await page.screenshot({ path: info.outputPath(`titles-jobs-${width}.png`) });
    }
    await page.goto("/jobs?view=saved&q=Quillmark");
    await expect(job("Office Manager")).toBeVisible();
    await page.goto("/jobs?view=all&q=Quillmark");
    await expect(job("Sales Manager")).toBeVisible();
    await page.goto("/jobs");
    await page.getByRole("link", { name: /^\d+ hidden by job title$/ }).click();
    await expect(titles).toBeInViewport();
    await save("");
    await page.goto("/jobs?q=Quillmark");
    await expect(job("Sales Manager")).toBeVisible();
    await expect(page.getByRole("link", { name: /hidden by job title/ })).toHaveCount(0);
  } finally {
    fixture("clean");
  }
});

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

test("an older extension capture can be verified without altering a matching advert", async ({ page }, info) => {
  await login(page);
  const { id } = fixture("unchecked");
  try {
    await page.goto(`/jobs/${id}`);
    await expect(page.locator("#documents")).toContainText("Incomplete advert.");
    await expect(page.getByText(/extension couldn’t check the whole page/)).toBeVisible();
    await page.getByText("Edit details", { exact: true }).click();
    const confirm = page.getByLabel(/checked the original page/);
    const text = await page.getByLabel("Advert text").inputValue();
    await expect(confirm).not.toBeChecked();
    const save = page.getByRole("button", { name: "Save details" });
    await save.click();
    await expect(page.getByText(/Job details saved/)).toBeVisible();
    await expect(page.locator("#documents")).toContainText("Incomplete advert.");
    await shot(page, "advert-check", info.project.name);
    await page.setViewportSize({ width: 320, height: 740 });
    await fits(page);
    await confirm.check();
    await shot(page, "advert-check-phone", info.project.name);
    await save.click();
    await expect(page.getByText(/Advert checked/)).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByLabel("Advert text")).toHaveValue(text);
    await expect(page.locator("#documents")).not.toContainText("Incomplete advert.");
    await expect(page.getByText(/This assessment may be out of date/)).toBeVisible();
    // The same editor now owns the revision produced by its successful save.
    await page.getByLabel("Salary", { exact: true }).fill("£36,000");
    await save.click();
    await expect(page.getByText(/Job details saved/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Salary", { exact: true })).toHaveValue("£36,000");
    await expect(page.locator("#documents")).not.toContainText("Incomplete advert.");
  } finally {
    fixture("clean");
  }
});

test("the job editor keeps new edits made during a successful save", async ({ page }) => {
  await login(page);
  const { id } = fixture("unchecked");
  const release = Promise.withResolvers<void>();
  try {
    await page.goto(`/jobs/${id}`);
    await page.getByText("Edit details", { exact: true }).click();
    const salary = page.getByLabel("Salary", { exact: true });
    const contract = page.getByLabel("Contract", { exact: true });
    const save = page.getByRole("button", { name: "Save details" });
    const confirm = page.getByLabel(/checked the original page/);
    await confirm.check();
    await salary.fill("£39,000");
    await page.route(page.url(), async route => {
      if (route.request().method() === "POST") await release.promise;
      await route.continue();
    }, { times: 1 });
    await save.click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeVisible();
    await contract.fill("Permanent, four days");
    release.resolve();
    await expect(save).toBeEnabled();
    await expect(confirm).toHaveCount(0);
    await expect(contract).toHaveValue("Permanent, four days");
    await save.click();
    await expect(page.getByText(/Job details saved/)).toBeVisible();
    await page.reload();
    await expect(salary).toHaveValue("£39,000");
    await expect(contract).toHaveValue("Permanent, four days");
  } finally {
    release.resolve();
    fixture("clean");
  }
});

test("a stale job editor cannot replace a corrected instruction with an unchecked salary edit", async ({ page }) => {
  await login(page);
  const { id } = fixture("unchecked");
  const other = await page.context().newPage();
  try {
    for (const tab of [page, other]) {
      await tab.goto(`/jobs/${id}`);
      await tab.getByText("Edit details", { exact: true }).click();
      await expect(tab.getByLabel(/checked the original page/)).not.toBeChecked();
    }
    const advert = page.getByLabel("Advert text");
    await advert.fill((await advert.inputValue()) + " Do not use AI.");
    await page.getByLabel(/checked the original page/).check();
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText(/Advert checked/)).toBeVisible();
    await other.getByLabel("Salary", { exact: true }).fill("£40,000");
    await other.getByRole("button", { name: "Save details" }).click();
    await expect(other.getByText(/The advert changed/)).toBeVisible();
    await expect(other.getByLabel("Salary", { exact: true })).toHaveValue("£40,000");

    // Revalidating the job from a sibling form must not pair the new
    // revision with the old draft, even when its advert field is untouched.
    await other.getByTitle("Remove from saved", { exact: true }).click();
    await expect(other.getByTitle("Save job", { exact: true })).toBeVisible();
    await expect(other.locator("#instruction-0")).toHaveText("Do not use AI.");
    await other.getByLabel("Salary", { exact: true }).fill("£41,000");
    await other.getByRole("button", { name: "Save details" }).click();
    await expect(other.getByText(/The advert changed/)).toBeVisible();
    await expect(other.getByLabel("Salary", { exact: true })).toHaveValue("£41,000");
    await page.reload();
    await expect(page.locator("#instruction-0")).toHaveText("Do not use AI.");
    await expect(page.getByLabel("Salary", { exact: true })).not.toHaveValue(/£4[01],000/);
  } finally {
    await other.close();
    fixture("clean");
  }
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
  await expect(page.getByText(/This assessment may be out of date/)).toBeVisible();
  await expect(page.getByText(/conflicting cover letter instructions.*Auto-apply will skip this job/)).toBeVisible();
  await page.getByRole("link", { name: "See instruction 2" }).click();
  await expect(page.locator("#instruction-1")).toBeInViewport();
  await expect(page.locator("#instruction-1")).toHaveText("No covering letters.");
  await fits(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await shot(page, "advert-conflict", info.project.name);
  await page.getByRole("link", { name: "Re-assess", exact: true }).click();
  await page.getByRole("button", { name: "Re-assess", exact: true }).click();
  await expect(page.getByText(/This assessment may be out of date/)).toHaveCount(0);
  await expect(page.getByText("Assessment updated.")).toBeVisible();
  await page.getByRole("button", { name: "Delete job and its documents" }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page).toHaveURL(/\/jobs(?:\?|$)/);
});

test("closing soon and saved searches: filter, revisit, edit and remove without changing job sources", async ({ page, request }, info) => {
  fixture("deadlines");
  try {
    expect((await request.get("/api/deadlines")).status()).toBe(401);
    await signIn(page);
    const deadlines = page.locator("section").filter({ has: page.getByRole("heading", { name: "Closing soon" }) });
    await expect(deadlines.getByRole("link", { name: /Ledger clerk/ })).toContainText("Closes today");
    await expect(deadlines.getByRole("link", { name: /Finance assistant/ })).toContainText("Closes tomorrow");
    await expect(deadlines).not.toContainText(/Payroll officer|Contract analyst|Grants officer|Audit associate/);
    const screens = async (name: string) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 960 });
        await fits(page);
        const section = name === "overview" ? deadlines
          : page.locator("details[open]").filter({ has: page.locator("summary").filter({ hasText: name === "filters" ? "More filters" : "Saved searches" }) });
        await section.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }));
        await page.screenshot({ path: info.outputPath(`search-${name}-${width}.png`), caret: "initial" });
      }
    };
    await deadlines.locator("summary").click();
    const response = await page.request.get("/api/deadlines");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["content-type"]).toContain("text/calendar");
    const started = page.waitForEvent("download");
    await deadlines.getByRole("link", { name: "Download deadlines (.ics)" }).click();
    const file = await started;
    expect(file.suggestedFilename()).toBe("jobs-deadlines.ics");
    const calendar = readFileSync(await file.path(), "utf8");
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(calendar).toContain("Closes · Ledger clerk · Studio");
    expect(calendar).toContain("Closes · Finance assistant · Studio");
    expect(calendar).not.toMatch(/Blueglass|Payroll officer|Contract analyst|Grants officer|Audit associate|https?:/);
    await screens("overview");
    await deadlines.getByRole("link", { name: "All deadlines" }).click();
    const search = page.getByLabel("Search jobs", { exact: true });
    await expect(search).toBeVisible();
    const data = async () => (await page.request.get("/api/export")).json();
    const before = await data();
    const more = page.locator("summary").filter({ hasText: "More filters" });
    const saved = page.locator("summary").filter({ hasText: "Saved searches" });
    await more.click();
    await expect(page.getByLabel("Closing date", { exact: true })).toHaveValue("week");
    await expect(page.getByLabel("Application tracking")).toHaveValue("shortlist");
    await expect(page.getByLabel("Sort", { exact: true })).toHaveValue("closing");
    await search.fill("Blueglass");
    await page.getByLabel("Search advert text too").check();
    await page.getByLabel("Date added").selectOption("today");
    await page.getByLabel("Fit assessment", { exact: true }).selectOption("unassessed");
    await screens("filters");
    await page.getByRole("button", { name: "Update results" }).click();
    await expect(page.getByText("2 jobs", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ledger clerk|Finance assistant/ })).toHaveText(["Ledger clerk", "Finance assistant"]);
    await expect(page.locator("main mark")).toHaveText(["Blueglass", "Blueglass"]);
    await saved.click();
    await page.getByLabel("Search name").fill("Accounts closing this week");
    await page.getByRole("button", { name: "Save search", exact: true }).click();
    const preset = page.getByRole("link", { name: /^Accounts closing this week/ });
    await expect(preset).toBeVisible();
    await expect(preset).toHaveAttribute("aria-current", "page");
    const stored = await data();
    expect(stored.config).toEqual(before.config);
    expect(stored.savedSearches).toHaveLength(before.savedSearches.length + 1);
    await page.goto("/jobs");
    await saved.click();
    await page.getByRole("button", { name: "Check matches" }).click();
    await expect(page.getByText("2 matches", { exact: true })).toBeVisible();
    const added = page.getByRole("link", { name: "2 added today for Accounts closing this week" });
    await expect(added).toBeVisible();
    await screens("saved");
    await added.click();
    await expect(page.getByText("2 jobs", { exact: true })).toBeVisible();
    await saved.click();
    await expect(preset).toHaveAttribute("aria-current", "page");
    await page.goto("/jobs");
    await saved.click();
    await preset.click();
    await expect(search).toHaveValue("Blueglass");
    await expect(page.getByText("2 jobs", { exact: true })).toBeVisible();
    const filteredUrl = page.url();
    await page.getByRole("link", { name: "Ledger clerk", exact: true }).click();
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(page).toHaveURL(filteredUrl);
    await more.click();
    await page.getByLabel("Closing date", { exact: true }).selectOption("past");
    await page.getByRole("button", { name: "Update results" }).click();
    await expect(page.getByRole("link", { name: "Contract analyst", exact: true })).toBeVisible();
    await expect(page.getByText("1 job", { exact: true })).toBeVisible();
    await saved.click();
    const oldUrl = await preset.getAttribute("href");
    const older = await page.context().newPage();
    await older.goto(page.url());
    await older.locator("summary").filter({ hasText: "Saved searches" }).click();
    await older.getByRole("button", { name: "Edit saved search Accounts closing this week" }).click();
    await older.getByRole("textbox", { name: "Saved search name", exact: true }).fill("Older edit");
    const edit = page.getByRole("button", { name: "Edit saved search Accounts closing this week" });
    await edit.click();
    const name = page.getByRole("textbox", { name: "Saved search name", exact: true });
    await name.fill("Discard me");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(preset).toBeVisible();
    await edit.click();
    await name.fill("Saved accounts");
    const replace = page.getByRole("checkbox", { name: /Replace with the filters/ });
    await expect(replace).not.toBeChecked();
    await screens("edit");
    await page.getByRole("button", { name: "Update search" }).click();
    const renamed = page.getByRole("link", { name: /^Saved accounts/ });
    await expect(renamed).toHaveAttribute("href", oldUrl!);
    await page.getByRole("button", { name: "Edit saved search Saved accounts" }).click();
    await replace.check();
    await page.getByRole("button", { name: "Update search" }).click();
    await expect(renamed).toHaveAttribute("aria-current", "page");
    await expect(renamed).toHaveAttribute("href", /closing=past/);
    await older.getByRole("button", { name: "Update search" }).click();
    await expect(older.getByRole("main").getByRole("alert")).toContainText("This saved search changed");
    await expect(older.getByRole("textbox", { name: "Saved search name", exact: true })).toHaveValue("Older edit");
    await older.reload();
    await older.locator("summary").filter({ hasText: "Saved searches" }).click();
    await expect(older.getByRole("link", { name: /^Saved accounts/ })).toHaveAttribute("href", /closing=past/);
    await expect(older.getByRole("link", { name: /^Older edit/ })).toHaveCount(0);
    await older.close();
    const updated = await data();
    expect(updated.config).toEqual(before.config);
    expect(updated.savedSearches).toHaveLength(before.savedSearches.length + 1);
    const remove = page.getByRole("button", { name: "Remove saved search Saved accounts" });
    page.once("dialog", d => d.dismiss());
    await remove.click();
    await expect(renamed).toBeVisible();
    page.once("dialog", d => d.accept());
    await remove.click();
    await expect(remove).toHaveCount(0);
    const after = await data();
    expect(after.savedSearches).toEqual(before.savedSearches);
    expect(after.jobs).toHaveLength(before.jobs.length);
    await expect(page.getByRole("link", { name: "Contract analyst", exact: true })).toBeVisible();
  } finally {
    fixture("clean");
  }
});

test("bulk assessments: review the filtered page for free and assess only confirmed jobs", async ({ page }, info) => {
  fixture("deadlines");
  try {
    await login(page);
    await page.goto("/jobs?view=saved&closing=week&tracking=shortlist&sort=closing&q=Blueglass&advert=1");
    const scored = async () => {
      const data = await (await page.request.get("/api/export")).json();
      return data.jobs.filter((j: { source: string; matchScore: number | null }) =>
        j.source === "browsing-fixture" && j.matchScore !== null).map((j: { title: string }) => j.title);
    };
    await page.locator("summary").filter({ hasText: "Assess in bulk" }).click();
    const preview = page.getByRole("button", { name: "Review this page (2)" });
    await expect(page.getByRole("button", { name: /Review across all lists/ })).toBeVisible();
    await preview.click();
    const review = page.getByRole("group", { name: "Jobs on this page" });
    await expect(review.getByText(/Estimated cost US/)).toContainText("$0.0000");
    await expect(review).not.toContainText(/Contract analyst|Audit associate|Payroll officer|Grants officer/);
    await expect(review.getByRole("button", { name: "Assess 2 jobs" })).toBeDisabled();
    await review.getByRole("button", { name: "Clear selection" }).click();
    const consent = review.getByLabel(/I confirm the selected jobs/);
    await expect(consent).toBeDisabled();
    await review.getByRole("button", { name: "Select all" }).click();
    await consent.check();
    await review.getByLabel(/Assess Finance assistant/).uncheck();
    await expect(consent).not.toBeChecked();
    await expect(review.getByLabel(/Assess Ledger clerk/)).toBeChecked();
    const assess = review.getByRole("button", { name: "Assess 1 job" });
    await expect(assess).toBeDisabled();
    await consent.check();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 960 });
      await fits(page);
      await review.evaluate(el => el.scrollIntoView({ block: "center" }));
      await receivesTap(assess);
      await page.screenshot({ path: info.outputPath(`assessment-review-${width}.png`), caret: "initial" });
    }
    expect(await scored()).toEqual([]);
    await assess.click();
    await expect(page.getByText("1 assessed.", { exact: true })).toBeVisible();
    expect(await scored()).toEqual(["Ledger clerk"]);
    await page.getByRole("button", { name: "Review this page (1)" }).click();
    await expect(review.getByLabel(/Assess Finance assistant/)).toBeChecked();
    await expect(consent).not.toBeChecked();
    await review.getByRole("button", { name: "Cancel" }).click();
    expect(await scored()).toEqual(["Ledger clerk"]);
  } finally {
    fixture("clean");
  }
});

test("compare jobs: use the existing selection, switch columns on a phone and return without spending", async ({ page }, info) => {
  fixture("comparison");
  const calls = fixture("calls").calls;
  try {
    await login(page);
    await page.goto("/jobs?view=saved&q=Blueglass&advert=1&sort=closing");
    const from = page.url();
    const select = (title: string) => page.getByRole("checkbox", { name: `Select ${title}`, exact: true });
    const compare = page.getByRole("link", { name: "Compare jobs" });
    const names = ["Finance assistant", "Ledger clerk", "Grants officer", "Payroll officer"];
    await select(names[0]).check();
    await expect(compare).toHaveCount(0);
    for (const name of names.slice(1)) await select(name).check();
    await select("Audit associate").check();
    await expect(compare).toHaveCount(0);
    await select("Audit associate").uncheck();
    await expect(compare).toBeInViewport();
    await compare.click();
    const area = page.getByRole("region", { name: "Job comparison" });
    const titles = area.getByRole("link");
    await expect(titles).toHaveText(names);
    await expect(area).toContainText("£28,000");
    await expect(area).toContainText("Power BI");
    await expect(area.getByText(/Mock assessment:/)).toHaveCount(1);
    await expect(area.getByText("Assessment may be out of date")).toHaveCount(1);
    await expect(area.getByText("No essential gaps flagged")).toHaveCount(1);
    await expect(area).toContainText("Permanent");
    await expect(area).toContainText("Cover letter or statement requested");
    await expect(area).toContainText("Preparing");
    await expect(area).toContainText("Applied");
    await expect(area).toContainText("Closes tomorrow");
    await expect(area).toContainText("No date recorded");
    await fits(page);
    await shot(page, "compare-desktop", info.project.name);
    const url = page.url();
    await titles.first().click();
    await page.getByRole("main").getByRole("link", { name: "Compare jobs" }).click();
    await expect(page).toHaveURL(url);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await expect(titles).toHaveText(names.slice(0, 2));
    const left = area.getByLabel("Left job");
    const right = area.getByLabel("Right job");
    await left.selectOption("1");
    await expect(titles).toHaveText([names[1], names[0]]);
    await right.selectOption("2");
    await expect(titles).toHaveText([names[1], names[2]]);
    await expect(area.getByText("Cover letter or statement requested", { exact: true })).toBeVisible();
    await fits(page);
    await page.screenshot({ path: info.outputPath("compare-390.png"), caret: "initial" });
    await page.setViewportSize({ width: 320, height: 720 });
    await fits(page);
    await area.getByText("Requirements to check").scrollIntoViewIfNeeded();
    await expect(titles.first()).toBeInViewport();
    await page.getByRole("link", { name: "Back to results" }).click();
    await expect(page).toHaveURL(from);
    for (const name of names) await expect(select(name)).toBeChecked();
    await fits(page);
    await expect(compare).toBeInViewport();
    await page.screenshot({ path: info.outputPath("comparison-selection-320.png"), caret: "initial" });
    await page.getByRole("button", { name: "Clear selection" }).click();
    await expect(compare).toHaveCount(0);
    // A bookmarked comparison must handle expired links without substituting different jobs.
    const missing = new URL(url);
    const ids = missing.searchParams.getAll("job");
    missing.searchParams.delete("job");
    for (const id of [ids[0], ids[1], "removed-job"]) missing.searchParams.append("job", id);
    await page.goto(missing.href);
    await expect(page.getByText("One or more selected vacancies are no longer available.")).toBeVisible();
    await expect(titles).toHaveText(names.slice(0, 2));
    missing.searchParams.delete("job", ids[1]);
    await page.goto(missing.href);
    await expect(page.getByText("Choose jobs to compare", { exact: true })).toBeVisible();
    await expect(area).toHaveCount(0);
    await page.getByRole("link", { name: "Back to results" }).click();
    await expect(page).toHaveURL(from);
    expect(fixture("calls").calls).toBe(calls);
  } finally {
    fixture("clean");
  }
});
