import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { unzip } from "../fixtures/unzip";
import type { BulkPack } from "../../src/lib/bulk-pack";
import { expect, login, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(...args: ["seed" | "review" | "clean" | "calls" | "warnings"] | ["add-cv" | "delete-cv" | "running" | "failed" | "no-ai" | "flag" | "moved-back" | "auto-applied" | "lost-receipt", string]) {
  const output = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/bulk-apply.ts", ...args], {
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "" },
  });
  return JSON.parse(output.toString()) as { calls: number };
}

const fits = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

const receivesTap = (target: Locator) => expect.poll(() => target.evaluate(el => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
})).toBe(true);

const select = (page: Page, title: string) => page.getByRole("checkbox", { name: `Select ${title}`, exact: true });
const card = (page: Page, title: string) => page.getByTestId("pack-item").filter({ has: page.getByRole("link", { name: title, exact: true }) });
const bar = (page: Page) => page.getByRole("region", { name: "Bulk apply" });
const review = (page: Page) => page.getByRole("dialog", { name: "Review CV pack" });
const create = (page: Page) => review(page).getByRole("button", { name: "Create pack" });
async function reviewSelection(page: Page) {
  await bar(page).getByRole("button", { name: "Bulk apply — review jobs" }).click();
  await expect(create(page)).toBeVisible();
}

async function above(upper: Locator, lower: Locator) {
  await expect.poll(async () => {
    const [a, b] = await Promise.all([upper.boundingBox(), lower.boundingBox()]);
    return !!a && !!b && a.y + a.height <= b.y;
  }).toBe(true);
}

async function download(page: Page, link: Locator) {
  const started = page.waitForEvent("download");
  await link.click();
  const file = await started;
  return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
}

test("bulk apply: select jobs, tailor every CV in one go, then download and track from the pack", async ({ page, request }, info) => {
  fixture("seed");
  try {
    // The proxy only checks that a cookie exists, so also try one the route itself has to reject.
    for (const headers of [{}, { cookie: "jobs_session=not-a-session" }] as Record<string, string>[]) {
      for (const path of ["/api/bulk-apply/x", "/api/bulk-apply/x/zip?format=pdf", "/api/bulk-apply/x/documents/y?format=pdf"]) {
        expect((await request.get(path, { headers })).status()).toBe(401);
      }
    }
    await page.goto("/jobs/bulk");
    await expect(page).toHaveURL(/\/login$/);
    await login(page);
    await page.goto("/jobs/bulk");
    await expect(page.getByText("No bulk packs yet")).toBeVisible();
    expect((await page.request.get("/api/bulk-apply/missing")).status()).toBe(404);
    expect((await page.request.get("/api/bulk-apply/missing/zip")).status()).toBe(404);

    // Ticking a row, even at the edge of its target, never opens the job. Enter must not press the row's Save button.
    const list = "/jobs?q=Slipway";
    await page.goto(list);
    const first = select(page, "Slipway analyst");
    await expect(first).toBeEnabled();
    const box = (await first.boundingBox())!;
    await page.mouse.click(box.x - 9, box.y - 9);
    await expect(first).toBeChecked();
    await first.press("Enter");
    await first.press("Space");
    await expect(first).not.toBeChecked();
    await first.check();
    await expect(page.getByRole("button", { name: "Save Slipway analyst", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/jobs\?q=Slipway$/);
    await expect(bar(page)).toContainText("1 job selected");

    // Save, Dismiss and Undo still take one click, with the message clear of the bar.
    const steward = "Slipway data steward with a long title that has to wrap on a phone";
    await page.getByRole("button", { name: "Save Slipway planner" }).click();
    const undo = page.getByRole("button", { name: "Undo" });
    await receivesTap(undo);
    await above(undo, bar(page));
    await expect(first).toBeChecked();
    await shot(page, "bulk-undo", info.project.name);
    await undo.click();
    await expect(page.getByText("Change undone.")).toBeVisible();
    await expect(select(page, "Slipway planner")).toBeVisible();
    await expect(first).toBeChecked();
    await select(page, steward).check();
    await expect(bar(page)).toContainText("2 jobs selected");
    await page.getByRole("button", { name: `Dismiss ${steward}` }).click();
    await expect(bar(page)).toContainText("1 job selected");
    await undo.click();
    await expect(select(page, steward)).not.toBeChecked();
    await page.getByRole("button", { name: "Close message" }).click();

    // The selection survives opening a job and changing the search.
    await page.getByRole("link", { name: "Slipway analyst" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Slipway analyst" })).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Jobs", exact: true }).click();
    await expect(first).toBeChecked();
    await page.getByLabel("Search jobs").fill("Quayside");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(bar(page)).toContainText("1 job selected · 1 not on this page");
    await page.goBack();
    const every = page.getByRole("checkbox", { name: "Select all on page" });
    await every.click();
    await expect(bar(page)).toContainText("4 jobs selected");
    await every.click();
    await expect(bar(page)).toHaveCount(0);
    await every.click();
    await bar(page).getByRole("button", { name: "Clear selection" }).click();
    await expect(first).not.toBeChecked();
    await every.click();
    await expect(bar(page)).toHaveCSS("opacity", "1");
    await shot(page, "bulk-selected", info.project.name);

    const before = fixture("calls").calls;
    await reviewSelection(page);
    await expect(review(page)).toContainText("4 new CVs · 0 reused");
    await create(page).click();
    await expect(page).toHaveURL(/\/jobs\/bulk\/[\w-]+$/);
    const packUrl = new URL(page.url()).pathname;
    await expect(page.getByText("4 of 4 CVs ready")).toBeVisible();
    await expect(page.getByTestId("pack-item").getByText("Ready", { exact: true })).toHaveCount(4);
    expect(fixture("calls").calls).toBe(before + 4);
    await expect(card(page, "Slipway planner")).toContainText("Cover letter requested");
    await expect(card(page, "Slipway reporting officer")).toContainText("Check document instructions");
    await expect(card(page, "Slipway analyst").getByRole("link", { name: /^Apply for/ })).toHaveAttribute("href", "https://careers.example/apply/0");
    await expect(card(page, "Slipway analyst").getByRole("link", { name: /^Apply for/ })).toHaveAttribute("target", "_blank");
    await shot(page, "bulk-pack", info.project.name);

    const pack = await (await page.request.get(`/api${packUrl.replace("/jobs/bulk", "/bulk-apply")}`)).json() as BulkPack;
    expect(pack.running).toBe(false);
    expect(pack.items.map(i => [i.status, i.document?.errors, i.document?.draft])).toEqual(Array(4).fill(["ready", 0, 1]));

    const word1 = await page.request.get((await page.getByRole("link", { name: "Word CV for Slipway analyst", exact: true }).getAttribute("href"))!);
    expect(word1.headers()["cache-control"]).toBe("no-store");
    expect(unzip(await word1.body()).map(f => f.name)).toContain("word/document.xml");
    const pdf = await download(page, page.getByRole("link", { name: "PDF CV for Slipway analyst", exact: true }));
    expect(pdf.name).toBe("Alex-Example-CV-Lagan-Data.pdf");
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    const all = await download(page, page.getByRole("link", { name: "Download all ready CVs (PDF .zip)" }));
    expect(all.name).toMatch(/^Tailored-CVs-\d{4}-\d\d-\d\d-PDF\.zip$/);
    const files = unzip(all.data);
    expect(files.map(f => f.name)).toEqual([
      "Alex-Example-CV-Lagan-Data.pdf", "Alex-Example-CV-Lagan-Data_2.pdf", "Alex-Example-CV-Quay-Health-and-Social-Care.pdf", "Alex-Example-CV-Foyle-Works.pdf",
    ]);
    for (const file of files) {
      expect(file.data.subarray(0, 5).toString()).toBe("%PDF-");
      expect(file.data.length).toBeGreaterThan(5000);
    }
    const word = unzip((await download(page, page.getByRole("link", { name: "Download all ready CVs (Word .zip)" }))).data);
    expect(word).toHaveLength(4);
    expect(unzip(word[0]!.data).map(f => f.name)).toContain("word/document.xml");
    expect((await page.request.get(`/api${packUrl.replace("/jobs/bulk", "/bulk-apply")}/zip?format=txt`)).status()).toBe(400);

    // One click records the application and the exact CV.
    await page.getByRole("button", { name: "Mark as applied: Slipway analyst", exact: true }).click();
    const applied = card(page, "Slipway analyst");
    await expect(applied.getByRole("link", { name: "Applied" })).toBeVisible();
    await expect(applied.getByRole("button", { name: /Mark as applied/ })).toHaveCount(0);
    await page.reload();
    await expect(applied.getByRole("link", { name: "Applied" })).toBeVisible();
    await applied.getByRole("link", { name: "Slipway analyst", exact: true }).click();
    await expect(page.locator("#application-settings").getByText("Applied", { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel("Applied on")).not.toHaveValue("");
    await page.getByRole("main").getByRole("link", { name: "Bulk apply pack" }).click();
    await expect(page).toHaveURL(new RegExp(`${packUrl}$`));

    // An unsupported statement holds back that CV only, until it is reviewed. Links from before the change stop working too.
    const flagged = card(page, "Slipway planner");
    const stale = new URL((await flagged.getByRole("link", { name: /^PDF/ }).getAttribute("href"))!, page.url());
    fixture("flag", "Slipway planner");
    const outdated = await page.request.get(stale.href);
    expect([outdated.status(), await outdated.text()]).toEqual([409, expect.stringContaining("has changed")]);
    stale.searchParams.delete("rev");
    const unsafe = await page.request.get(stale.href);
    expect([unsafe.status(), await unsafe.text()]).toEqual([409, expect.stringContaining("Fix or confirm the statements")]);
    stale.searchParams.set("format", "txt");
    expect((await page.request.get(stale.href)).status()).toBe(400);
    const packId = packUrl.split("/").pop()!;
    expect((await page.request.get(`/api/bulk-apply/${packId}/documents/missing`)).status()).toBe(404);
    // The editor shows the flags, so its own export is still allowed.
    const documentId = stale.pathname.split("/").pop()!;
    expect((await page.request.get(`/api/documents/${documentId}/export?format=txt`)).status()).toBe(200);
    await page.reload();
    await expect(flagged.getByText("Ready · 1 to check")).toBeVisible();
    await expect(flagged.getByRole("link", { name: /^(PDF|Word)/ })).toHaveCount(0);
    await expect(flagged.getByRole("button", { name: /Mark as applied/ })).toHaveCount(0);
    expect(unzip((await download(page, page.getByRole("link", { name: "Download all ready CVs (Word .zip)" }))).data)).toHaveLength(3);
    await shot(page, "bulk-pack-flagged", info.project.name);
    await flagged.getByRole("link", { name: /Review & fix CV/ }).click();
    await page.getByRole("button", { name: "It's accurate" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "← Bulk apply pack" }).click();
    await expect(flagged.getByText("Ready", { exact: true })).toBeVisible();

    // Progress arrives without reloading, and a failure can be retried in place.
    fixture("running", "Slipway reporting officer");
    await page.reload();
    const reporting = card(page, "Slipway reporting officer");
    await expect(reporting.getByText("Tailoring CV…")).toBeVisible();
    await expect(page.getByText("Generating tailored CVs… 3 of 4 ready")).toBeVisible();
    await page.evaluate(() => { document.body.dataset.sameDocument = "yes"; });
    await shot(page, "bulk-pack-running", info.project.name);
    fixture("failed", "Slipway reporting officer");
    await expect(reporting.getByText("Failed", { exact: true })).toBeVisible();
    await expect(reporting).toContainText("rate limit");
    await expect(page.getByText("3 of 4 CVs ready")).toBeVisible();
    await shot(page, "bulk-pack-failed", info.project.name);
    await reporting.getByRole("button", { name: /^Retry/ }).click();
    await expect(review(page)).toContainText("1 new CV · 0 reused");
    await review(page).getByRole("button", { name: "Confirm retry" }).click();
    await expect(page.getByText("4 of 4 CVs ready")).toBeVisible();
    expect(await page.evaluate(() => document.body.dataset.sameDocument)).toBe("yes");

    await page.getByRole("link", { name: "All bulk packs" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Slipway analyst, Slipway reporting officer and 2 more" })).toContainText("4 of 4 written");
    await expect(page.getByText("1 applied")).toBeVisible();
    await shot(page, "bulk-packs", info.project.name);

    // A partial or long advert can still contain a writing request. Check
    // the current advert even when the pack was made before the change.
    fixture("warnings");
    const cases = pack.items.map(({ title, jobId }) => ({
      title, jobId, partial: /analyst|reporting/.test(title), requested: /reporting|steward/.test(title),
    }));
    for (const [path, name] of [[packUrl, "bulk"], ["/jobs?q=Slipway&view=all", "jobs"]] as const) {
      await page.goto(path);
      for (const { title, partial, requested } of cases) {
        const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title, exact: true }) });
        await expect(row.getByText(partial ? "Incomplete advert" : "Long advert", { exact: true })).toBeVisible();
        await expect(row.getByText("Check letter or statement")).toHaveCount(requested ? 1 : 0);
        await expect(row.getByText("Check document instructions")).toHaveCount(0);
        if (name === "bulk" && partial) {
          await expect(row.getByRole("link", { name: "Check full advert" })).toBeVisible();
          await expect(row.getByRole("link", { name: /^(PDF|Word|Apply for)/ })).toHaveCount(0);
          await expect(row.getByRole("button", { name: /Mark as applied/ })).toHaveCount(0);
        }
      }
      await shot(page, `${name}-advert-warnings`, info.project.name);
      const desktop = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: 844 });
      await fits(page);
      await shot(page, `${name}-advert-warnings-phone`, info.project.name);
      await page.setViewportSize(desktop);
    }
    for (const { jobId, partial, requested } of cases) {
      await page.goto(`/jobs/${jobId}`);
      const documents = page.locator("#documents");
      await expect(documents).toContainText(partial ? "Incomplete advert." : "long advert");
      await expect(documents.getByText(/Check the requested letter or statement/)).toHaveCount(requested ? 1 : 0);
      await expect(documents).not.toContainText("Auto-apply will skip");
    }
  } finally {
    fixture("clean");
  }
});

test("bulk apply: phone layout, dark mode and reusing existing CVs", async ({ page }, info) => {
  fixture("seed");
  try {
    await login(page);
    const steward = "Slipway data steward with a long title that has to wrap on a phone";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/jobs?q=Slipway");
    await select(page, "Slipway analyst").check();
    await select(page, "Slipway planner").check();
    await expect(page).toHaveURL(/\/jobs\?q=Slipway$/);
    const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await above(bar(page), nav);
    await receivesTap(bar(page).getByRole("button", { name: /^Bulk apply/ }));
    await page.getByRole("button", { name: "Save Slipway reporting officer" }).click();
    const undo = page.getByRole("button", { name: "Undo" });
    await receivesTap(undo);
    await above(undo, bar(page));
    await fits(page);
    // Fixed elements are easier to judge in the visible screen than in a full-page capture.
    await page.screenshot({ path: info.outputPath("phone-selected.png"), caret: "initial" });
    await undo.click();
    await expect(page.getByText("Change undone.")).toBeVisible();
    await expect(bar(page)).toContainText("2 jobs selected");
    await expect(select(page, "Slipway analyst")).toBeChecked();
    // The last row can be scrolled clear of the bar.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await above(page.getByRole("listitem").filter({ hasText: "Slipway data steward" }), bar(page));

    await reviewSelection(page);
    await create(page).click();
    await expect(page.getByText("2 of 2 CVs ready")).toBeVisible();
    await fits(page);
    await shot(page, "bulk-pack-phone", info.project.name);
    await page.getByRole("button", { name: "Mark as applied: Slipway planner" }).click();
    await expect(card(page, "Slipway planner").getByRole("link", { name: "Applied" })).toBeVisible();

    // Both of these already have a CV now, so reusing them needs no more AI calls.
    const calls = fixture("calls").calls;
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/jobs?q=Slipway&view=all");
    // A recruiter call with no advert is listed, but there is nothing to tailor a CV to.
    await expect(page.getByRole("link", { name: "Slipway recruiter call" })).toBeVisible();
    await expect(select(page, "Slipway recruiter call")).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Select all on page" }).check();
    await expect(bar(page)).toContainText("4 jobs selected");
    await reviewSelection(page);
    await review(page).getByLabel("Reuse existing CVs (2)").check();
    await expect(review(page)).toContainText("2 new CVs · 2 reused");
    await review(page).getByLabel("Reuse CV for Slipway analyst").uncheck();
    await expect(review(page)).toContainText("3 new CVs · 1 reused");
    await review(page).getByLabel("Reuse CV for Slipway analyst").check();
    await expect(review(page)).toContainText("2 new CVs · 2 reused");
    await fits(page);
    await page.screenshot({ path: info.outputPath("phone-selected-dark.png"), caret: "initial" });
    await create(page).click();
    await expect(page.getByText("4 of 4 CVs ready")).toBeVisible();
    expect(fixture("calls").calls).toBe(calls + 2);
    fixture("flag", "Slipway planner");
    fixture("failed", "Slipway analyst");
    // An earlier submission is never replaced from here, and an uncertain automatic one is flagged before Apply.
    fixture("moved-back", "Slipway reporting officer");
    fixture("auto-applied", steward);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.reload();
      await expect(page.getByText("3 of 4 CVs ready")).toBeVisible();
      await expect(page.getByText("1 to check · 1 not written · 1 applied")).toBeVisible();
      const recorded = card(page, "Slipway reporting officer");
      await expect(recorded.getByText(/already recorded/)).toBeVisible();
      await expect(recorded.getByRole("button", { name: /Mark as applied/ })).toHaveCount(0);
      await expect(recorded.getByRole("link", { name: /^Update application/ })).toHaveAttribute("href", /#application-settings$/);
      const uncertain = card(page, steward);
      await expect(uncertain.getByText("Check NIJobs", { exact: true })).toBeVisible();
      await above(uncertain.getByText(/may have received this application/), uncertain.getByRole("link", { name: /^Apply for/ }));
      await fits(page);
      await shot(page, `bulk-pack-dark-${width}`, info.project.name);
    }
    await page.goto("/jobs/bulk");
    await fits(page);
    await expect(page.getByRole("link", { name: /Slipway/ })).toHaveCount(2);
    await shot(page, "bulk-packs-dark", info.project.name);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goBack();
    await expect(page.getByText("Check NIJobs", { exact: true })).toBeVisible();
    await shot(page, "bulk-pack-notices", info.project.name);
    fixture("no-ai", "Slipway reporting officer");
    await page.reload();
    const held = card(page, "Slipway reporting officer");
    await expect(held.getByText("Writing on hold")).toBeVisible();
    await expect(held.getByText("Check letter or statement")).toBeVisible();
    await expect(held.getByRole("link", { name: /^(PDF|Word|Apply for)/ })).toHaveCount(0);
    await expect(held.getByRole("button", { name: /Mark as applied/ })).toHaveCount(0);
    await shot(page, "bulk-writing-hold", info.project.name);
    await page.setViewportSize({ width: 320, height: 844 });
    await fits(page);
    await shot(page, "bulk-writing-hold-phone", info.project.name);
    await held.getByRole("link", { name: "Check writing rules" }).click();
    await expect(page.getByText(/outside help before drafting/)).toBeVisible();
    await expect(page.locator("#documents")).toContainText("Check the requested letter or statement");

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/jobs?q=Slipway&view=all");
    await page.getByRole("checkbox", { name: "Select all on page" }).check();
    await expect(bar(page)).toHaveCSS("opacity", "1");
    await fits(page);
    await page.screenshot({ path: info.outputPath("desktop-selected-dark.png"), caret: "initial" });
  } finally {
    fixture("clean");
  }
});

test("bulk apply: retrying a deleted reuse-only CV needs a fresh review before writing", async ({ page }, info) => {
  const { calls } = fixture("review");
  const title = "Bayline officer 1";
  try {
    await login(page);
    fixture("add-cv", title);
    await page.goto("/jobs?q=Bayline&sort=score");
    await select(page, title).check();
    await reviewSelection(page);
    await review(page).getByLabel(`Reuse CV for ${title}`, { exact: true }).check();
    await create(page).click();
    const item = card(page, title);
    await expect(item.getByText("Ready", { exact: true })).toBeVisible();
    const url = page.url();
    fixture("delete-cv", title);
    await page.reload();
    const retry = item.getByRole("button", { name: /^Retry/ });
    await retry.click();
    const dialog = review(page);
    await expect(dialog).toContainText("1 new CV · 0 reused");
    await expect(dialog).toContainText("Mock AI is on");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(item.getByText("This CV was deleted.")).toBeVisible();
    expect(fixture("calls").calls).toBe(calls);
    await retry.click();
    const confirm = dialog.getByRole("button", { name: "Confirm retry" });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await receivesTap(confirm);
      await fits(page);
      await shot(page, `bulk-retry-${width}`, info.project.name);
    }
    await confirm.click();
    await expect(item.getByText("Ready", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(url);
    expect(fixture("calls").calls).toBe(calls + 1);
  } finally {
    fixture("clean");
  }
});

test("bulk apply: review across pages and filters, remove expired jobs and catch a deleted CV before spending", async ({ page }, info) => {
  const { calls } = fixture("review");
  try {
    await login(page);
    await page.goto("/jobs?q=Bayline&sort=score");
    for (const n of [1, 2, 3]) await select(page, `Bayline officer ${n}`).check();
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await select(page, "Bayline officer 26").check();
    await page.getByLabel("Search jobs").fill("No matches here");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(bar(page)).toContainText("4 jobs selected · 4 not on this page");

    // A fresh CV became available on the first page while browsing the second.
    fixture("add-cv", "Bayline officer 1");
    await reviewSelection(page);
    const dialog = review(page);
    await expect(dialog.getByRole("listitem")).toHaveCount(4);
    await expect(dialog).toContainText("Closing date passed");
    await expect(create(page)).toBeDisabled();
    await dialog.getByLabel("Reuse CV for Bayline officer 1", { exact: true }).check();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await fits(page);
      expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await receivesTap(dialog.getByRole("button", { name: "Remove unavailable (1)" }));
      await page.screenshot({ path: info.outputPath(`review-${width}.png`), caret: "initial" });
    }
    await dialog.getByRole("button", { name: "Remove unavailable (1)" }).click();
    await dialog.getByRole("button", { name: "Remove Bayline officer 3 from selection" }).click();
    await expect(dialog).toContainText("1 new CV · 1 reused");
    await expect(create(page)).toBeEnabled();

    fixture("delete-cv", "Bayline officer 1");
    await create(page).click();
    await expect(dialog.getByRole("alert")).toContainText("changed");
    expect(fixture("calls").calls).toBe(calls);
    await page.screenshot({ path: info.outputPath("review-stale-390.png"), caret: "initial" });

    fixture("no-ai", "Bayline officer 26");
    await dialog.getByRole("button", { name: "Review again" }).click();
    await expect(dialog).toContainText("outside help");
    await expect(create(page)).toBeDisabled();
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Remove unavailable (1)" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(bar(page)).toContainText("1 job selected · 1 not on this page");
    fixture("add-cv", "Bayline officer 1");
    // Only the separate application link still matches a deleted job's unresolved submission.
    fixture("lost-receipt", "Bayline officer 1");
    await reviewSelection(page);
    const uncertain = "NIJobFinder may have received this application.";
    await expect(dialog).toContainText(uncertain);
    await dialog.getByLabel("Reuse CV for Bayline officer 1").check();
    await expect(dialog).toContainText("No AI calls needed.");
    await page.screenshot({ path: info.outputPath("review-receipt-390.png"), caret: "initial" });
    await create(page).click();
    await expect(page.getByText("1 of 1 CV ready")).toBeVisible();
    const item = card(page, "Bayline officer 1");
    await expect(item).toContainText(uncertain);
    await above(item.getByText(uncertain, { exact: false }), item.getByRole("link", { name: /^Apply for/ }));
    await item.getByRole("link", { name: "Bayline officer 1", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Bayline officer 1", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "NIJobFinder auto-apply" })).toBeVisible();
    await expect(page.getByText("Check NIJobFinder", { exact: true })).toBeVisible();
    await expect(page.getByText(uncertain, { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "I confirmed it was sent" })).toHaveCount(0);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await fits(page);
      await page.screenshot({ path: info.outputPath(`job-receipt-${width}.png`), caret: "initial" });
    }
    expect(fixture("calls").calls).toBe(calls);
  } finally {
    fixture("clean");
  }
});
