import fs from "node:fs";
import { PASSPHRASE, expect, login, signIn, shot, test } from "./helpers";

const CV_TEXT = `Alex Example
Data Analyst
Analyst with four years' experience turning messy operational data into clear reporting for busy teams in Belfast.
- Built weekly Power BI dashboards used by 40 branch managers.
- Helped with migration of reporting from Excel to SQL Server.
- Automated monthly KPI pack with Python, saving two days of manual work each month.
Skills: SQL, Power BI, Python, Excel`;

const ADVERT = `Data Analyst
Acme Analytics, Belfast (hybrid)
We are looking for a Data Analyst to join our growing team in Belfast.
Essential: SQL, Power BI, stakeholder communication. Desirable: Tableau, Azure, dbt.
Please apply with your CV and a covering letter explaining your interest.
Salary £35,000 - £42,000.`;

test.describe.configure({ mode: "serial" });

test("unauthenticated access is blocked", async ({ page, request }) => {
  await page.goto("/jobs");
  await expect(page).toHaveURL(/\/(setup|login)$/);
  expect((await request.get("/api/export")).status()).toBe(401);
  expect((await request.get("/api/documents/x/export")).status()).toBe(401);
  expect((await request.get("/api/profile/cv?format=pdf")).status()).toBe(401);
});

test("first-run setup, CV, details and preferences", async ({ page }, info) => {
  await page.goto("/setup");
  await page.getByLabel("Passphrase", { exact: true }).fill("short");
  await page.getByLabel("Confirm passphrase").fill("short");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Passphrase", { exact: true })).toBeVisible(); // minLength blocks submit
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/profile\?welcome=1/);
  await expect(page.getByText("Welcome! Start by adding your CV")).toBeVisible();

  // Paste CV text and let the (mock) parser read it.
  await page.getByText("…or paste the text").click();
  await page.getByLabel("Paste CV text").fill(CV_TEXT);
  await page.getByRole("button", { name: "Upload and read" }).click();
  await expect(page.getByText(/Read 1 role, 4 skills/)).toBeVisible();
  await expect(page.getByLabel("Bullet 1", { exact: true })).toHaveValue(/Power BI dashboards/);

  // Edit the fact base: fix the employer and add a skill.
  await page.getByLabel("Employer", { exact: true }).fill("Ulster Widgets");
  await page.getByLabel("Add skills").fill("Stakeholder communication");
  await page.getByRole("button", { name: "Add skill", exact: true }).click();
  await page.getByRole("button", { name: "Save facts" }).click();
  await expect(page.getByText("Fact base saved.")).toBeVisible();
  await shot(page, "profile-cv", info.project.name);

  // Facts alone aren't enough to export: the CV needs a name.
  await page.getByRole("link", { name: "Export as a CV" }).click();
  await expect(page.getByText("Add your name on the “Personal details” tab first.")).toBeVisible();
  expect((await page.request.get("/api/profile/cv?format=pdf")).status()).toBe(409);

  await page.getByRole("link", { name: "Personal details" }).click();
  await page.getByLabel("Full name").fill("Alex Example");
  await page.getByLabel("Email").fill("alex@example.com");
  await page.getByLabel("Phone").fill("07700 900123");
  await page.getByLabel("Town or city").fill("Belfast");
  await page.getByLabel("Right to work in the UK").selectOption("british_irish");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.getByRole("link", { name: "What you're looking for" }).click();
  await page.getByLabel("Roles you're targeting").fill("Data Analyst\nBI Analyst");
  await page.getByLabel("What you're looking for, in your own words").fill("I want to grow into analytics engineering in a team that values clear reporting.");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Roles you're targeting")).toHaveValue("Data Analyst\nBI Analyst");
});

test("professional registrations can be added, edited and removed", async ({ page }, info) => {
  await login(page);
  await page.goto("/profile?tab=cv");
  const education = page.locator("section").filter({ has: page.getByRole("heading", { name: "Education", exact: true }) });
  await expect(education.getByRole("group", { name: "Professional registrations", exact: true })).toBeVisible();
  await expect(page.getByText("No professional registrations added.")).toBeVisible();

  const add = page.getByRole("button", { name: "Add registration" });
  const save = page.getByRole("button", { name: "Save registrations" });
  const saved = page.getByText("Registrations saved.", { exact: true });
  const first = page.getByRole("group", { name: "Registration 1", exact: true });
  const second = page.getByRole("group", { name: "Registration 2", exact: true });
  await add.click();
  await first.getByLabel("Regulatory body").fill("Example Professional Council");
  await first.getByLabel("Registration title").fill("   ");
  await first.getByLabel("Registration number (optional)").fill("001-A");
  await first.getByLabel("Status (optional)").fill("Active");
  await save.click();
  await expect(page.getByText("Enter a regulatory body and registration title for each entry.")).toBeVisible();
  await expect(first.getByLabel("Regulatory body")).toHaveValue("Example Professional Council");

  await first.getByLabel("Registration title").fill("Registered Practitioner");
  await save.click();
  await expect(saved).toBeVisible();
  await expect(first.getByLabel("Registration title")).toHaveValue("Registered Practitioner");

  const stalePage = await page.context().newPage();
  try {
    await stalePage.goto("/profile?tab=cv");
    await expect(stalePage.getByLabel("Registration title")).toHaveValue("Registered Practitioner");
    await stalePage.getByLabel("Status (optional)").fill("Draft in the other tab");

    await add.click();
    await second.getByLabel("Regulatory body").fill("Example Standards Board");
    await second.getByLabel("Registration title").fill("Chartered Member ");
    await save.click();
    await expect(second.getByLabel("Registration title")).toHaveValue("Chartered Member");
    await expect(first.getByLabel("Registration title")).toHaveValue("Registered Practitioner");

    await stalePage.getByRole("button", { name: "Save registrations" }).click();
    await expect(stalePage.getByText("Registrations changed in another tab.")).toBeVisible();
    await expect(stalePage.getByLabel("Status (optional)")).toHaveValue("Draft in the other tab");
  } finally {
    await stalePage.close();
  }

  await page.reload();
  await expect(first.getByLabel("Registration number (optional)")).toHaveValue("001-A");
  await expect(first.getByLabel("Status (optional)")).toHaveValue("Active");
  await expect(second.getByLabel("Registration title")).toHaveValue("Chartered Member");
  await education.evaluate((section) => window.scrollBy(0, section.getBoundingClientRect().top - 60));
  const screens = `${process.env.E2E_ARTIFACT_DIR || "test-results"}/screens`;
  fs.mkdirSync(screens, { recursive: true });
  await page.screenshot({ path: `${screens}/${info.project.name}-profile-registrations.png` });

  await first.getByLabel("Status (optional)").fill("Lapsed");
  const employer = page.getByLabel("Employer", { exact: true });
  await employer.fill("Unsaved CV edit");
  const reread = page.getByRole("button", { name: "Re-read stored CV" });
  page.once("dialog", dialog => dialog.dismiss());
  await reread.click();
  await expect(employer).toHaveValue("Unsaved CV edit");
  page.once("dialog", dialog => dialog.accept());
  await reread.click();
  await expect(page.getByText(/Read 1 role, 4 skills/)).toBeVisible();
  await expect(employer).not.toHaveValue("Unsaved CV edit");
  await expect(first.getByLabel("Status (optional)")).toHaveValue("Lapsed");

  // Restore the CV edits used by the downstream export and tailoring tests.
  await employer.fill("Ulster Widgets");
  await page.getByLabel("Add skills").fill("Stakeholder communication");
  await page.getByRole("button", { name: "Add skill", exact: true }).click();
  await page.getByRole("button", { name: "Save facts" }).click();
  await expect(page.getByText("Fact base saved.")).toBeVisible();
  await expect(first.getByLabel("Status (optional)")).toHaveValue("Lapsed");

  await page.setViewportSize({ width: 393, height: 851 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(393);
  await page.getByRole("button", { name: "Remove registration 2" }).click();
  await save.click();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(first.getByLabel("Status (optional)")).toHaveValue("Lapsed");
  await expect(second).toHaveCount(0);
  await education.evaluate((section) => window.scrollBy(0, section.getBoundingClientRect().top - 60));
  await page.screenshot({ path: `${screens}/${info.project.name}-profile-registrations-mobile.png` });

  await page.getByRole("button", { name: "Remove registration 1" }).click();
  await save.click();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(page.getByText("No professional registrations added.")).toBeVisible();
  await page.getByRole("link", { name: "Personal details" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Alex Example");
  await page.getByRole("link", { name: "What you're looking for" }).click();
  await expect(page.getByLabel("Roles you're targeting")).toHaveValue("Data Analyst\nBI Analyst");
});

test("export a general CV from the profile", async ({ page }, info) => {
  await login(page);
  await page.goto("/profile?tab=export");
  const preview = page.frameLocator('iframe[title="CV preview"]');
  await expect(preview.getByRole("heading", { level: 1, name: "Alex Example" })).toBeVisible();
  await expect(preview.getByText("Ulster Widgets")).toBeVisible(); // the saved edit, not the parsed original
  await expect(preview.getByText(/Stakeholder communication/)).toBeVisible();
  await shot(page, "profile-export", info.project.name);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "PDF", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("Alex-Example-CV.pdf");
  const pdf = fs.readFileSync((await download.path())!);
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");

  const docx = await page.request.get("/api/profile/cv?format=docx");
  expect(docx.status()).toBe(200);
  expect(docx.headers()["content-disposition"]).toContain("Alex-Example-CV.docx");
  expect((await docx.body()).subarray(0, 2).toString()).toBe("PK");
  const txt = await page.request.get("/api/profile/cv?format=txt");
  expect(txt.status()).toBe(200);
  const text = await txt.text();
  expect(text.startsWith("Alex Example\n")).toBe(true);
  expect(text).toContain("Ulster Widgets");
  expect(text).toContain("Belfast");
  expect((await page.request.get("/api/profile/cv?format=exe")).status()).toBe(400);
});

test("add a job, assess it, tailor CV and write a cover letter", async ({ page }, info) => {
  await signIn(page);
  await page.getByRole("link", { name: "Jobs", exact: true }).first().click();
  const all = page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /^All/ });
  await all.click();
  await expect(all).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Add job" }).first().click();
  await page.getByRole("link", { name: "Paste the advert" }).click();
  await page.getByLabel("Advert text").fill(ADVERT);
  await page.getByRole("button", { name: "Add job" }).click();
  await expect(page).toHaveURL(/\/jobs\/[\w-]+\?added=1/);
  await expect(page.getByRole("heading", { level: 1, name: "Data Analyst" })).toBeVisible();
  await expect(page.getByText("Check the requested letter or statement against the advert before applying.")).toBeVisible();
  await expect(page.locator("#documents")).not.toContainText("Auto-apply will skip");
  await expect(page.getByText("On their wishlist")).toBeVisible();
  const jobUrl = page.url().replace(/\?.*$/, "");
  await shot(page, "job", info.project.name);
  await page.getByRole("link", { name: "See wording in advert" }).click();
  const instruction = page.locator("#instruction-0");
  await expect(instruction).toBeInViewport();
  await expect(instruction).toHaveText("Please apply with your CV and a covering letter explaining your interest.");
  await expect(page.locator(".prose-job")).toHaveText(ADVERT);

  await page.getByRole("button", { name: "Tailor my CV" }).click();
  await expect(page).toHaveURL(/\/documents\//);
  expect(new URL(page.url()).searchParams.get("from")).toBe("/jobs?view=all");
  await expect(page.getByRole("heading", { name: "Tailored CV" })).toBeVisible();
  await expect(page.getByLabel("Data Analyst bullet 1", { exact: true })).toHaveValue(/Power BI dashboards used by 40 branch managers/);
  await expect(page.getByText(/All \d+ statements checked/)).toBeVisible();

  // Editing marks the statement as user-authored; save works.
  await page.getByLabel("Data Analyst bullet 2", { exact: true }).fill("Supported the migration of reporting from Excel to SQL Server.");
  await expect(page.getByText("Edited by you")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);

  // Follow the editor's actual export links, including when the page has a return query.
  const pdf = await page.request.get((await page.getByRole("link", { name: "PDF", exact: true }).getAttribute("href"))!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  expect(pdf.headers()["content-disposition"]).toContain("Alex-Example-CV-Acme-Analytics.pdf");
  const docx = await page.request.get((await page.getByRole("link", { name: "Word", exact: true }).getAttribute("href"))!);
  expect(docx.status()).toBe(200);
  expect((await docx.body()).subarray(0, 2).toString()).toBe("PK");
  await page.getByRole("button", { name: "Mark final" }).click();
  await expect(page.getByText("Final", { exact: true }).first()).toBeVisible();
  await shot(page, "document-cv", info.project.name);

  // Tell the writer about a gap the CV doesn't show; draft 2 cites the answer.
  const draft1 = page.url();
  const answer = "Used Tableau for client dashboards on a university placement.";
  await page.getByLabel("Data Analyst bullet 3", { exact: true }).fill("Automated the monthly KPI pack with Python.");
  await expect(page.getByRole("button", { name: "Write draft 2" })).toBeDisabled(); // unsaved edits first
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);
  await page.getByLabel("Tableau (desirable)").fill(answer);
  await page.getByRole("checkbox", { name: "Also add to my CV's additional facts" }).first().check();
  // Left unsaved: it lives only on this job's drafts and documents.
  const unsaved = "Ran weekly SQL training sessions for new starters.";
  await page.getByLabel("Anything else the writer should know?").fill(unsaved);
  await page.getByRole("button", { name: "Write draft 2" }).click();
  await expect(page).not.toHaveURL(draft1);
  await expect(page.getByRole("heading", { name: "Tailored CV · draft 2" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("from")).toBe("/jobs?view=all");
  await expect(page.getByLabel("Data Analyst bullet 1", { exact: true })).toHaveValue(answer);
  await expect(page.getByText(/All \d+ statements checked/)).toBeVisible();
  const newBullet = page.locator("div.group", { has: page.getByLabel("Data Analyst bullet 1", { exact: true }) });
  await newBullet.getByRole("button", { name: "Based on 1 fact" }).click();
  await expect(page.getByText(`You told the writer (about “Tableau (desirable)”): ${answer}`)).toBeVisible();
  await expect(page.getByText("Already used in this draft")).toBeVisible();
  await expect(page.getByText("· in your profile")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write draft 3" })).toBeVisible();
  await shot(page, "document-cv-draft2", info.project.name);
  await page.goto(jobUrl);
  await expect(page.getByRole("link", { name: /Tailored CV · draft 2/ })).toBeVisible();
  // The ticked answer is now a reusable fact on the profile.
  await page.goto("/profile");
  await expect(page.getByLabel("Fact 1", { exact: true })).toHaveValue(`Tableau (desirable): ${answer}`);

  await page.goto(jobUrl);
  await page.getByRole("button", { name: "Write cover letter" }).click();
  await expect(page.getByRole("heading", { name: "Cover letter" })).toBeVisible();
  await expect(page.getByLabel("Paragraph 1", { exact: true })).toHaveValue(/Data Analyst role at Acme Analytics/);
  // A paragraph citing a job-local (unsaved) answer still shows that answer as its source.
  const answerPara = page.locator("div.group", { has: page.locator("textarea", { hasText: unsaved }) });
  await answerPara.getByRole("button", { name: "Based on 1 fact" }).click();
  await expect(answerPara.getByText(`You told the writer: ${unsaved}`)).toBeVisible();
  await expect(page.getByText(/Unknown fact/)).toHaveCount(0);
  await expect(page.locator("iframe[title='Document preview']")).toBeVisible();
  await shot(page, "document-letter", info.project.name);
});

test("track an application through the pipeline", async ({ page }, info) => {
  await login(page);
  await page.goto("/jobs?view=saved");
  await page.getByRole("link", { name: "Data Analyst" }).first().click();
  await page.getByLabel("Status", { exact: true }).selectOption("applied");
  await page.getByRole("button", { name: "Track this application" }).click();
  await expect(page.getByText("Marked as applied.")).toBeVisible();
  await expect(page.getByLabel("Next step", { exact: true })).toHaveValue("Follow up if no reply");
  await page.getByLabel("New note").fill("Spoke to recruiter Sam; interview likely next week.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Spoke to recruiter Sam")).toBeVisible();

  await page.getByRole("link", { name: "Applications", exact: true }).first().click();
  const col = page.getByRole("region", { name: "Applied" });
  await expect(col.getByRole("link", { name: "Data Analyst" })).toBeVisible();
  await col.getByRole("combobox", { name: "Status for Data Analyst", exact: true }).selectOption("interviewing");
  await col.getByRole("button", { name: "Save status for Data Analyst" }).click();
  await expect(page.getByRole("region", { name: "Interviewing" }).getByRole("link", { name: "Data Analyst" })).toBeVisible();
  await shot(page, "applications", info.project.name);

  await page.goto("/");
  await expect(page.getByText("Interviews")).toBeVisible();
  await expect(page.getByText("Follow up if no reply")).toBeVisible();
});

test("settings: keys are stored masked, sources save", async ({ page }) => {
  await login(page);
  await page.goto("/settings?tab=ai");
  await page.getByLabel(/^OpenAI/).fill("sk-test-1234567890abcd");
  await page.getByRole("button", { name: "Save keys" }).click();
  await expect(page.getByText("Keys saved (encrypted).")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Saved …abcd")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("sk-test-1234567890abcd");

  // Quick screening is off by default and saves with its threshold.
  const screen = page.getByLabel(/Screen every new job first with OpenAI Decisions/);
  await expect(screen).not.toBeChecked();
  await screen.check();
  await page.getByLabel("Min screen score to auto-assess").fill("60");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Screen every new job first with OpenAI Decisions/)).toBeChecked();
  await expect(page.getByLabel("Min screen score to auto-assess")).toHaveValue("60");

  await page.goto("/settings?tab=sources");
  await page.getByLabel("Search around", { exact: true }).fill("Lisburn");
  await page.getByRole("button", { name: "Save sources" }).click();
  await expect(page.getByText("Sources saved.")).toBeVisible();
});

test("sign out and back in", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Passphrase").fill("wrong passphrase");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That passphrase isn't right.")).toBeVisible();
  await signIn(page);
});
