import { DatabaseSync } from "node:sqlite";
import { expect, login, test } from "./helpers";

test("AI spend: review charged failures and remaining budget on desktop and phone", async ({ page, baseURL }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const port = Number(process.env.E2E_PORT || 3247);
  expect(baseURL).toBe(`http://127.0.0.1:${port}`);
  await login(page);
  const db = new DatabaseSync(`.data/e2e-${port}/jobs.db`);
  const previous = db.prepare("SELECT value, updated_at FROM settings WHERE key = 'config'").get();
  const ids: (number | bigint)[] = [];
  const insert = db.prepare(`INSERT INTO ai_usage
    (created_at, task, provider, model, input_tokens, output_tokens, cost_usd, ok, fast, error)
    VALUES (?, ?, 'openai', ?, ?, 0, ?, ?, ?, 'private diagnostic')`);
  try {
    const date = new Date();
    const now = date.toISOString();
    const prior = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0)).toISOString();
    ids.push(insert.run(prior, "cv_tailor", "old-model", 500000, 1, 0, 0).lastInsertRowid);
    ids.push(insert.run(now, "cv_tailor", "gpt-6.1-terra", 625000, 1.25, 0, 1).lastInsertRowid);
    ids.push(insert.run(now, "cv_tailor", "gpt-6.1-terra", 250000, 0.5, 1, 1).lastInsertRowid);
    ids.push(insert.run(now, "job_screen", "gpt-6-luna", 0, 0, 0, 0).lastInsertRowid);
    ids.push(insert.run("2000-01-01T00:00:00.000Z", "job_screen", "old-model", 10, 9, 0, 0).lastInsertRowid);
    await page.goto("/settings?tab=ai#spend");
    const spend = page.locator("#spend");
    const budget = page.getByLabel("Monthly budget (USD)");
    const save = async (amount: string) => {
      await spend.getByRole("link", { name: "Edit budget" }).click();
      await budget.fill(amount);
      await page.getByRole("button", { name: "Save AI settings" }).click();
      await expect(page.getByText("AI settings saved.")).toBeVisible();
    };
    await save("10");
    await expect(spend).toContainText("$8.25 remaining");
    await expect(spend).toContainText("00:00 UTC");
    await expect(spend).toContainText("2 failed ($1.25 included above)");
    await expect(spend).toContainText("1 call has no recorded tokens");
    await expect(spend).not.toContainText(/private diagnostic|old-model/);
    const table = spend.getByRole("table", { name: "AI usage by task and model" });
    const fast = table.getByRole("row").filter({ hasText: "gpt-6.1-terra" });
    await expect(table.getByRole("row").filter({ hasText: "gpt-6-luna" })).toContainText("Unknown");
    await expect(fast).toContainText("1 failed · $1.25");
    await expect(fast.getByRole("cell", { name: "$1.75" })).toBeVisible();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 930 });
      await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
      await spend.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(await table.evaluate(el => el.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath(`ai-spend-${width}.png`), caret: "initial" });
    }
    await spend.locator("summary").filter({ hasText: "Previous 12 months" }).click();
    const history = spend.getByRole("table", { name: "Previous monthly AI costs" });
    await expect(history.getByRole("cell", { name: "$1.00", exact: true })).toBeVisible();
    await expect(history).not.toContainText(/old-model|private diagnostic|2000/);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 920 });
      await history.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`ai-history-${width}.png`), caret: "initial" });
    }
    await save("1");
    await expect(spend).toContainText("$0.75 over budget");
    await save("1.75");
    await expect(spend).toContainText("Budget reached");
    await save("0");
    await expect(spend).toContainText("No monthly limit");
    await expect(spend.getByRole("progressbar")).toHaveCount(0);
  } finally {
    for (const id of ids) db.prepare("DELETE FROM ai_usage WHERE id = ?").run(id);
    if (previous) db.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'config'").run(previous.value, previous.updated_at);
    else db.exec("DELETE FROM settings WHERE key = 'config'");
    db.close();
  }
});

test("AI spend: distinguish saved keys and remove only the selected one", async ({ page, baseURL }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");
  const port = Number(process.env.E2E_PORT || 3247);
  expect(baseURL).toBe(`http://127.0.0.1:${port}`);
  await login(page);
  const db = new DatabaseSync(`.data/e2e-${port}/jobs.db`);
  const names = ["secret:openai_api_key", "secret:anthropic_api_key"];
  const previous = db.prepare("SELECT key, value, updated_at FROM settings WHERE key IN (?, ?)").all(...names);
  try {
    await page.goto("/settings?tab=ai#keys");
    const keys = page.locator("#keys");
    const save = keys.getByRole("button", { name: "Save keys" });
    await keys.getByLabel(/^OpenAI/).fill("synthetic-fixture-1111");
    await keys.getByLabel(/^Anthropic/).fill("synthetic-fixture-2222");
    await save.click();
    await expect(keys.getByText("Keys saved (encrypted).")).toBeVisible();
    await expect(keys.getByLabel(/^OpenAI/)).toHaveValue("");
    await expect(keys.getByLabel(/^Anthropic/)).toHaveValue("");
    await expect(keys).toContainText("Saved …1111");
    await expect(keys).toContainText("Saved …2222");
    const remove = keys.getByRole("checkbox", { name: "Remove saved OpenAI key" });
    const keep = keys.getByRole("checkbox", { name: "Remove saved Anthropic key" });
    await remove.check();
    await expect(keep).not.toBeChecked();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 930 });
      await keys.screenshot({ path: info.outputPath(`saved-keys-${width}.png`), caret: "initial" });
    }
    await save.click();
    await expect(keys.getByText("Keys updated. Selected keys removed.")).toBeVisible();
    await page.reload();
    await expect(remove).toHaveCount(0);
    await expect(keep).toBeVisible();
    await expect(keys).toContainText("Saved …2222");
    expect(await page.content()).not.toContain("synthetic-fixture-");
  } finally {
    db.prepare("DELETE FROM settings WHERE key IN (?, ?)").run(...names);
    for (const row of previous) db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)").run(row.key, row.value, row.updated_at);
    db.close();
  }
});
