import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, login, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(command: "seed" | "clean") {
  execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/relocation-jobs.ts", command], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
  });
}

const widths = [["", 1440, 1000], ["-mobile", 390, 844]] as const;
async function capture(page: Page, name: string, project: string) {
  for (const [suffix, width, height] of widths) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} at ${width}px`).toBeLessThanOrEqual(1);
    await shot(page, `relocation-${name}${suffix}`, project);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

test("relocation: set preferences, sort jobs by place and cite the move in a cover letter", async ({ page }, info) => {
  const project = info.project.name;
  fixture("seed");
  try {
    await login(page);
    // Until they say otherwise, nobody is shown relocation fields.
    await page.goto("/profile?tab=preferences");
    const staying = page.getByRole("radio", { name: /^Staying local/ });
    const seeking = page.getByRole("radio", { name: /^Actively looking to relocate/ });
    const places = page.getByLabel("Places you’d move to", { exact: true });
    const support = page.getByLabel("Help with moving costs");
    const save = async () => {
      await page.getByRole("button", { name: "Save preferences" }).click();
      await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    };
    await expect(staying).toBeChecked();
    await expect(places).toBeHidden();
    await capture(page, "profile-local", project);

    await staying.press("ArrowDown");
    await expect(page.getByRole("radio", { name: /^Open to relocating/ })).toBeChecked();
    await seeking.check();
    await places.fill("Scotland\nDublin\nEccles Cross");
    await page.getByLabel("When you could move").fill("Within two months of an offer");
    await support.selectOption("preferred");
    await save();
    await expect(seeking).toBeChecked();
    await expect(support).toHaveValue("preferred");
    await page.reload();
    await expect(seeking).toBeChecked();
    await expect(places).toHaveValue("Scotland\nDublin\nEccles Cross");
    await expect(page.getByLabel("When you could move")).toHaveValue("Within two months of an offer");
    await expect(support).toHaveValue("preferred");
    await capture(page, "profile", project);

    // Switching to staying local and back keeps the details.
    await staying.check();
    await save();
    await page.reload();
    await expect(staying).toBeChecked();
    await expect(places).toBeHidden();
    await seeking.check();
    await expect(places).toHaveValue("Scotland\nDublin\nEccles Cross");
    await save();

    // Settings says exactly where the boards look, and links back.
    await page.goto("/settings?tab=sources");
    const searched = page.getByRole("list", { name: "Places Adzuna and Reed search" });
    await expect(searched.getByRole("listitem")).toHaveText([/ · home$/, "Edinburgh · relocation, for Scotland", "Glasgow · relocation, for Scotland"]);
    await expect(page.getByText("Not searched: Dublin.")).toBeVisible();
    await expect(page.getByText("Not searched: Eccles Cross. We couldn’t tell whether it’s in the UK.")).toBeVisible();
    await capture(page, "sources", project);
    const toggle = page.getByRole("checkbox", { name: /^Search my relocation places too/ });
    await expect(toggle).toBeChecked();
    for (const on of [false, true]) {
      await toggle.setChecked(on);
      await page.getByRole("button", { name: "Save sources" }).click();
      await expect(page.getByText("Sources saved.")).toBeVisible();
      await expect(searched.getByRole("listitem")).toHaveCount(on ? 3 : 1);
    }
    await page.getByRole("link", { name: "Edit relocation places" }).click();
    await expect(page).toHaveURL(/\/profile\?tab=preferences#relocation$/);

    // Badges appear only where a move is involved.
    await page.goto("/jobs?q=Harbourline");
    const row = (title: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title, exact: true }) });
    await expect(row("Forth analyst").getByText("Relocation · target", { exact: true })).toBeVisible();
    await expect(row("Forth analyst").getByText("Relocation support", { exact: true })).toBeVisible();
    await expect(row("Thames analyst").getByText("Relocation", { exact: true })).toBeVisible();
    await expect(row("Thames analyst").getByText("Relocation support", { exact: true })).toHaveCount(0);
    for (const title of ["Lagan analyst", "Anywhere analyst"]) await expect(row(title).getByText(/Relocation/)).toHaveCount(0);
    await capture(page, "jobs", project);

    const filter = page.getByRole("combobox", { name: "Location", exact: true });
    const titles = page.getByRole("main").getByRole("listitem").getByRole("link");
    for (const [label, param, expected] of [
      ["Local & remote", "local", ["Anywhere analyst", "Lagan analyst"]],
      ["Remote only", "remote", ["Anywhere analyst"]],
      ["Relocation", "relocation", ["Forth analyst", "Thames analyst"]],
    ] as const) {
      await filter.selectOption({ label });
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`location=${param}`));
      await expect(page.getByText(`${expected.length} ${expected.length === 1 ? "job" : "jobs"}`, { exact: true })).toBeVisible();
      expect((await titles.allInnerTexts()).sort()).toEqual([...expected]);
    }
    await capture(page, "jobs-filtered", project);

    // The filter survives paging, switching view, opening a job and coming back.
    await page.goto("/jobs?location=relocation&q=Clyde");
    await expect(page.getByText("1–25 of 26 jobs")).toBeVisible();
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL("/jobs?q=Clyde&location=relocation&page=2");
    await expect(filter).toHaveValue("relocation");
    await titles.first().click();
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(page).toHaveURL("/jobs?q=Clyde&location=relocation&page=2");
    await page.getByRole("link", { name: /^All/ }).first().click();
    await expect(page).toHaveURL("/jobs?view=all&q=Clyde&location=relocation");
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL("/jobs?view=all");

    await page.goto("/jobs?location=relocation&q=Harbourline");
    await page.getByRole("link", { name: "Thames analyst", exact: true }).click();
    const summary = page.getByRole("region", { name: "Relocation", exact: true });
    await expect(summary).toContainText("London isn’t one of your relocation places");
    await expect(summary).toContainText("it doesn’t help with relocating");
    await page.goBack();
    await page.getByRole("link", { name: "Forth analyst", exact: true }).click();
    await expect(summary).toContainText("Leith, Edinburgh is in Scotland, one of your relocation places. The advert mentions help with relocating.");
    await expect(page.getByRole("main").getByText("Relocation · target", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("Relocation support", { exact: true })).toBeVisible();
    await capture(page, "job", project);

    // The letter may mention the move, citing the preferences like any other fact.
    await page.getByRole("button", { name: "Write cover letter" }).click();
    await expect(page).toHaveURL(/\/documents\//, { timeout: 60_000 });
    const letter = page.url();
    const moving = page.locator("div.group", { has: page.locator("textarea", { hasText: "actively looking to relocate" }) });
    await expect(moving).toHaveCount(1);
    await moving.getByRole("button", { name: "Based on 1 fact" }).click();
    await expect(moving.getByText("Your preferences:")).toBeVisible();
    await expect(moving.getByText(/Relocation places: Scotland; Dublin/)).toBeVisible();
    await expect(page.getByText(/Unknown fact/)).toHaveCount(0);
    const final = page.getByRole("button", { name: "Mark final" });
    await expect(final).toBeEnabled();
    await capture(page, "letter", project);
    await final.click();
    await expect(page.getByRole("button", { name: "Mark final" })).toHaveCount(0);

    // Staying local explains an empty relocation list instead of leaving it a mystery.
    await page.goto("/profile?tab=preferences");
    await staying.check();
    await save();
    // The letter still shows the preferences it was written from, having been saved since.
    await page.goto(letter);
    await moving.getByRole("button", { name: "Based on 1 fact" }).click();
    await expect(moving.getByText(/actively looking to relocate · Relocation places: Scotland; Dublin/)).toBeVisible();
    await expect(page.getByText(/Willing to relocate: no/)).toHaveCount(0);
    await page.goto("/jobs?q=Lagan&location=relocation");
    await expect(page.getByText("Jobs that would mean moving are skipped while your profile says you’re staying local.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Change relocation preferences" })).toBeVisible();
  } finally {
    fixture("clean");
  }
});
