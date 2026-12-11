import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Capture } from "../../src/lib/capture";
import { expect, login, shot, test } from "./helpers";

// Loads the real extension (unzipped from the app's own download) into headless Chromium and
// drives it against pages served from fake job sites.

const ADVERT = `About the role
Acme Analytics is hiring a Senior Data Analyst to lead reporting for our Belfast office.
You will build Power BI dashboards, write SQL against our warehouse and present insight to directors.
Essential: SQL, Power BI, stakeholder communication. Desirable: dbt, Azure.
Hybrid working, two days a week in Belfast city centre. Salary £45,000 to £52,000.`;

const STRUCTURED_PAGE = `<!doctype html><html><head><title>Senior Data Analyst | Acme Careers</title>
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "JobPosting",
  title: "Senior Data Analyst",
  description: ADVERT.replace(/\n/g, "<br>"),
  hiringOrganization: { "@type": "Organization", name: "Acme Analytics" },
  jobLocation: { "@type": "Place", address: { addressLocality: "Belfast", addressRegion: "Northern Ireland", addressCountry: "GB" } },
  datePosted: "2026-10-28",
})}</script></head>
<body><nav>Home · Careers · Contact</nav><main><h1>Senior Data Analyst</h1><p>${ADVERT.replace(/\n/g, "</p><p>")}</p></main></body></html>`;

const SELECTION = `We're looking for a Reporting Analyst to own our weekly KPI pack.
You'll automate reporting in Python and SQL, and look after our Power BI estate.
Must have: SQL, Python. Nice to have: Power BI, Azure Data Factory.
This is a permanent role with flexible hours.`;

const BOARD_PAGE = `<!doctype html><html><head><title>Reporting Analyst - Ulster Widgets | Board</title></head>
<body><header>Board · Sign in · Post a job</header>
<aside><ul><li>Other job: Barista</li><li>Other job: Driver</li></ul></aside>
<div class="job"><h1>Reporting Analyst</h1><div class="company-name">Ulster Widgets</div><div class="job-location">Belfast</div>
<div id="jobDescriptionText"><p id="advert">${SELECTION.replace(/\n/g, " ")}</p><p>Recommended for you: 40 more jobs.</p></div></div></body></html>`;

const MIXED_PAGE = fs.readFileSync(new URL("./fixtures/mixed-job-page.html", import.meta.url), "utf8");
const EMBED_PAGE = `<!doctype html><html><head><title>Apply | Acme Careers</title></head><body><h1>Apply for Senior Data Analyst</h1>
<iframe src="https://forms.ats.test/acme/123" width="600" height="400" title="Application form"></iframe></body></html>`;
const APPLY_PAGE = fs.readFileSync(new URL("./fixtures/application-form.html", import.meta.url), "utf8");
const CAPTURE_SCRIPT = fs.readFileSync(new URL("../../extension/capture.js", import.meta.url), "utf8");
const capturePage = (page: Page) => page.evaluate<Capture & { source: string }>(CAPTURE_SCRIPT);

async function select(page: Page, selector: string) {
  await page.locator(selector).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
}

async function selectAdvertText(page: Page) {
  await page.locator("#selected-advert").evaluate((el) => {
    const title = el.querySelector("h1")!.firstChild!;
    const location = el.querySelector(".job-location")!.firstChild!;
    const range = document.createRange();
    range.setStart(title, 0);
    range.setEnd(location, location.textContent!.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
}

test("selection identity comes only from highlighted elements", async ({ page }) => {
  await page.route("https://mixed.board.test/**", (r) => r.fulfill({ contentType: "text/html", body: MIXED_PAGE }));
  await page.goto("https://mixed.board.test/jobs/selected");

  // Execute the shipped capture script in a real browser, without supplying corrected fields.
  await select(page, "#selected-advert");
  const selected = await capturePage(page);
  expect(selected.selection).toBe(true);
  expect(selected.source).toBe("selection");
  expect(selected.fields).toEqual({ title: "Research Engineer", company: "Harbour Labs", location: "Derry" });
  expect(selected.text).toContain("develop research prototypes");
  expect(selected.text).not.toContain("Acme Analytics");

  // Mouse selections can begin/end inside text nodes, with all heading/label text
  // highlighted but the enclosing element boundaries outside the range.
  await selectAdvertText(page);
  expect((await capturePage(page)).fields).toEqual({ title: "Research Engineer", company: "Harbour Labs", location: "Derry" });

  // Omitting even the last character of the location must leave that field blank.
  await page.evaluate(() => {
    const range = getSelection()!.getRangeAt(0);
    range.setEnd(range.endContainer, range.endOffset - 1);
  });
  expect((await capturePage(page)).fields).toEqual({ title: "Research Engineer", company: "Harbour Labs", location: "" });

  // Highlighting only the description must not pull identity from neighbouring headings,
  // document.title or JSON-LD. The user can fill the blanks or let extraction infer them.
  await select(page, "#selected-description");
  const description = await capturePage(page);
  expect(description.selection).toBe(true);
  expect(description.fields).toEqual({ title: "", company: "", location: "" });

  // A partial heading isn't a confirmed title either.
  await page.locator("#selected-advert").evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.querySelector("h1")!.firstChild!, 9);
    range.setEndAfter(el.lastElementChild!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  expect((await capturePage(page)).fields).toEqual({ title: "", company: "Harbour Labs", location: "Derry" });

  // Without a qualifying selection, retain the page's legitimate structured-data path.
  await page.evaluate(() => getSelection()!.removeAllRanges());
  const structured = await capturePage(page);
  expect(structured.selection).toBe(false);
  expect(structured.source).toBe("structured");
  expect(structured.fields).toEqual({ title: "Senior Data Analyst", company: "Acme Analytics", location: "Belfast, Northern Ireland" });
});

/** Chrome derives an unpacked extension's ID from the manifest "key", so the test can predict it. */
function extensionKey() {
  const { publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const der = publicKey.export({ type: "spki", format: "der" });
  const id = [...crypto.createHash("sha256").update(der).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
  return { key: der.toString("base64"), id };
}

function watch(p: Page, errors: string[], allow: RegExp[] = []) {
  p.on("console", (m) => {
    if (m.type() === "error" && !allow.some((a) => a.test(m.text()))) errors.push(`console: ${m.text()}`);
  });
  p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  p.on("requestfailed", (r) => {
    const failure = r.failure()?.errorText ?? "";
    if (!failure.includes("ERR_ABORTED")) errors.push(`requestfailed: ${r.method()} ${r.url()} ${failure}`);
  });
  p.on("response", (r) => {
    if (r.status() >= 500) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
}

test("browser extension: connect, capture from any site, revoke", async ({ page, baseURL }, info) => {
  test.setTimeout(150_000);
  const project = info.project.name;

  // Unauthenticated callers get nothing; CORS is only offered to extension origins.
  const anon = page.request;
  expect((await anon.get("/api/extension/download")).status()).toBe(401);
  expect((await anon.get("/api/extension/status")).status()).toBe(401);
  expect((await anon.post("/api/extension/capture", { data: {} })).status()).toBe(401);
  expect((await anon.get("/api/extension/autofill")).status()).toBe(401);
  expect((await anon.post("/api/extension/autofill", { data: {} })).status()).toBe(401);
  const pre = await anon.fetch("/api/extension/capture", { method: "OPTIONS", headers: { Origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop" } });
  expect(pre.status()).toBe(204);
  expect(pre.headers()["access-control-allow-origin"]).toBe("chrome-extension://abcdefghijklmnopabcdefghijklmnop");
  const evil = await anon.fetch("/api/extension/status", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
  expect(evil.headers()["access-control-allow-origin"]).toBeUndefined();

  // Create a connection code and download the extension from Settings.
  await login(page);
  await page.goto("/settings?tab=extension");
  await expect(page.getByRole("heading", { name: "Save jobs from any site" })).toBeVisible();
  await expect(page.getByText("No browsers connected yet.")).toBeVisible();
  await page.getByLabel("Name this browser").fill("Test Chrome");
  await expect(page.getByLabel("Also let it fill in application forms")).toBeChecked();
  await page.getByRole("button", { name: "Create connection code" }).click();
  const codeBox = page.getByLabel("Connection code");
  await expect(codeBox).toHaveValue(new RegExp(`^${baseURL}#jobs_ext_[\\w-]{43}$`));
  const code = await codeBox.inputValue();
  await expect(page.getByText("not used yet")).toBeVisible();
  await expect(page.getByText("Saves jobs · fills forms")).toBeVisible();
  await shot(page, "settings-extension", project);

  const download = await page.request.get("/api/extension/download");
  expect(download.status()).toBe(200);
  expect(download.headers()["content-disposition"]).toMatch(/jobs-extension-\d+\.\d+\.\d+\.zip/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-ext-e2e-"));
  fs.writeFileSync(path.join(tmp, "ext.zip"), await download.body());
  execFileSync("unzip", ["-q", path.join(tmp, "ext.zip"), "-d", tmp]);
  const extDir = path.join(tmp, "jobs-extension");
  // Test-only manifest changes: a fixed ID, and up-front host access standing in for the
  // activeTab grant a real toolbar click gives (headless tests can't click the toolbar).
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  const { key, id } = extensionKey();
  fs.writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify({ ...manifest, key, host_permissions: ["<all_urls>"] }));

  let ctx: BrowserContext | undefined;
  const errors: string[] = [];
  try {
    ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), {
      channel: "chromium",
      headless: true,
      viewport: { width: 1280, height: 900 },
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    });
    await ctx.route("https://careers.acme.test/**", (r) =>
      r.fulfill({ contentType: "text/html", body: new URL(r.request().url()).pathname.endsWith("/apply") ? APPLY_PAGE : new URL(r.request().url()).pathname.endsWith("/embedded") ? EMBED_PAGE : STRUCTURED_PAGE }),
    );
    // Stands in for an embedded ATS form; it has no fields, as an unreadable cross-origin frame would.
    await ctx.route("https://forms.ats.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><p>Loading application…</p>" }));
    await ctx.route("https://jobs.board.test/**", (r) => r.fulfill({ contentType: "text/html", body: BOARD_PAGE }));
    await ctx.route("https://mixed.board.test/**", (r) => r.fulfill({ contentType: "text/html", body: MIXED_PAGE }));
    const ext = `chrome-extension://${id}`;

    // Before connecting, the popup asks you to connect.
    const popup = await ctx.newPage();
    watch(popup, errors, [/401 \(Unauthorized\)/]);
    await popup.setViewportSize({ width: 360, height: 560 });
    await popup.goto(`${ext}/popup.html`);
    await expect(popup.getByRole("button", { name: "Connect to Jobs" })).toBeVisible();

    // Connect with the code.
    const options = await ctx.newPage();
    watch(options, errors, [/401 \(Unauthorized\)/]); // the deliberate wrong-code attempt
    await options.goto(`${ext}/options.html`);
    await options.getByLabel("Connection code").fill("not a code");
    await options.getByRole("button", { name: "Connect" }).click();
    await expect(options.getByText("That doesn't look like a connection code")).toBeVisible();
    await options.getByLabel("Connection code").fill(code.replace(/.$/, "x"));
    await options.getByRole("button", { name: "Connect" }).click();
    await expect(options.getByText("Jobs didn't accept that code")).toBeVisible();
    await options.getByLabel("Connection code").fill(code);
    await options.getByRole("button", { name: "Connect" }).click();
    await expect(options.getByText("Connected to Jobs as “Test Chrome”")).toBeVisible();
    await expect(options.getByText(baseURL!)).toBeVisible();
    await shot(options, "extension-options", project);

    type Chrome = { tabs: { query(q: { url: string }): Promise<{ id?: number }[]> } };
    const tabIdFor = (urlPattern: string) => options.evaluate(async (u) => (await (globalThis as unknown as { chrome: Chrome }).chrome.tabs.query({ url: u }))[0]!.id!, urlPattern);

    // 1. A careers page with structured JobPosting data.
    const site = await ctx.newPage();
    watch(site, errors);
    await site.goto("https://careers.acme.test/jobs/123?utm_source=linkedin");
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://careers.acme.test/*")}`);
    await expect(popup.getByLabel("Job title")).toHaveValue("Senior Data Analyst");
    await expect(popup.getByLabel("Employer")).toHaveValue("Acme Analytics");
    await expect(popup.getByLabel("Location")).toHaveValue("Belfast, Northern Ireland");
    await expect(popup.getByText("Job data found")).toBeVisible();
    await shot(popup, "extension-popup-form", project);
    await popup.getByRole("button", { name: "Save to Jobs" }).click();
    await expect(popup.getByText("Saved to Jobs.")).toBeVisible();
    await expect(popup.getByRole("heading", { name: "Senior Data Analyst" })).toBeVisible();
    await expect(popup.getByText("Acme Analytics · Belfast, Northern Ireland")).toBeVisible();
    await shot(popup, "extension-popup-saved", project);

    // Opening it again on the same advert recognises it (tracking parameters ignored).
    await site.goto("https://careers.acme.test/jobs/123?utm_source=email#top");
    await popup.reload();
    await expect(popup.getByText("This job is already in Jobs.")).toBeVisible();
    await expect(popup.getByText("Saved", { exact: true })).toBeVisible();
    await shot(popup, "extension-popup-existing", project);

    // 2. A board page with no structured data: highlight only the description, enter identity, save.
    const board = await ctx.newPage();
    watch(board, errors);
    await board.goto("https://jobs.board.test/jobs?vjk=abc123&q=analyst");
    await select(board, "#advert");
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://jobs.board.test/*")}`);
    await expect(popup.getByLabel("Job title")).toHaveValue("");
    await expect(popup.getByLabel("Employer")).toHaveValue("");
    await expect(popup.getByLabel("Location")).toHaveValue("");
    await expect(popup.getByText("Your selection")).toBeVisible();
    await popup.getByLabel("Job title").fill("Reporting Analyst");
    await popup.getByLabel("Employer").fill("Ulster Widgets");
    await popup.getByLabel("Location").fill("Belfast (hybrid)");
    await popup.getByRole("button", { name: "Save to Jobs" }).click();
    await expect(popup.getByText("Saved to Jobs.")).toBeVisible();
    await expect(popup.getByText("Ulster Widgets · Belfast (hybrid)")).toBeVisible();

    // Both jobs are in the app; the board job has the selected advert only, not the page clutter.
    await page.goto("/jobs?view=saved");
    await expect(page.getByRole("link", { name: "Senior Data Analyst" }).first()).toBeVisible();
    await page.getByRole("link", { name: "Reporting Analyst" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Reporting Analyst" })).toBeVisible();
    await expect(page.getByText("Belfast (hybrid)").first()).toBeVisible();
    await expect(page.getByText("own our weekly KPI pack").first()).toBeVisible();
    await expect(page.getByText("Recommended for you")).toHaveCount(0);
    await expect(page.getByText("Other job: Barista")).toHaveCount(0);

    // 3. The page's first JSON-LD and visible heading describe a different vacancy.
    // Save the highlighted advert through the real extension without correcting any field.
    const mixed = await ctx.newPage();
    watch(mixed, errors);
    await mixed.goto("https://mixed.board.test/jobs/selected");
    await selectAdvertText(mixed);
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://mixed.board.test/*")}`);
    await expect(popup.getByText("Your selection")).toBeVisible();
    await expect(popup.getByLabel("Job title")).toHaveValue("Research Engineer");
    await expect(popup.getByLabel("Employer")).toHaveValue("Harbour Labs");
    await expect(popup.getByLabel("Location")).toHaveValue("Derry");
    await shot(popup, "extension-popup-selection", project);
    await popup.getByRole("button", { name: "Save to Jobs" }).click();
    await expect(popup.getByText("Saved to Jobs.")).toBeVisible();
    await expect(popup.getByRole("heading", { name: "Research Engineer" })).toBeVisible();
    await expect(popup.getByText("Harbour Labs · Derry")).toBeVisible();
    await page.goto("/jobs?view=saved");
    await page.getByRole("link", { name: "Research Engineer" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Research Engineer" })).toBeVisible();
    await expect(page.getByText("Harbour Labs").first()).toBeVisible();
    await expect(page.getByText("Derry").first()).toBeVisible();
    await expect(page.getByText("develop research prototypes").first()).toBeVisible();
    await expect(page.getByText("Acme Analytics")).toHaveCount(0);

    // 4. Fill the advert's application form. The saved job is found from the /apply URL; contact
    // fields come from the profile, the open question from the CV, and sensitive fields are left alone.
    const apply = await ctx.newPage();
    watch(apply, errors);
    await apply.goto("https://careers.acme.test/jobs/123/apply");
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://careers.acme.test/jobs/123/apply")}`);
    await expect(popup.getByText("Application form on this page").filter({ visible: true })).toBeVisible();
    await popup.getByRole("button", { name: "Fill this application" }).click();
    await expect(popup.getByRole("heading", { name: "Fill this application" })).toBeVisible();
    await expect(popup.locator("#fill-job option:checked")).toHaveText("Senior Data Analyst — Acme Analytics (this page)");
    const choice = popup.getByRole("combobox", { name: "Job you're applying for" });
    const selectedJob = await choice.inputValue();
    await expect(popup.locator("#fill-choice")).toHaveText("Senior Data Analyst — Acme Analytics (this page)");
    await choice.focus();
    await choice.press("Home");
    await expect(popup.locator("#fill-choice")).toHaveText("No particular job (general answers)");
    await choice.selectOption(selectedJob);
    await expect(popup.locator("#fill-choice")).toHaveText("Senior Data Analyst — Acme Analytics (this page)");
    await choice.blur();
    await expect(popup.getByText("13 fields found on this page.")).toBeVisible();
    await shot(popup, "extension-popup-fill", project);
    await popup.getByRole("button", { name: "Prepare answers" }).click();
    await expect(popup.getByRole("heading", { name: "Check before filling" })).toBeVisible();
    await expect(popup.locator("#review-job")).toContainText("Acme Analytics");
    // Ready answers are listed before "Left for you", so the first match is the applicant's own field.
    const item = (label: string) => popup.locator(".item", { has: popup.locator(".q", { hasText: label }) }).first();
    const answer = (label: string) => item(label).locator("input:not([type=checkbox]), textarea, select");
    await expect(answer("First name")).toHaveValue("Alex");
    await expect(answer("Last name")).toHaveValue("Example");
    await expect(answer("Email")).toHaveValue("alex@example.com");
    await expect(answer("Country")).toHaveValue("GB");
    await expect(answer("Do you have the right to work in the UK?")).toHaveValue("yes");
    await expect(item("Tell us about a time")).toContainText("Written from your CV");
    const written = await answer("Tell us about a time").inputValue();
    expect(written.length).toBeGreaterThan(20);
    await expect(item("Tell us about a time").locator("input[type=checkbox]")).toBeChecked();
    await expect(popup.locator("#left-summary")).toHaveText("Left for you (6)");
    await popup.locator("#left-summary").click();
    await expect(item("Gender")).toContainText("Equal-opportunities and personal questions are left for you");
    await expect(item("I agree to the privacy policy")).toContainText("Consent and declaration boxes are left for you");
    await expect(item("Cover letter")).toContainText("Write a cover letter for this job in Jobs first");
    // Editing a prepared answer must respect the page’s own character limit.
    const question = answer("Tell us about a time");
    await question.fill("a".repeat(1501));
    await expect(question).toHaveAttribute("aria-invalid", "true");
    await expect(popup.getByRole("button", { name: "Shorten or untick long answers" })).toBeDisabled();
    await question.fill(written);
    await expect(question).toHaveAttribute("aria-invalid", "false");
    // Untick the phone number: unticked answers aren't filled.
    await item("Phone").locator("input[type=checkbox]").uncheck();
    await expect(popup.getByRole("button", { name: "Fill 6 fields" })).toBeVisible();
    await expect(popup.locator("#view-review")).not.toContainText("null");
    await shot(popup, "extension-popup-review", project);
    await popup.getByRole("button", { name: "Fill 6 fields" }).click();
    await expect(popup.getByText("Filled 6 fields. Check the form, attach your CV, then submit it yourself.")).toBeVisible();

    await expect(apply.locator("#first")).toHaveValue("Alex");
    await expect(apply.locator("#last")).toHaveValue("Example");
    await expect(apply.locator("input[name=email]")).toHaveValue("alex@example.com");
    await expect(apply.locator("#phone")).toHaveValue("");
    await expect(apply.locator("#country")).toHaveValue("GB");
    await expect(apply.locator("input[name=rtw][value=yes]")).toBeChecked();
    await expect(apply.locator("textarea[name=q1]")).toHaveValue(written);
    await expect(apply.locator("#gender")).toHaveValue("");
    await expect(apply.locator("#hear")).toHaveValue("");
    await expect(apply.locator("#ec-name")).toHaveValue("");
    await expect(apply.locator("#ec-email")).toHaveValue("");
    await expect(apply.locator("input[name=consent]")).not.toBeChecked();
    // The page's own script saw every value through input/change events, and nothing was submitted.
    const pageState = JSON.parse((await apply.locator("#state").textContent())!);
    expect(pageState.submitted).toBe(false);
    expect(pageState.state).toMatchObject({ "job_application[first_name]": "Alex", "job_application[last_name]": "Example", email: "alex@example.com", country: "GB", rtw: "yes", q1: written });
    expect(pageState.state.phone).toBeUndefined();
    expect(pageState.state.gender).toBeUndefined();
    await shot(apply, "extension-application-filled", project);

    // Reopening the extension on the same form offers the answers already prepared (no second AI call).
    await popup.reload();
    await popup.getByRole("button", { name: "Check and fill answers" }).click();
    await expect(answer("Tell us about a time")).toHaveValue(written);
    // Connecting again (perhaps to another Jobs app) drops answers prepared under the old connection.
    await options.getByLabel("Connection code").fill(code);
    await options.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(options.getByText("Checking…")).toHaveCount(0);
    await expect(options.getByText("Connected to Jobs as “Test Chrome”")).toBeVisible();
    await popup.reload();
    await expect(popup.getByRole("button", { name: "Fill this application" })).toBeVisible();
    await popup.getByRole("button", { name: "Fill this application" }).click();
    await popup.getByRole("button", { name: "Prepare answers" }).click();
    await expect(popup.getByRole("heading", { name: "Check before filling" })).toBeVisible();
    await popup.reload();
    await expect(popup.getByRole("button", { name: "Check and fill answers" })).toBeVisible();
    // If the fields change (say, the next step of a form at the same URL), those answers aren't reused.
    await apply.locator("label[for=first]").evaluate((l) => (l.textContent = "Referee's first name"));
    await popup.reload();
    await expect(popup.getByRole("button", { name: "Fill this application" })).toBeVisible();
    await expect(popup.getByRole("button", { name: "Check and fill answers" })).toHaveCount(0);

    // A form embedded from another site that can't be read offers to open it on its own page.
    const embed = await ctx.newPage();
    watch(embed, errors);
    await embed.goto("https://careers.acme.test/jobs/123/embedded");
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://careers.acme.test/jobs/123/embedded")}`);
    await expect(popup.getByText("The form on this page comes from forms.ats.test").filter({ visible: true })).toBeVisible();
    await expect(popup.getByRole("button", { name: "Open the form on its own page" }).filter({ visible: true })).toBeVisible();
    await embed.close();
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://careers.acme.test/jobs/123/apply")}`);

    // With form filling turned off for this browser, the extension can't fill forms.
    await page.goto("/settings?tab=extension");
    await page.getByRole("button", { name: "Turn off form filling" }).click();
    await expect(page.getByText("Saves jobs only")).toBeVisible();
    await popup.reload();
    await expect(popup.getByText("To fill it from your profile, turn on form filling").filter({ visible: true })).toBeVisible();
    await expect(popup.getByRole("button", { name: "Fill this application" })).toHaveCount(0);

    // 5. Disconnecting in Settings stops the code working.
    await page.goto("/settings?tab=extension");
    await expect(page.getByText(/last used today/)).toBeVisible();
    await page.getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByText("No browsers connected yet.")).toBeVisible();
    await popup.goto(`${ext}/popup.html?tab=${await tabIdFor("https://careers.acme.test/*")}`);
    await expect(popup.getByText("This browser isn't connected")).toBeVisible();
    await expect(popup.getByRole("button", { name: "Connection settings" })).toBeVisible();
    await shot(popup, "extension-popup-revoked", project);
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify({ errors }, null, 2));
    await ctx?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  expect(errors, "extension console errors").toEqual([]);
});
