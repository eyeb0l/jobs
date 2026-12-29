import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, login, shot, test } from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Requires the Playwright-managed isolated database.");

function fixture(command: "seed" | "clean" | "preparing") {
  return JSON.parse(execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/fixtures/followups.ts", command], {
    encoding: "utf8",
    env: { ...process.env, JOBS_DATA_DIR: `.data/e2e-${process.env.E2E_PORT || 3247}`, JOBS_AI_PROVIDER: "mock", JOBS_KEY_FILE: "",
      JOBS_SCHEDULER: "off", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" },
  })) as { calls: number };
}

test("follow-ups: filter, download private dates, reschedule, undo and protect edits across tabs", async ({ page, request }, info) => {
  const before = fixture("seed");
  const other = await page.context().newPage();
  try {
    expect((await request.get("/api/followups?stage=followups")).status()).toBe(401);
    await login(page);
    expect((await page.request.get("/api/followups?stage=all")).status()).toBe(400);
    await page.goto("/applications");
    await page.getByRole("link", { name: "Follow-ups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Follow-ups", exact: true })).toBeVisible();
    await expect(page.getByRole("search")).toHaveCount(1);
    await expect(page.getByLabel("Filter applications")).toHaveValue("followups");
    await page.getByLabel("Search applications").fill("Wren");
    const apply = page.getByRole("button", { name: "Apply", exact: true });
    await apply.click();
    await expect(page).toHaveURL(/q=Wren&stage=followups/);
    await expect(page.getByRole("search")).toHaveCount(1);
    const roles = page.getByRole("link", { name: /^Wren/ });
    await expect(roles).toHaveText(["Wren service manager", "Wren programme officer", "Wren planning assistant"]);
    await shot(page, "followups", info.project.name);

    const calendar = page.getByRole("link", { name: "Download calendar (.ics)" });
    const response = await page.request.get((await calendar.getAttribute("href"))!);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["content-type"]).toContain("text/calendar");
    const started = page.waitForEvent("download");
    await calendar.click();
    const file = await started;
    expect(file.suggestedFilename()).toBe("jobs-follow-ups.ics");
    const contents = readFileSync(await file.path(), "utf8");
    expect(contents.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(contents).toContain("DTSTART;VALUE=DATE:20200115");
    expect(contents).toContain("Wren service manager · Coastal Trust");
    expect(contents).not.toMatch(/Private note|Phone the recruiter|Portal|Unrelated application/);

    await page.getByLabel("Filter applications").selectOption("due");
    await apply.click();
    await expect(roles).toHaveText(["Wren service manager", "Wren programme officer"]);
    await expect(page.getByRole("search")).toHaveCount(1);
    await page.getByLabel("Filter applications").selectOption("overdue");
    await apply.click();
    await expect(roles).toHaveText(["Wren service manager"]);
    const filteredFile = await page.request.get((await calendar.getAttribute("href"))!);
    expect((await filteredFile.text()).match(/BEGIN:VEVENT/g)).toHaveLength(1);
    const jobUrl = (await roles.getAttribute("href"))!;
    await other.goto(jobUrl);
    await other.getByLabel("Via", { exact: true }).fill("Pending edit");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Reschedule follow-up for Wren service manager" }).click();
    await page.getByLabel("New follow-up date for Wren service manager").fill("2099-01-22");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    const dir = process.env.E2E_ARTIFACT_DIR || "test-results";
    await page.screenshot({ path: `${dir}/screens/${info.project.name}-followups-mobile.png`, caret: "initial" });
    await page.getByRole("button", { name: "Move follow-up for Wren service manager" }).click();
    await expect(page.getByText("Follow-up moved to 22 Jan 2099.")).toBeVisible();
    await expect(roles).toHaveCount(0);
    await other.locator("#application-settings").getByRole("button", { name: "Save", exact: true }).click();
    await expect(other.getByRole("main").getByRole("alert")).toContainText("Application details changed elsewhere");
    await expect(other.getByLabel("Via", { exact: true })).toHaveValue("Pending edit");
    other.once("dialog", d => d.accept());
    await other.goto(jobUrl);
    await expect(other.getByLabel("By", { exact: true })).toHaveValue("2099-01-22");
    const undo = page.getByRole("button", { name: "Undo" });
    await undo.click();
    await expect(page.getByText("Follow-up restored.")).toBeVisible();
    await expect(roles).toHaveCount(1);
    const complete = { name: "Complete follow-up for Wren service manager" };
    await other.goto(page.url());
    await expect(other.getByRole("button", complete)).toBeVisible();
    await page.getByRole("button", complete).click();
    await expect(page.getByText("Follow-up completed.")).toBeVisible();
    await expect(roles).toHaveCount(0);
    await other.getByRole("button", complete).click();
    await expect(other.getByRole("main").getByRole("alert")).toContainText("This follow-up changed elsewhere");
    await undo.click();
    await expect(roles).toHaveCount(1);
    await page.getByRole("button", complete).click();
    await expect(roles).toHaveCount(0);

    await page.goto(jobUrl);
    const form = page.locator("#application-settings");
    await expect(form.getByLabel("Next step", { exact: true })).toHaveValue("");
    await expect(form.getByLabel("Via", { exact: true })).toHaveValue("Portal");
    await expect(form.getByLabel("Applied on")).toHaveValue("2020-01-08");
    await expect(form.getByLabel("Status", { exact: true })).toHaveValue("applied");
    await expect(page.getByText("Completed “Phone the recruiter”", { exact: false })).toHaveCount(2);
    await form.getByRole("button", { name: "Update status" }).click();
    await expect(page.getByText("Marked as applied.")).toBeVisible();
    await page.reload();
    await expect(form.getByLabel("By", { exact: true })).toHaveValue("");
    await form.getByLabel("Next step", { exact: true }).fill("Collect feedback");
    await form.getByLabel("By", { exact: true }).fill("2099-05-15");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Saved.", { exact: true })).toBeVisible();
    await page.goto("/applications?q=Wren&stage=followups");
    await expect(page.getByRole("link", { name: /Collect feedback/ })).toBeVisible();
  } finally {
    await other.close();
    expect(fixture("clean").calls).toBe(before.calls);
  }
});

test("tracker status: stale changes preserve submitted copies and drafts without starting a briefing", async ({ page }, info) => {
  const before = fixture("seed");
  const other = await page.context().newPage();
  try {
    await login(page);
    await page.goto("/applications?q=Wren");
    const jobUrl = (await page.getByRole("link", { name: "Wren service manager", exact: true }).getAttribute("href"))!;
    await page.getByLabel("Status for Wren service manager", { exact: true }).selectOption("screening");
    await other.goto(jobUrl);
    const details = other.locator("#application-settings");
    await details.getByLabel("By", { exact: true }).fill("2099-04-30");
    await details.getByRole("button", { name: "Save", exact: true }).click();
    await expect(details.getByText("Saved.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save status for Wren service manager" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("This application changed elsewhere");
    await page.goto(jobUrl);
    const form = page.locator("#application-settings");
    await expect(form.getByLabel("Status", { exact: true })).toHaveValue("applied");
    await expect(form.getByLabel("By", { exact: true })).toHaveValue("2099-04-30");
    for (const editor of [form, details]) {
      await editor.getByText("Submitted documents", { exact: true }).click();
      await editor.getByLabel("Submitted CV", { exact: true }).selectOption("paste");
      await editor.getByLabel("Submitted CV text").fill(editor === form ? "Pending wording" : "Confirmed wording");
    }
    await details.getByRole("button", { name: "Update status" }).click();
    await expect(details.getByText("Marked as applied.")).toBeVisible();
    // A note refreshes the page. The unsaved paste still belongs to the old record.
    await page.getByLabel("New note").fill("Additional correspondence");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("Note added.", { exact: true })).toBeVisible();
    await expect(form.getByLabel("Submitted CV text")).toHaveValue("Pending wording");
    await form.getByLabel("Status", { exact: true }).selectOption("screening");
    await form.getByRole("button", { name: "Update status" }).click();
    await expect(form.getByRole("alert")).toContainText("This application changed elsewhere");
    await expect(form.getByLabel("Submitted CV text")).toHaveValue("Pending wording");
    await expect(form.getByLabel("Status", { exact: true })).toHaveValue("screening");
    const name = info.project.name + "-tracker-stale";
    const dir = process.env.E2E_ARTIFACT_DIR || "test-results";
    async function captureAlert(suffix = "") {
      const alert = form.getByRole("alert");
      await alert.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(alert).toHaveCSS("opacity", "1");
      await expect(alert).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `${dir}/screens/${name}${suffix}.png`, caret: "initial" });
    }
    await captureAlert();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await captureAlert("-mobile");
    const exported = await (await page.request.get("/api/export")).json();
    const job = exported.jobs.find((item: { title: string }) => item.title === "Wren service manager");
    expect(job.application.status).toBe("applied");
    expect(job.application.events).toContainEqual(expect.objectContaining({ note: "Additional correspondence" }));
    expect(job.submittedDocuments).toEqual([expect.objectContaining({ text: "Confirmed wording" })]);
  } finally {
    await other.close();
    expect(fixture("clean").calls).toBe(before.calls);
  }
});

test("tracker status: edits made during a slow save can be saved without re-submitting the first copy", async ({ page }) => {
  const before = fixture("seed");
  try {
    await login(page);
    await page.goto("/applications?q=Wren");
    await page.getByRole("link", { name: "Wren service manager", exact: true }).click();
    const form = page.locator("#application-settings");
    await form.getByText("Submitted documents", { exact: true }).click();
    const cv = form.getByLabel("Submitted CV", { exact: true });
    const letter = form.getByLabel("Submitted cover letter", { exact: true });
    const save = form.getByRole("button", { name: "Update status" });
    await cv.selectOption("paste");
    await form.getByLabel("Submitted CV text").fill("First copy");

    const release = Promise.withResolvers<void>();
    await page.route("**/jobs/**", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      await release.promise;
      await route.fulfill({ response });
    });
    try {
      await save.click();
      await expect(form.getByRole("button", { name: "Saving…" })).toBeVisible();
      await letter.selectOption("paste");
      await form.getByLabel("Submitted cover letter text").fill("Later edit");
    } finally {
      release.resolve();
    }
    await expect(save).toBeEnabled();
    await page.unroute("**/jobs/**");
    await expect(form.getByLabel("Submitted cover letter text")).toHaveValue("Later edit");
    await expect(cv.locator("option:checked")).toHaveText("Keep recorded copy");
    async function copies() {
      const data = await (await page.request.get("/api/export")).json();
      return data.jobs.find((item: { title: string }) => item.title === "Wren service manager").submittedDocuments;
    }
    const [first] = await copies();
    expect(first).toMatchObject({ kind: "cv", text: "First copy" });
    await save.click();
    await expect(form.getByText("Marked as applied.")).toBeVisible();
    expect(await copies()).toEqual([expect.objectContaining({ kind: "cover_letter", text: "Later edit" }), first]);
  } finally {
    expect(fixture("clean").calls).toBe(before.calls);
  }
});

test("tracker status: a pending application keeps the suggested CV version through a note refresh", async ({ page }) => {
  fixture("preparing");
  const editor = await page.context().newPage();
  try {
    await login(page);
    await page.goto("/applications?q=Wren");
    const jobUrl = (await page.getByRole("link", { name: "Wren service manager", exact: true }).getAttribute("href"))!;
    await editor.goto(jobUrl);
    await editor.getByRole("button", { name: "Tailor my CV" }).click();
    await expect(editor.getByRole("heading", { name: "Tailored CV" })).toBeVisible();
    await page.goto(jobUrl);
    const form = page.locator("#application-settings");
    await form.getByLabel("Status", { exact: true }).selectOption("applied");
    const proposed = form.locator('input[name="submitted_cv"]');
    await expect(proposed).toHaveValue(/^auto\|/);
    const original = await proposed.inputValue();
    await editor.getByLabel("Data Analyst bullet 2", { exact: true }).fill("Revised after sending the original.");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor.getByText("Saved.", { exact: true })).toBeVisible();
    await page.getByLabel("New note").fill("Called the hiring manager.");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("Note added.", { exact: true })).toBeVisible();
    await expect(proposed).toHaveValue(original);
    await form.getByRole("button", { name: "Update status" }).click();
    await expect(form.getByRole("alert")).toContainText("The selected document has changed");
    const data = await (await page.request.get("/api/export")).json();
    const job = data.jobs.find((item: { title: string }) => item.title === "Wren service manager");
    expect(job.application.status).toBe("preparing");
    expect(job.submittedDocuments).toEqual([]);
    await form.getByText("Submitted documents", { exact: true }).click();
    const picker = form.getByLabel("Submitted CV", { exact: true });
    await expect(picker.locator("option:checked")).toHaveText("Selected version unavailable");
    await picker.selectOption("remove");
    await form.getByRole("button", { name: "Update status" }).click();
    await expect(form.getByText("Marked as applied.")).toBeVisible();
  } finally {
    await editor.close();
    fixture("clean");
  }
});

test("tracker details: edits during a save use that commit and still reject a change from another tab", async ({ page }) => {
  const before = fixture("seed");
  const other = await page.context().newPage();
  try {
    await login(page);
    await page.goto("/applications?q=Wren");
    await page.getByRole("link", { name: "Wren service manager", exact: true }).click();
    const form = page.locator("#application-settings");
    const save = form.getByRole("button", { name: "Save", exact: true });
    const via = form.getByLabel("Via", { exact: true });
    const step = form.getByLabel("Next step", { exact: true });
    for (const conflict of [false, true]) {
      const method = conflict ? "Post" : "Email";
      const pending = conflict ? "Prepare references" : "Check for a reply";
      await via.fill("  " + method + "  ");
      const release = Promise.withResolvers<void>(), committed = Promise.withResolvers<void>();
      await page.route("**/jobs/**", async route => {
        if (route.request().method() !== "POST") return route.continue();
        const response = await route.fetch();
        committed.resolve();
        await release.promise;
        await route.fulfill({ response });
      });
      try {
        await save.click();
        await expect(form.getByRole("button", { name: "Saving…" })).toBeVisible();
        await committed.promise;
        await step.fill(pending);
        if (conflict) {
          await other.goto(page.url());
          const details = other.locator("#application-settings");
          await expect(details.getByLabel("Via", { exact: true })).toHaveValue(method);
          await details.getByLabel("Via", { exact: true }).fill("Recruiter");
          await details.getByRole("button", { name: "Save", exact: true }).click();
          await expect(details.getByText("Saved.", { exact: true })).toBeVisible();
        }
      } finally {
        release.resolve();
      }
      await expect(save).toBeEnabled();
      await page.unroute("**/jobs/**");
      await expect(step).toHaveValue(pending);
      await save.click();
      if (conflict) {
        await expect(form.getByRole("alert")).toContainText("Application details changed elsewhere");
        await expect(step).toHaveValue(pending);
        await other.reload();
        await expect(other.getByLabel("Via", { exact: true })).toHaveValue("Recruiter");
        await expect(other.getByLabel("Next step", { exact: true })).toHaveValue("Check for a reply");
      } else {
        await expect(form.getByText("Saved.", { exact: true })).toBeVisible();
        await page.reload();
        await expect(via).toHaveValue(method);
        await expect(step).toHaveValue(pending);
      }
    }
  } finally {
    await other.close();
    expect(fixture("clean").calls).toBe(before.calls);
  }
});
