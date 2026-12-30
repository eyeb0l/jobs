import { ADVERT_CHECKS } from "../../extension/advert.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { decodeEntities, htmlToText } from "../../src/lib/text";
import { expect, login, shot, test, watch } from "./helpers";
import { launchExtension, useTabFocus } from "./fixtures/extension";
import { signedInApplication, signedInReceipt } from "./fixtures/nijobs";

const host = "https://www.nijobs.com";

const companies = ["Orchard Data", "Harbour Systems", "Grange Analytics", "Hill Research", "Bay Reports", "North Charts", "Pear Studio", "Oak Data", "Field Notes", "Market Square", "Lake Data"];
const listing = (i: number) => String(900001101 + i);
const longLink = (i: number) => host + "/job/bi-analyst/a-job" + listing(i);
const link = (i: number) => i === 1 || i >= 8 ? host + "/job/" + listing(i) : longLink(i);
const partnerLink = link(1) + "?cid=Partner_Adzuna___1_adz_9999-none";
const applicationLink = (i: number) => host + "/job/51a497da-637a-49f6-9630-" + String(i).padStart(12, "0") + "/application/smart-apply?locale=en_IE";
const posting = (i: number) => JSON.stringify({
  "@context": "https://schema.org", "@type": "JobPosting", title: "BI Analyst",
  hiringOrganization: { name: companies[i] }, jobLocation: { address: { addressLocality: "Belfast" } },
  description: i === 0
    ? `<p>${companies[i]} is hiring a BI Analyst in Belfast.</p><ul><li>Write SQL and use Power BI, Excel &amp; Python to automate reports.</li>
       <li>This permanent role involves preparing dashboards with colleagues across the organisation. Strong communication skills are desirable.</li></ul>`
    : `${companies[i]} is hiring a BI Analyst in Belfast. Write SQL and use Power BI, Excel and Python to automate reports.
       This permanent role involves preparing dashboards with colleagues across the organisation. Strong communication skills are desirable.` +
      (i === 10 ? " &lt;p&gt;Please attach a covering letter.&lt;/p&gt;" : ""),
});
const descriptionText = (i: number) => htmlToText(decodeEntities(JSON.parse(posting(i)).description));
const visibleAdvert = (i: number) => `<div data-at="job-ad-description">${descriptionText(i)}</div>`;
// A footer login link is present in both states. The real page exposes
// Apply or Continue application as buttons, without a link to a form.
function buttonAdvert(i: number, signedIn: boolean, label: string, destination?: string) {
  const post = { ...JSON.parse(posting(i)), directApply: true, url: longLink(i) };
  const action = `<button type="button" data-testid="harmonised-apply-button"${destination ? "" : ` onclick="fetch('/unexpected-submit')"`}>${label}<svg aria-hidden="true" width="12" height="12"></svg></button>`;
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="canonical" href="${longLink(i)}">
    <script type="application/ld+json">${JSON.stringify(post)}</script></head><body>
    ${signedIn ? '<button data-testid="menu-item-profile" aria-haspopup="menu">Profile</button>' : '<a data-testid="menu-item-register" href="/account/register">Register</a>'}
    <main><h1>BI Analyst</h1>${visibleAdvert(i)}${action}${action}<div data-at="apply-now-section">${action}</div></main>
    <footer><a href="/account/signin">Jobseeker login</a></footer>
    <script>document.querySelectorAll('[data-testid="harmonised-apply-button"]').forEach(el =>
      el.addEventListener("click", () => { location.assign(${JSON.stringify(destination || "/unexpected-submit")}); }));</script></body></html>`;
}
const advert = (i: number) => i === 8 ? buttonAdvert(i, true, "Continue application") : i === 0 || i === 7 ? direct(i) : `<!doctype html><html><head><meta charset="utf-8"><script type="application/ld+json">${posting(i)}</script></head>
<body><main><h1>BI Analyst</h1><p>${companies[i]}</p>${visibleAdvert(i)}
${i === 6 ? '<button type="button" aria-haspopup="dialog" onclick="fetch(\'/unexpected-submit\')">Apply</button>' :
  `<a href="${i === 2 ? "https://ats.example/apply" : "/apply/" + listing(i) + "/form"}">Apply now</a>`}</main></body></html>`;

const picker = '<label for="cv">Upload your CV *</label><input type="file" id="cv" name="cv" accept=".pdf,.docx" required>';
const selected = `<div aria-label="CV"><span id="file">Default CV.pdf</span>
  <input type="hidden" name="cvId" value="default">
  <button type="button" aria-label="CV options" aria-haspopup="menu" aria-controls="cv-menu">…</button>
  <div id="cv-menu" role="menu" hidden><button type="button" role="menuitem">Remove</button></div></div>`;

// Synthetic single-page form. On submission the page reads the actual file and
// sends evidence back through the interception layer. No route reaches NIJobs.
const direct = (i: number) => `<!doctype html><html><head><meta charset="utf-8"><script type="application/ld+json">${posting(i)}</script></head><body><main>
<h1>Apply for BI Analyst</h1>${visibleAdvert(i)}
<form action="/apply/${listing(i)}/submit" method="post" enctype="multipart/form-data">
  <input type="hidden" name="jobId" value="${listing(i)}">
  <label>First name <input name="first" required></label>
  <label>Last name <input name="last" required></label>
  <label>Email <input name="email" type="email" required value="alex@example.com"></label>
  <label>Mobile number <input name="phone" type="tel"></label>
  <div id="attachment">${i === 0 || i === 7 ? selected : picker}</div>
  <label for="letter">Covering letter ${i === 0 ? "*" : "(optional)"}</label>
  <textarea id="letter" name="letter" ${i === 0 ? "required" : ""}></textarea>
  ${i === 3 ? '<label><input type="checkbox" name="consent" required>I agree</label>' : ""}
  <button type="submit">Apply</button>
</form></main>
<script>
const form = document.querySelector("form");
const area = document.getElementById("attachment");
let chosen;
if (area.querySelector("[aria-haspopup]")) {
  const menu = document.getElementById("cv-menu");
  area.querySelector("[aria-haspopup]").onclick = () => {
    fetch("/cv-menu/${i}");
    if (${i} === 7) menu.querySelector("button").textContent = "Delete CV from profile";
    menu.hidden = false;
  };
  menu.querySelector("button").onclick = () => {
    fetch("/cv-removed/${i}");
    area.innerHTML = ${JSON.stringify(picker)};
  };
}
form.addEventListener("change", event => {
  if (event.target.id === "cv") {
    chosen = event.target.files[0];
    fetch("/observed/${i}", { method: "POST", body: "file selected" });
    if (${i} === 4) form.action = "https://ats.example/changed";
    if (${i} === 0) {
      area.innerHTML = ${JSON.stringify(selected)};
      area.querySelector("#file").textContent = chosen.name;
      area.querySelector("input").value = "uploaded";
    }
  }
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const f = chosen;
  values.cv = { name: f.name, header: await f.slice(0, 5).text(), size: f.size };
  await fetch(form.action, { method: "POST", body: JSON.stringify(values) });
  form.outerHTML = ${i === 5 ? '"<h2>Processing</h2>"' : i === 1 ? '"<h2>Your application has been sent to Harbour Systems.</h2>"' : '"<p role=status>Your application was sent.</p>"'};
});
</script></body></html>`;

test("NIJobs auto-apply: checks direct forms, submits verified files once and stops on uncertainty", async ({ page, baseURL }, info) => {
  test.setTimeout(180_000);
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  const endpoint = "/api/extension/auto-apply";
  expect((await page.request.post(endpoint, { data: { op: "next" } })).status()).toBe(401);
  await login(page);
  await page.goto("/applications");
  await page.getByRole("link", { name: "Auto-apply", exact: true }).click();
  await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
  await expect(page.getByLabel("Apply above")).toHaveValue("80");
  await page.goto("/settings?tab=extension");
  await page.getByLabel("Name this browser").fill("NIJobs test browser");
  await page.getByRole("button", { name: "Create connection code" }).click();
  const codeBox = page.getByLabel("Connection code");
  await expect(codeBox).toBeVisible();
  const code = await codeBox.inputValue();
  const headers = { Authorization: "Bearer " + code.split("#")[1] };
  const request = (data: unknown) => page.request.post(endpoint, { headers, data });
  expect((await request({ op: "next" })).status()).toBe(403);
  expect((await request({ op: "unknown" })).status()).toBe(400);

  const download = await page.request.get("/api/extension/download");
  const { ctx, ext, close } = await launchExtension(await download.body(), ["http://127.0.0.1/*", host + "/*"],
    ["--host-resolver-rules=MAP www.nijobs.com ~NOTFOUND, MAP ats.example ~NOTFOUND"]);
  const { errors, report } = watch(ctx);
  const uploads: number[] = [];
  const menuActions: string[] = [];
  const openedDrafts: number[] = [];
  const signedUploads: string[] = [];
  const signedReceipts: { attachments: Record<string, { name: string; header: string; size: number }>; historyLog: string[] }[] = [];
  const sent: { jobId: string; first: string; last: string; email: string; phone: string; letter: string; cv: { name: string; size: number; header: string } }[] = [];
  const ids: string[] = [];
  const job = async (i: number) => {
    const data = await (await page.request.get("/api/export")).json();
    return data.jobs.find((j: { id: string }) => j.id === ids[i]);
  };
  const save = async (i: number) => {
    const response = await page.request.post("/api/extension/capture", { headers, data: { url: link(i), jsonLd: [posting(i)], text: descriptionText(i), advertChecks: ADVERT_CHECKS, incomplete: false } });
    const saved = await response.json();
    expect(saved).toMatchObject({ ok: true, duplicate: false });
    ids[i] = saved.id;
    await expect.poll(async () => (await job(i)).matchScore).toBeGreaterThan(80);
  };

  try {
    ctx.on("page", p => {
      // A worker-created tab can finish its first navigation before
      // Playwright emits "page". Cover that document as well as later ones.
      const restoreFocus = () => {
        if (p.url().startsWith(host + "/")) void useTabFocus(p).catch(e => errors.push(String(e)));
      };
      p.on("domcontentloaded", restoreFocus);
      restoreFocus();
    });
    await ctx.route("**/*", async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === baseURL || url.protocol === "chrome-extension:") return route.continue();
      if (url.origin === host) {
        const i = companies.findIndex((_, n) => url.pathname.includes(listing(n)));
        const draft = companies.findIndex((_, n) => url.href === applicationLink(n));
        if (draft >= 9 && req.method() === "GET") {
          openedDrafts.push(draft);
          return route.fulfill({ contentType: "text/html", body: signedInApplication(longLink(draft), companies[draft], draft === 10 ? 2 : 0) });
        }
        const receipt = companies.findIndex((_, n) => new URL(applicationLink(n)).pathname.replace("/smart-apply", "/confirmation/success") === url.pathname);
        if (receipt >= 9 && req.method() === "GET") {
          return route.fulfill({ contentType: "text/html", body: signedInReceipt(companies[receipt]) });
        }
        if (i >= 9 && url.href === link(i) && req.method() === "GET") {
          return route.fulfill({ contentType: "text/html", body: buttonAdvert(i, true, i === 9 ? "Continue application" : "Apply", applicationLink(i)) });
        }
        if (req.method() === "POST" && ["/observed/cv", "/observed/support"].includes(url.pathname)) {
          signedUploads.push(url.pathname);
          return route.fulfill({ body: "observed" });
        }
        if (req.method() === "POST" && url.pathname === "/signed-in-submit") {
          signedReceipts.push(JSON.parse(req.postData()!));
          return route.fulfill({ body: "ok" });
        }
        if (/^\/cv-(?:menu|removed)\/\d+$/.test(url.pathname)) {
          menuActions.push(url.pathname);
          return route.fulfill({ body: "ok" });
        }
        if (req.method() === "POST" && url.pathname.startsWith("/observed/")) {
          uploads.push(Number(url.pathname.split("/").pop()));
          return route.fulfill({ body: "observed" });
        }
        if (req.method() === "POST" && i >= 0 && url.pathname.endsWith("/submit")) {
          sent.push(JSON.parse(req.postData()!));
          return route.fulfill({ body: "ok" });
        }
        if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (i >= 0 && req.method() === "GET") {
          return route.fulfill({ contentType: "text/html", body: url.href === link(i) || url.href === partnerLink ? advert(i) : direct(i) });
        }
      }
      errors.push("Unexpected request " + url.href);
      return route.abort();
    });
    const options = await ctx.newPage();
    await options.goto(ext + "/options.html");
    await options.getByLabel("Connection code").fill(code);
    await options.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(options.getByText("Connected as “NIJobs test browser”.")).toBeVisible();
    await save(0);

    const settings = "/settings?tab=auto-apply";
    await page.goto(settings);
    await page.getByLabel("Connected browser", { exact: true }).selectOption({ label: "NIJobs test browser" });
    await page.getByLabel("Daily limit").fill("5");
    await page.getByRole("radio", { name: /Check forms only/ }).check();
    const saveSettings = page.getByRole("button", { name: "Save auto-apply settings" });
    await saveSettings.click();
    await expect(page.getByText("Checking only", { exact: true })).toBeVisible();
    await expect(page.getByText("1 waiting above 80", { exact: false })).toBeVisible();
    for (const advertChecks of [undefined, 1, 2]) {
      const legacy = await (await request({ op: "next", sites: ["NIJobs"], advertChecks })).json();
      expect(legacy.message).toMatch(/Update the Jobs extension/);
      expect(legacy.task).toBeUndefined();
    }
    expect((await request({ op: "submit", id: "old-worker" })).status()).toBe(409);
    expect((await request({ op: "confirmed", id: "old-worker" })).status()).toBe(200);
    // Force one loading status, then finish the blank tab inside or outside the inspection deadline.
    const worker = ctx.serviceWorkers()[0];
    const check = options.getByRole("button", { name: "Check now" });
    const message = options.locator("#ni-message");
    const delayTab = (late: boolean) => worker.evaluate(`(() => {
      const { create, get, update } = chrome.tabs;
      const now = Date.now;
      let status = "loading";
      let beforeAdvert = null;
      let first = true;
      chrome.tabs.create = async props => ({ ...await create(props), status });
      chrome.tabs.get = async id => {
        const tab = await get(id);
        if (first) { first = false; return { ...tab, status }; }
        status = tab.status;
        if (${late} && status === "complete") Date.now = () => now() + 18_025;
        return tab;
      };
      chrome.tabs.update = (id, change) => {
        beforeAdvert ??= status;
        return update(id, change);
      };
      globalThis.restoreTab = () => {
        Object.assign(chrome.tabs, { create, get, update });
        Date.now = now;
        return { status, beforeAdvert };
      };
    })()`);
    await delayTab(true);
    await options.getByRole("button", { name: "Start NIJobs checks" }).click();
    await expect(message).toContainText("Check the result in Jobs");
    expect(await worker.evaluate("restoreTab()")).toEqual({ status: "complete", beforeAdvert: null });
    await page.reload();
    await expect(page.getByText(/browser stopped before submission/)).toBeVisible();
    await page.getByRole("button", { name: "Recheck form" }).click();
    await expect(page.getByText("1 waiting above 80", { exact: false })).toBeVisible();

    // A rollback can leave this worker paired with a previous server.
    // Simulate one old status response, then leave the real next check intact.
    await worker.evaluate(() => {
      const original = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        globalThis.fetch = original;
        if (!String(url).endsWith("/api/extension/status")) throw new Error("Expected status before claiming a job.");
        return Response.json({ ok: true, autoApply: "check", autoApplySites: ["NIJobs"], advertChecks: 2 });
      };
    });
    await check.click();
    await expect(message).toContainText("Update the Jobs app");
    await page.reload();
    await expect(page.getByText("1 waiting above 80", { exact: false })).toBeVisible();

    await delayTab(false);
    await check.click();
    await expect(message).toContainText("Nothing was filled or sent");
    expect(await worker.evaluate("restoreTab().beforeAdvert")).toBe("complete");
    expect(menuActions).toEqual([]);
    expect(uploads).toEqual([]);
    expect(sent).toEqual([]);
    expect((await job(0)).documents).toEqual([]);
    await shot(options, "auto-apply-extension", info.project.name);
    await page.reload();
    await expect(page.getByText("Direct form found", { exact: true })).toBeVisible();
    await expect(page.getByText(/A CV is preselected/)).toBeVisible();
    await page.getByRole("radio", { name: /Apply automatically/ }).check();
    await expect(page.getByText(/1 saved job meets/)).toBeVisible();
    await page.getByLabel("Apply above").fill("100");
    await expect(page.getByText(/0 saved jobs meet/)).toBeVisible();
    await page.getByLabel("Apply above").fill("80");
    await saveSettings.click();
    await expect(page.getByText("Checking only", { exact: true })).toBeVisible();
    await page.getByRole("checkbox", { name: /I authorise/ }).check();
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await shot(page, "auto-apply-rules", info.project.name);
    await saveSettings.click();
    await expect(page.getByText("Applying automatically", { exact: true })).toBeVisible();
    const runNext = async () => {
      await check.click();
      await expect(check).toBeEnabled({ timeout: 60_000 });
    };
    // Advance the actual extension alarm. No Check now click for this application.
    const alarm = () => options.evaluate('chrome.alarms.get("nijobs").then(a => a?.periodInMinutes)');
    await expect.poll(alarm).toBe(2);
    await options.evaluate('chrome.alarms.create("nijobs", { when: Date.now() + 300, periodInMinutes: 2 })');
    await expect(message).toContainText("NIJobs confirmed submission", { timeout: 40_000 });
    expect(menuActions).toEqual(["/cv-menu/0", "/cv-removed/0"]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ jobId: listing(0), cvId: "uploaded", first: "Alex", last: "Example", email: "alex@example.com", phone: "07700 900123",
      cv: { name: "Alex-Example-CV-Orchard-Data.pdf", header: "%PDF-" } });
    expect(sent[0].cv.size).toBeGreaterThan(1000);
    expect(sent[0].letter).toContain("Dear Hiring Manager");
    expect(sent[0].letter).toContain("BI Analyst role at Orchard Data");
    expect((await job(0)).submittedDocuments).toHaveLength(2);

    await page.goto("/jobs/" + ids[0]);
    await expect(page.getByLabel("Via", { exact: true })).toHaveValue("NIJobs auto-apply");
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("applied");
    await shot(page, "auto-apply-job", info.project.name);

    const site = await ctx.newPage();
    await site.goto(partnerLink);
    const tabId = await options.evaluate<number>('chrome.tabs.query({url: "https://www.nijobs.com/*"}).then(tabs => tabs[0].id)');
    const popup = await ctx.newPage();
    await popup.setViewportSize({ width: 360, height: 560 });
    await popup.goto(ext + "/popup.html?tab=" + tabId);
    await expect(popup.getByText(/NIJobs auto-apply is on/)).toBeVisible();
    await expect(popup.getByLabel("Employer")).toHaveValue(companies[1]);
    await shot(popup, "auto-apply-save", info.project.name);
    const capture = popup.waitForResponse(r => r.url().endsWith("/api/extension/capture") && r.request().method() === "POST");
    await popup.getByRole("button", { name: "Save to Jobs" }).click();
    const response = await capture;
    expect(response.request().postDataJSON()).toMatchObject({ advertChecks: ADVERT_CHECKS, incomplete: false });
    ids[1] = (await response.json()).id;
    await expect(popup.getByText("Saved to Jobs.")).toBeVisible();
    await expect.poll(async () => (await job(1)).matchScore).toBeGreaterThan(80);
    expect((await job(1)).url).toBe(link(1));
    const duplicate = await page.request.post("/api/extension/capture", { headers, data: { url: longLink(1), jsonLd: [posting(1)] } });
    expect(await duplicate.json()).toMatchObject({ duplicate: true, id: ids[1] });
    await popup.close();
    await site.close();
    // Once the person takes over the worker's tab, leave it open and never
    // resume the application even if they switch back to extension options.
    const opened = ctx.waitForEvent("page");
    await check.click();
    const taken = await opened;
    await taken.waitForURL(link(1));
    await taken.bringToFront();
    await options.bringToFront();
    await expect(check).toBeEnabled();
    expect(taken.isClosed()).toBe(false);
    expect((await job(1)).documents).toHaveLength(0);
    expect(sent).toHaveLength(1);
    await taken.close();
    await page.goto(settings);
    await expect(page.getByText(/browser stopped before submission/)).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    const retry = page.getByRole("button", { name: "Retry auto-apply" });
    await retry.click();
    await expect(retry).toHaveCount(0);
    await runNext();
    expect((await job(1)).application?.status).toBe("applied");
    for (const i of [2, 3, 4, 5, 6, 8, 7]) {
      await save(i);
      await runNext();
      expect((await job(i)).application).toBeNull();
      if ([2, 3, 6, 8].includes(i)) expect((await job(i)).documents).toHaveLength(0);
    }
    expect((await job(1)).submittedDocuments).toHaveLength(1);
    expect(sent.map(a => a.jobId)).toEqual([0, 1, 5].map(listing));
    expect(sent[1].letter).toBe("");
    expect(uploads).toEqual([0, 1, 4, 5]);
    expect(menuActions).toEqual(["/cv-menu/0", "/cv-removed/0", "/cv-menu/7"]);
    await runNext();
    await expect(message).toContainText("Daily limit reached");
    expect(sent).toHaveLength(3);
    await page.goto(settings);
    await expect(page.getByText("Check NIJobs", { exact: true })).toBeVisible();
    await expect(page.getByText("The application goes outside NIJobs.")).toHaveCount(2);
    await expect(page.getByText(/extra questions, choices/)).toBeVisible();
    await expect(page.getByText(/immediately send the saved CV/)).toBeVisible();
    await expect(page.getByText(/NIJobs offers to continue an application/)).toBeVisible();
    await expect(page.getByText(/safely replace the preselected/)).toBeVisible();
    await shot(page, "auto-apply-activity", info.project.name);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.reload();
    await expect(page.getByText("Applying automatically", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await shot(page, "auto-apply-mobile", info.project.name);
    await page.setViewportSize({ width: 320, height: 700 });
    const above = page.getByLabel("Apply above");
    await above.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await above.click();
    await expect(above).toBeFocused();
    await expect(above).toHaveValue("80");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: (process.env.E2E_ARTIFACT_DIR || "test-results") + "/screens/desktop-chromium-auto-apply-narrow.png" });
    const confirmed = page.getByRole("button", { name: "I confirmed it was sent" });
    page.once("dialog", dialog => dialog.dismiss());
    await confirmed.click();
    expect((await job(5)).application).toBeNull();
    await page.getByRole("button", { name: "Stop auto-apply" }).click();
    await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
    expect((await request({ op: "next" })).status()).toBe(403);
    await options.getByRole("button", { name: "Stop checks" }).click();
    await expect(options.locator("#ni-state")).toHaveText("Stopped");
    await expect.poll(alarm).toBeUndefined();
    page.once("dialog", dialog => dialog.accept());
    await confirmed.click();
    await expect(confirmed).toHaveCount(0);
    const resolved = await job(5);
    expect(resolved.application?.status).toBe("applied");
    expect(resolved.submittedDocuments).toHaveLength(1);
    expect(sent).toHaveLength(3);
    // Continue application can autosave a draft, so a dry check stays on the
    // public advert. Automatic mode must inspect it again before navigating.
    await save(9);
    await page.getByRole("radio", { name: /Check forms only/ }).check();
    await page.getByLabel("Daily limit").fill("7");
    await saveSettings.click();
    await expect(page.getByText("Checking only", { exact: true })).toBeVisible();
    await options.getByRole("button", { name: "Start NIJobs checks" }).click();
    await expect(message).toContainText("Left unopened");
    expect(openedDrafts).toEqual([]);
    expect((await job(9)).documents).toEqual([]);
    await page.reload();
    await expect(page.getByText(/only automatic mode can check the form/)).toBeVisible();
    await page.getByRole("radio", { name: /Apply automatically/ }).check();
    await page.getByRole("checkbox", { name: /Allow replacement using Delete/ }).check();
    await page.getByRole("checkbox", { name: /I authorise/ }).check();
    await saveSettings.click();
    await expect(page.getByText("Applying automatically", { exact: true })).toBeVisible();
    for (const i of [9, 10]) {
      if (i === 10) await save(i);
      await runNext();
      const record = await job(i);
      expect(record.application?.status, JSON.stringify({ openedDrafts, signedUploads, signedReceipts })).toBe("applied");
      expect(record.submittedDocuments).toHaveLength(i === 9 ? 1 : 2);
      await runNext();
    }
    expect(openedDrafts).toEqual([9, 10]);
    expect(signedUploads).toEqual(["/observed/cv", "/observed/cv", "/observed/support"]);
    expect(signedReceipts).toHaveLength(2);
    expect(signedReceipts[0].historyLog).toEqual(["open-menu", "delete", "confirm-delete", "choose-cv", "upload-cv", "send"]);
    expect(signedReceipts[0].attachments.cv).toMatchObject({ name: "Alex-Example-CV-Market-Square.pdf", header: "%PDF-" });
    expect(signedReceipts[1].historyLog).toEqual(["answer-Yes", "answer-n", "open-menu", "delete", "confirm-delete", "choose-cv", "upload-cv", "choose-support", "upload-support", "send"]);
    expect(signedReceipts[1].attachments).toMatchObject({
      cv: { name: "Alex-Example-CV-Lake-Data.pdf", header: "%PDF-" },
      support: { name: "Alex-Example-Cover-Letter-Lake-Data.pdf", header: "%PDF-" },
    });
    expect(signedReceipts[1].attachments.support.size).toBeGreaterThanOrEqual(8 * 1024);
    await options.getByRole("button", { name: "Stop checks" }).click();
    // Disabling form filling also revokes the selected connection's rule.
    await page.goto("/settings?tab=extension");
    const browserRow = page.getByRole("listitem").filter({ hasText: "NIJobs test browser" });
    await browserRow.getByRole("button", { name: "Turn off form filling" }).click();
    await expect(browserRow.getByText("Saves jobs only")).toBeVisible();
    await page.goto(settings);
    await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
    await expect(page.getByLabel("Connected browser", { exact: true })).toHaveValue("");
    expect((await request({ op: "next" })).status()).toBe(403);
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify({ ...report(), menuActions, uploads, sent: sent.map(s => s.jobId), openedDrafts, signedUploads }, null, 2));
    await close();
  }
  expect(errors).toEqual([]);
});

test("NIJobs auto-apply: rechecks the listing, contact, questions and exact attachments before Apply", async ({ page, baseURL }, info) => {
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  await login(page);
  const download = await page.request.get("/api/extension/download");
  const { ctx, ext, close } = await launchExtension(await download.body(), [host + "/*"],
    ["--host-resolver-rules=MAP www.nijobs.com ~NOTFOUND, MAP ats.example ~NOTFOUND"]);
  const { errors, report } = watch(ctx);
  let body = "";
  const draftUrl = host + "/job/00000000-0000-4000-8000-000000000001/application/example";
  try {
    await ctx.route("**/*", route => {
      const req = route.request();
      if (req.url().startsWith(ext)) return route.continue();
      if ([link(1), draftUrl].includes(req.url()) && req.method() === "GET") return route.fulfill({ contentType: "text/html", body });
      if (req.url() === host + "/favicon.ico") return route.fulfill({ status: 204 });
      errors.push("Unexpected request " + req.url());
      return route.abort();
    });
    const target = await ctx.newPage();
    const options = await ctx.newPage();
    await options.goto(ext + "/options.html");
    // Call the downloaded function in Chrome's isolated world, on a simulated
    // NIJobs tab. There is no Jobs token, and no step should issue a request.
    const post = JSON.parse(posting(1));
    const task = { id: "safety", listing: listing(1), company: companies[1], title: post.title, mode: "send",
      descriptionHash: createHash("sha256").update(post.description.toLowerCase().replace(/\s+/g, " ")).digest("hex") };
    const run = (step: string, data?: unknown) => options.evaluate<{
      reason?: string; spec?: { cv: string; field: string; letter: string }; filled?: boolean; valid?: boolean; confirmed?: boolean;
    }>(`(async () => {
      const { niJobsStep } = await import(chrome.runtime.getURL("nijobs.js"));
      const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(host + "/*")} });
      const { advertNotices } = await import(chrome.runtime.getURL("advert.js"));
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: advertNotices });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: niJobsStep,
        args: ${JSON.stringify([task, step, data ?? null])} });
      return frame.result;
    })()`);
    const base = direct(1).split("</main>")[0] + "</main></body></html>";
    const visit = async (content: string) => {
      body = content;
      await target.goto(link(1));
      await useTabFocus(target);
      return run("inspect");
    };
    // The displayed advert can add instructions without updating its JSON-LD.
    for (const content of [base, buttonAdvert(1, true, "Apply", draftUrl)]) {
      expect((await visit(content.replace(visibleAdvert(1), ""))).reason).toBe("advert");
      expect((await visit(content.replace("</div>", " CVs will not be accepted.</div>"))).reason).toBe("advert");
    }
    // The outer description may be a heading or may contain a real restriction.
    // Trust neither copy alone, even if the inner one agrees with the JSON-LD.
    for (const extra of ["<h2>Job description</h2>", "<p>CVs will not be accepted.</p>"]) {
      const nested = `<section id="job-description">${extra}${visibleAdvert(1)}</section>`;
      expect((await visit(base.replace(visibleAdvert(1), nested))).reason).toBe("advert");
    }
    expect((await visit(base.replaceAll("Write SQL", "WriteSQL"))).reason).toBe("advert");
    expect((await visit(base + "<section><h2>How to apply</h2>Attach two references.</section>")).reason).toBe("advert");
    expect((await visit(base + "<strong>How to apply for this role?</strong><p>CVs will not be accepted.</p>")).reason).toBe("advert");
    expect((await visit(base + "<h2>How to apply your skills</h2>")).spec).toBeDefined();
    for (const html of ["<span>CVs will not be accepted.</span>", "<p>Please attach a portfolio.</p>",
      "<p>Do not use</p><p>AI.</p>", "<p>Quote reference 817 when applying.</p>",
      "<p>We cannot accept</p><p>covering letters.</p>", "<label>I wrote this application myself.</label>",
      "<details><summary>Applicants</summary>Do not use AI to write your application.</details>"]) {
      expect((await visit(base + html)).reason, html).toBe("advert");
    }
    expect((await visit(base + "<p>We do not use AI to shortlist applicants.</p>")).spec).toBeDefined();
    const facts = "<dl><dt>Job reference</dt><dd>123456</dd><dt>Salary</dt><dd>Not disclosed</dd></dl>";
    expect((await visit(base + facts)).spec).toBeDefined();
    expect((await visit(base + "<p>Include the</p>" + facts)).reason).toBe("advert");
    expect((await visit(base + "<p>We use AI to forecast demand.</p>")).spec).toBeDefined();
    expect((await visit(base.replace("Apply for BI Analyst", "Apply for Legal Adviser"))).reason).toBe("mismatch");
    expect((await visit(base + '<p data-at="metadata-company-name">Different company</p>')).reason).toBe("mismatch");
    // Compare the packaged script against the importer's two decoding steps.
    // Equivalent markup must pass, but editing a word must still stop the job.
    for (const description of [
      "&lt;p&gt;Write SQL &amp;amp; Python&lt;/p&gt;",
      "&amp;lt;ul&amp;gt;&amp;lt;li&amp;gt;Write SQL &amp;#38; Python&amp;lt;/li&amp;gt;&amp;lt;/ul&amp;gt;",
      "<p>Write SQL</p>&lt;p&gt;Salary &#163;30,000 &amp; benefits&lt;/p&gt;",
    ]) {
      const imported = htmlToText(decodeEntities(description));
      const initialHash = task.descriptionHash;
      task.descriptionHash = createHash("sha256").update(imported.toLowerCase().replace(/[\s•]+/g, " ").trim()).digest("hex");
      const markup = base.replace(posting(1), JSON.stringify({ ...post, description }))
        .replace(visibleAdvert(1), `<div itemprop="description">${imported}</div>`);
      expect((await visit(markup)).spec, description).toBeDefined();
      expect((await visit(markup.replace("Write SQL", "Write Java"))).reason).toBe("advert");
      task.descriptionHash = initialHash;
    }
    for (const [markup, reason] of [
      [buttonAdvert(1, false, "Apply"), "login"],
      [buttonAdvert(1, true, "Apply"), "open"],
      [buttonAdvert(1, true, "Continue application"), "resume"],
      [buttonAdvert(1, true, "Continue application").replace(longLink(1), longLink(2)), "mismatch"],
      [buttonAdvert(1, true, "Apply").replace(`"url":"${longLink(1)}"`, `"url":"${longLink(2)}"`), "mismatch"],
      [base.replace("<form ", '<button type="button">Continue application</button><form '), "resume"],
      [base.replace("Harbour Systems", "Other Employer"), "mismatch"],
      [base.replace("Write SQL", "Write Java"), "advert"],
      [base.replace('"@type":"JobPosting"', '"@type":"JobPosting","directApply":false'), "external"],
      [base.replace('"@type":"JobPosting"', '"@type":"JobPosting","validThrough":"2020-01-01"'), "closed"],
      [base.replace("<form ", '<input type="password"><form '), "login"],
      [base.replace("<form ", '<h2>Your application was sent</h2><form '), "closed"],
      [base.replace('type="submit"', 'type="submit" formaction="https://ats.example/apply"'), "external"],
      [base.replace('method="post"', 'method="get"'), "external"],
      [base.replace('value="' + listing(1) + '"', 'value="' + listing(0) + '"'), "mismatch"],
      [base.replace("Apply</button>", "Save to my account</button>"), "destination"],
      [base.replace("</form>", '<select name="visa"><option>Yes</option></select></form>'), "question"],
      [base.replace("</form>", '<div role="checkbox">Subscribe</div></form>'), "question"],
      [base.replace("</form>", '<input type="hidden" name="cv_id" value="old"></form>'), "saved"],
      [base.replace("</form>", '<p>previous-attachment.pdf</p></form>'), "saved"],
      [base.replace("</form>", '<div>previous-attachment.pdf</div></form>'), "saved"],
      [base.replace(".pdf,.docx", ".exe"), "attachment"],
      [base.replace(picker, ""), "open"],
    ]) {
      expect((await visit(markup)).reason, markup.slice(-360)).toBe(reason);
    }

    // A manually resumed page can link back to the correct public advert while
    // using an opaque application ID and JavaScript buttons outside a form.
    // The separate supporting-file input must never be taken for the CV.
    body = `<!doctype html><body onclick="fetch('/unexpected-click')" onchange="fetch('/unexpected-change')">
      <main><a href="${longLink(1)}">BI Analyst</a><p>${companies[1]}</p>
      <article><h2>Contact details</h2><label>First name <input required value="Alex"></label>
        <label>Last name <input required value="Example"></label>
        <label>Email address <input disabled value="alex@example.com"></label>
        <select required aria-label="Country code"><option>+44</option></select>
        <label>Phone number <input type="tel" required value="7700900123"></label></article>
      <article>CV <article>Default CV.pdf <button type="button" aria-haspopup="menu">…</button></article>
        Supporting files (optional) <button type="button">Add</button></article>
      <button type="button" data-testid="submit-button">Send application</button></main>
      <input hidden type="file" accept=".pdf,.doc,.docx,.rtf"></body>`;
    await target.goto(draftUrl);
    await useTabFocus(target);
    expect((await run("form")).reason).toBe("mismatch");
    await expect(target.locator("input[type=file]")).toHaveValue("");
    await expect(target.getByRole("button", { name: "Send application" })).toBeVisible();

    const contact = { name: "Alex Example", email: "alex@example.com", phone: "07700 900123" };
    const spec = (await visit(base.replace("alex@example.com", "someone@example.com"))).spec;
    expect((await run("edit", { spec, contact })).reason).toBe("contact");
    await expect(target.locator("#cv")).toHaveValue("");
    await visit(base.replace("</form>", "<p>Signed in as someone@example.com</p></form>"));
    expect((await run("edit", { spec, contact })).reason).toBe("contact");
    const cvAlone = (await visit(base.replace(/<label for="letter">[\s\S]*?<\/textarea>/, ""))).spec;
    expect(cvAlone).toMatchObject({ cv: "pdf", field: "absent", letter: null });
    await target.locator("#cv").evaluate(el => el.setAttribute("name", "other"));
    expect((await run("edit", { spec: cvAlone, contact })).reason).toBe("mismatch");
    await target.locator("#cv").evaluate(el => el.setAttribute("name", "cv"));
    expect((await run("edit", { spec: cvAlone, contact })).spec).toEqual(cvAlone);
    // Never follow an attachment's menu reference to another part of the page.
    const otherMenu = '<section id="outside" hidden><button type="button" onclick="this.textContent=\'Removed\'">Remove</button></section>';
    const outside = base.replace(picker, selected.replace('aria-controls="cv-menu"', 'aria-controls="outside" onclick="document.getElementById(\'outside\').hidden=false"'))
      .replace("</main>", otherMenu + "</main>");
    const saved = (await visit(outside)).spec;
    expect(await run("edit", { spec: saved, contact })).toMatchObject({ menu: true });
    expect((await run("remove")).reason).toBe("saved");
    await expect(target.locator("#outside button")).toHaveText("Remove");
    const identitySwitch = (await visit(base.replace(picker, selected))).spec;
    expect(await run("edit", { spec: identitySwitch, contact })).toMatchObject({ menu: true });
    await target.locator("#cv-menu").evaluate(el => el.removeAttribute("hidden"));
    await target.locator("input[type=email]").evaluate(el => { (el as HTMLInputElement).value = "changed@example.com"; });
    expect((await run("remove")).reason).toBe("contact");
    await visit(base.replace(/<form[\s\S]*<\/form>/, "<h2>Your application was sent to Other Employer.</h2>"));
    expect((await run("receipt")).confirmed).toBe(false);
    const marked = base.replace("(optional)", "*").replace('<textarea ', '<textarea aria-label="Cover letter" ');
    expect((await visit(marked)).spec?.field).toBe("required");
    const guided = base.replace("(optional)", "").replace("<textarea ", '<textarea aria-describedby="note" ');
    const withNote = (note: string) => guided + '<p hidden id="note">' + note + "</p>";
    expect((await visit(withNote("A covering letter is required."))).spec?.field).toBe("required");
    expect((await visit(withNote("Cover letter optional."))).spec?.field).toBe("optional");
    expect((await visit(withNote("Do not use AI."))).reason).toBe("question");
    expect((await visit(guided)).reason).toBe("question");
    expect((await visit(base.replace("<textarea ", "<textarea required "))).reason).toBe("question");
    const upload = base.replace("(optional)", "").replace(".pdf,.docx", ".docx").replace(/<textarea[^>]+><\/textarea>/,
      '<input type="file" name="letter" id="letter" accept=".pdf" required>').replace(/<label>Email .*?<\/label>/, "<span>Signed in as alex@example.com</span>");
    const checked = (await visit(upload.replace("<main>", '<main><p data-at="metadata-company-name">Harbour Systems</p>'))).spec;
    expect(checked).toMatchObject({ cv: "docx", letter: "pdf", field: "required" });
    await target.bringToFront();
    expect((await run("edit", { spec: checked, contact })).reason).toBe("interrupted");
    await options.bringToFront();
    expect((await run("edit", { spec: checked, contact })).spec).toEqual(checked);
    const cv = { name: "Tailored.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: "UEsDBA==" };
    const letter = { name: "Letter.pdf", type: "application/pdf", data: "JVBERi0=" };
    expect((await run("fill", { cv, letter })).filled).toBe(true);
    expect(await target.locator("input[type=file]").evaluateAll(els => els.map(el => (el as HTMLInputElement).files?.[0]?.name))).toEqual([cv.name, letter.name]);
    expect((await run("validate")).valid).toBe(true);
    await target.locator("#letter").evaluate(el => el.setAttribute("name", "cv"));
    expect((await run("submit")).reason).toBe("attachment");
    await target.locator("#letter").evaluate(el => el.setAttribute("name", "other"));
    expect((await run("submit")).reason).toBe("mismatch");
    await target.locator("#letter").evaluate(el => el.setAttribute("name", "letter"));
    await target.locator("#letter").evaluate(el => el.setAttribute("aria-description", "Do not attach a letter."));
    expect((await run("submit")).reason).toBe("question");
    await target.locator("#letter").evaluate(el => el.removeAttribute("aria-description"));
    await target.locator("#cv").evaluate(el => el.setAttribute("accept", ".pdf"));
    expect((await run("submit")).reason).toBe("attachment");
    await target.locator("#cv").evaluate(el => el.setAttribute("accept", ".docx"));
    const employer = target.locator('[data-at="metadata-company-name"]');
    await employer.evaluate(el => el.remove());
    expect((await run("submit")).reason).toBe("mismatch");
    await target.locator("main").evaluate(el => el.insertAdjacentHTML("afterbegin", '<p data-at="metadata-company-name">Harbour Systems</p>'));
    await target.locator("#attachment").evaluate(el => {
      const section = document.createElement("fieldset");
      el.before(section);
      section.append(el);
      section.disabled = true;
    });
    expect(await target.locator("form").evaluate(form => new FormData(form as HTMLFormElement).has("cv"))).toBe(false);
    expect((await run("submit")).reason).toBe("question");
    await target.locator("fieldset").evaluate(el => el.removeAttribute("disabled"));
    // Keep the same control, but change the instruction after validation.
    await target.locator("#letter").evaluate(el => el.removeAttribute("required"));
    expect((await run("submit")).reason).toBe("mismatch");
    await target.locator("#letter").evaluate(el => el.setAttribute("required", ""));
    await target.locator("form").evaluate(el => el.insertAdjacentHTML("beforeend", '<input type="checkbox" required name="consent">'));
    expect((await run("submit")).reason).toBe("question");
    await target.locator("input[name=consent]").evaluate(el => el.remove());
    await target.locator("#cv").setInputFiles({ name: cv.name, mimeType: cv.type, buffer: Buffer.from("different file") });
    expect((await run("submit")).reason).toBe("attachment");
    expect((await run("receipt")).confirmed).toBe(false);
    await expect(target.getByRole("button", { name: "Apply" })).toBeVisible();

    // ARIA can change after filling without making form.checkValidity() fail.
    const optional = (await visit(base.replace("(optional)", ""))).spec;
    expect((await run("edit", { spec: optional, contact })).spec).toEqual(optional);
    expect((await run("fill", { cv: { ...letter, name: "Tailored.pdf" }, letter: null })).filled).toBe(true);
    await target.locator("#letter").evaluate(el => el.setAttribute("aria-required", "true"));
    expect((await run("validate")).reason).toBe("mismatch");
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify(report(), null, 2));
    await close();
  }
  expect(errors).toEqual([]);
});

test("NIJobs auto-apply: Smart Apply validates questions, CV ownership and the confirmation page", async ({ page, baseURL }, info) => {
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  await login(page);
  const download = await page.request.get("/api/extension/download");
  const { ctx, ext, close } = await launchExtension(await download.body(), [host + "/*"],
    ["--host-resolver-rules=MAP www.nijobs.com ~NOTFOUND, MAP ats.example ~NOTFOUND"]);
  const { errors, report } = watch(ctx);
  let markup = "";
  const app = applicationLink(1);
  const success = app.replace("smart-apply?", "confirmation/success?userFlow=ApplyExpress&");
  const signed = signedInApplication(longLink(1), companies[1]);
  const prompt = signedInApplication(longLink(1), companies[1], 1);
  const contact = { name: "Alex Example", email: "alex@example.com", phone: "+44 7700 900123" };
  const task = { id: "smart", mode: "send", title: "BI Analyst", company: companies[1], listing: listing(1),
    allowCvDeletion: true, applicationId: new URL(app).pathname.split("/")[2] };
  try {
    await ctx.route("**/*", route => {
      const r = route.request();
      if (r.url().startsWith(ext)) return route.continue();
      if (r.url() === host + "/favicon.ico") return route.fulfill({ status: 204 });
      if (r.method() === "GET" && r.isNavigationRequest() && [app, success, applicationLink(2), app + "&jobId=12345"].includes(r.url())) {
        return route.fulfill({ contentType: "text/html", body: markup });
      }
      if (r.method() === "POST" && [host + "/observed/cv", host + "/observed/support"].includes(r.url())) {
        return route.fulfill({ status: 204 });
      }
      errors.push("Unexpected " + r.method() + " " + r.url());
      return route.abort();
    });
    const target = await ctx.newPage();
    const options = await ctx.newPage();
    await options.goto(ext + "/options.html");
    const open = async (html: string, url = app, referer = link(1)) => {
      markup = html;
      await target.goto(url, { referer });
      await useTabFocus(target);
    };
    const run = (step: string, data?: unknown, changes = {}) => options.evaluate<{
      reason?: string; spec?: unknown; confirmed?: boolean; questions?: string[];
    }>(`(async () => {
      const { niJobsApplication } = await import(chrome.runtime.getURL("nijobs-application.js"));
      const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(host + "/*")} });
      const { advertNotices } = await import(chrome.runtime.getURL("advert.js"));
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: advertNotices });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: niJobsApplication,
        args: ${JSON.stringify([{ ...task, ...changes }, step, data ?? null])} });
      return frame.result;
    })()`);
    const actions = () => target.evaluate<string[]>("historyLog");
    // Run the packaged preflight, including the exact file-size boundaries.
    expect(await options.evaluate(`(async () => {
      const { smartApplyFileIssue } = await import(chrome.runtime.getURL("nijobs-application.js"));
      const packet = (length, name = "CV.pdf") => ({
        name, type: "application/pdf", data: btoa("%PDF-".padEnd(length, "a"))
      });
      const spec = { cv: "pdf", letter: "pdf" };
      const cv = packet(8192);
      return [
        ...[8191, 8192, 6000000, 6000001].map(n => smartApplyFileIssue({ cv: packet(n) }, spec, false)),
        smartApplyFileIssue({ cv: { ...cv, type: "text/plain" } }, spec, false),
        smartApplyFileIssue({ cv, letter: packet(8192, "Letter.pdf") }, spec, false),
        smartApplyFileIssue({ cv }, spec, true),
        smartApplyFileIssue({ cv, letter: packet(8191, "Letter.pdf") }, spec, true),
        smartApplyFileIssue({ cv, letter: packet(8192, "Letter.pdf") }, spec, true)
      ];
    })()`)).toEqual(["size", null, null, "size", "attachment", "attachment", "attachment", "size", null]);
    await open(signed);
    expect((await run("form", null, { mode: "check" })).reason).toBe("interrupted");
    expect((await run("form", null, { allowCvDeletion: false })).reason).toBe("deletion");
    expect(await actions()).toEqual([]);
    await open(signed.replace('hidden type="file"', 'hidden type="file" aria-label="CV"'));
    const cvOnly = (await run("form")).spec;
    expect(cvOnly).toMatchObject({ cv: "pdf", field: "absent", letter: null });
    expect(await run("edit", { spec: cvOnly, contact })).toMatchObject({ menu: true });
    expect(await actions()).toEqual(["open-menu"]);
    await open(signed, app, link(2));
    expect((await run("form")).reason).toBe("mismatch");
    await open(signed, app + "&jobId=12345");
    expect((await run("form")).reason).toBe("mismatch");

    for (const [html, reason] of [
      [signed.replace("</h1>", "</h1><p>Do not use AI to write your application.</p>"), "advert"],
      [signed.replace("</h1>", "</h1><h3>Application process</h3><p>Complete our form instead.</p>"), "advert"],
      [signed.replaceAll(longLink(1), longLink(2)), "mismatch"],
      [signed.replace(companies[1], "Different company"), "mismatch"],
      [signed.replaceAll("BI Analyst", "Different job"), "mismatch"],
      [signed.replace("Send application</button>", "Send CV elsewhere</button>"), "destination"],
      [signed.replace("Supporting files", "Cover letter"), "form"],
      [signed.replace("<div>optional", "<div>required"), "question"],
      [signed.replace('id="support">', 'id="support"><span>existing.txt</span>'), "saved"],
      [signed.replace('type="file"', 'multiple type="file"'), "attachment"],
      [signed.replace('type="file"', 'aria-label="Supporting files" type="file"'), "attachment"],
      [signed.replace("Uploaded last week", "Not uploaded"), "saved"],
      [signed.replace("</main>", '<input type="checkbox" required> I agree</main>'), "question"],
      [prompt.replace("United Kingdom", "United States").replace("in the United Kingdom?", "in the United States?"), "question"],
      [prompt.replace("eligible to work", "not eligible to work"), "question"],
      [prompt.replace("eligible to work", "eligible to work without restrictions"), "question"],
      [prompt.replace("Are you eligible to work in the United Kingdom?", "Do you have a criminal conviction?"), "question"],
      [prompt.replace("Are you eligible to work in the United Kingdom?", "Do you hold a clean driving licence?"), "question"],
      [prompt.replace("Are you eligible to work in the United Kingdom?", "Do you agree to the terms?"), "question"],
      [prompt.replace('aria-pressed="false"', 'aria-pressed="false" aria-label="No"'), "question"],
      [prompt.replaceAll('aria-pressed="false"', ""), "question"],
    ]) {
      await open(html);
      expect((await run("form")).reason, html.slice(0, 120)).toBe(reason);
      expect(await actions()).toEqual([]);
    }

    await open(prompt);
    expect((await run("form")).questions).toEqual(["ukWork"]);
    expect((await run("answers", { answers: {} })).reason).toBe("answers");
    expect(await run("answers", { answers: { ukWork: true } })).toMatchObject({ verified: true });
    expect((await run("answer", { contact: { ...contact, email: "other@example.com" } })).reason).toBe("contact");
    expect(await actions()).toEqual([]);
    expect(await run("answer", { contact })).toMatchObject({ waiting: true });
    expect(await run("answer", { contact })).toMatchObject({ answered: true });
    expect(await actions()).toEqual(["answer-Yes"]);
    await target.locator("#questions p").evaluate(el => { el.textContent = "1. Will you require visa sponsorship? *"; });
    expect((await run("answer", { contact })).reason).toBe("question");
    expect(await actions()).toEqual(["answer-Yes"]);
    await open(prompt.replace('aria-pressed="false">No', 'aria-pressed="true">No')
      .replace('id="status">Action required', 'id="status">Ready').replace("disabled>Send application", ">Send application"));
    expect((await run("form")).questions).toEqual(["ukWork"]);
    expect((await run("answers", { answers: { ukWork: true } })).reason).toBe("answers");
    expect(await actions()).toEqual([]);
    await open(prompt.replace("Are you eligible to work in the United Kingdom?", "Do you have a full driving licence?"));
    expect((await run("form")).questions).toEqual(["fullLicence"]);
    await run("answers", { answers: { fullLicence: false } });
    await run("answer", { contact });
    expect(await actions()).toEqual(["answer-No"]);

    for (const replacement of [{ name: "Another Person" }, { phone: "+353 7700 900123" }, { email: "other@example.com" }]) {
      await open(signed);
      const { spec } = await run("form");
      expect((await run("edit", { contact: { ...contact, ...replacement }, spec })).reason).toBe("contact");
      expect(await actions()).toEqual([]);
    }

    const menu = async (html = signed) => {
      await open(html);
      const { spec } = await run("form");
      expect(await run("edit", { contact, spec })).toMatchObject({ menu: true });
    };
    for (const html of [
      signed.replace(">Delete</button>", ">Delete from profile</button>"),
      signed.replace('aria-labelledby="menu"', 'aria-labelledby="other"'),
      signed.replace("Preview", "Delete"),
    ]) {
      await menu(html);
      expect((await run("remove")).reason).toBe("saved");
      expect(await actions()).toEqual(["open-menu"]);
    }
    await menu(signed.replace("delete the file?", "delete the file from your account?"));
    expect(await run("remove")).toMatchObject({ confirm: true });
    expect((await run("confirmDelete")).reason).toBe("saved");
    expect(await actions()).toEqual(["open-menu", "delete"]);
    await menu();
    expect(await run("remove")).toMatchObject({ confirm: true });
    await target.locator("#cv article div").evaluate(el => { el.textContent = "Something else.pdf"; });
    expect((await run("confirmDelete")).reason).toBe("saved");
    expect(await actions()).toEqual(["open-menu", "delete"]);
    await menu();
    await run("remove");
    await target.locator("input[type=file]").evaluate(el => el.setAttribute("accept", ".docx"));
    expect((await run("confirmDelete")).reason).toBe("attachment");
    expect(await actions()).toEqual(["open-menu", "delete"]);
    await menu();
    await target.locator("#cv article span").evaluate(el => { el.textContent = "Upload failed"; });
    expect((await run("remove")).reason).toBe("saved");
    expect(await actions()).toEqual(["open-menu"]);
    await menu();
    await run("remove");
    await target.bringToFront();
    expect((await run("confirmDelete")).reason).toBe("interrupted");
    await options.bringToFront();
    expect(await actions()).toEqual(["open-menu", "delete"]);

    // Do not fall back to a shared picker if the actual CV button is unwired.
    await menu(signed.replace("picker.click();", "/* no chooser */"));
    await run("remove");
    expect(await run("confirmDelete")).toMatchObject({ removed: true });
    expect(await run("upload")).toMatchObject({ spec: { cv: "pdf", replaceCv: false } });
    expect((await run("fill", { cv: { name: "CV.pdf", type: "application/pdf", data: "JVBERi0=" } })).reason).toBe("attachment");
    expect(await actions()).toEqual(["open-menu", "delete", "confirm-delete", "choose-cv"]);
    await expect(target.locator("input[type=file]")).toHaveValue("");

    // Re-read the selected answer and both freshly uploaded cards on the
    // last step, even when the site's Ready badges and Send button stay on.
    await open(prompt);
    const { spec } = await run("form");
    await run("answers", { answers: { ukWork: true } });
    await run("answer", { contact });
    expect(await run("answer", { contact })).toMatchObject({ answered: true });
    await run("edit", { contact, spec });
    await run("remove");
    await run("confirmDelete");
    await run("upload");
    const cv = { name: "CV.pdf", type: "application/pdf", data: Buffer.from("%PDF-".padEnd(8192)).toString("base64") };
    expect(await run("fill", { cv, needsLetter: true })).toMatchObject({ filled: true });
    await expect(target.locator("#cv article span")).toHaveText("CV.pdf");
    expect(await run("validate")).toMatchObject({ needsLetter: true });
    expect(await run("letter", { letter: { ...cv, name: "Letter.pdf" } })).toMatchObject({ filled: true });
    await expect(target.locator("#support article span")).toHaveText("Letter.pdf");
    expect(await run("validate")).toMatchObject({ valid: true });
    const flip = () => target.locator("#questions button").evaluateAll(buttons => {
      for (const b of buttons) b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
    });
    await flip();
    expect((await run("submit")).reason).toBe("answers");
    await flip();
    for (const [slot, name] of [["support", "Letter.pdf"], ["cv", "CV.pdf"]]) {
      const label = target.locator(`#${slot} article span`);
      await label.evaluate(el => { el.textContent = "Other.pdf"; });
      expect((await run("submit")).reason).toBe("attachment");
      await label.evaluate((el, original) => { el.textContent = original; }, name);
    }
    await target.locator('input[type=tel]').evaluate(el => { (el as HTMLInputElement).value = "07700900999"; });
    expect((await run("submit")).reason).toBe("contact");
    expect(await actions()).toEqual(["answer-Yes", "open-menu", "delete", "confirm-delete", "choose-cv", "upload-cv", "choose-support", "upload-support"]);

    await open(signedInReceipt(companies[1]), success, app);
    expect((await run("receipt")).confirmed).toBe(true);
    expect((await run("receipt", null, { applicationId: "other" })).reason).toBe("mismatch");
    for (const html of [signedInReceipt("Another company"), signedInReceipt(companies[1]).replace("Applied", "Pending"),
      signedInReceipt(companies[1]).replace("sent!", "processing"), signedInReceipt(companies[1]).replace("BI Analyst", "HR Analyst")]) {
      await open(html, success, app);
      expect((await run("receipt")).confirmed).toBe(false);
    }
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify(report(), null, 2));
    await close();
  }
  expect(errors).toEqual([]);
});
