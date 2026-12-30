import { ADVERT_CHECKS } from "../../extension/advert.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { expect, login, shot, test, watch } from "./helpers";
import { launchExtension, useTabFocus } from "./fixtures/extension";
import { company, description, extraConsent, guest, host, number, posting, success, title, url } from "./fixtures/nijobfinder";

const blockDns = ["--host-resolver-rules=MAP *.nijobfinder.co.uk ~NOTFOUND, MAP *.nijobs.com ~NOTFOUND, MAP ats.example ~NOTFOUND"];
const settings = "/settings?tab=auto-apply";

test("NIJobFinder auto-apply: guest form, native multipart submission, receipt and uncertain result", async ({ page, baseURL }, info) => {
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  await login(page);
  await page.goto("/settings?tab=extension");
  await page.getByLabel("Name this browser").fill("Finder browser");
  await page.getByRole("button", { name: "Create connection code" }).click();
  const code = await page.getByLabel("Connection code").inputValue();
  const headers = { Authorization: "Bearer " + code.split("#")[1] };
  const download = await page.request.get("/api/extension/download");
  const { ctx, ext, close } = await launchExtension(await download.body(), ["http://127.0.0.1/*", host + "/*", "https://www.nijobs.com/*"], blockDns);
  const { errors, report } = watch(ctx);
  const visits: string[] = [];
  const posts: FormData[] = [];
  const writes: string[] = [];
  const changedAgreements = new Map([
    [3, guest(3).replace("<button data-hook", extraConsent + "<button data-hook")],
    [4, guest(4).replace("</form>", "</form>" + extraConsent)],
    [5, guest(5).replace('href="/terms-and-conditions"', 'href="/new-conditions"').replace('href="/contact-us"', 'href="/terms-and-conditions"')],
  ]);
  const job = async (id: string) => (await (await page.request.get("/api/export")).json()).jobs.find((j: { id: string }) => j.id === id);
  const tracked = (i: number) => url(i) + "?TrackID=2310&pcid=example#application-form";
  const status = async (url: string) => (await page.request.get("/api/extension/status", { headers, params: { url } })).json();
  const capture = async (i: number, href = tracked(i)) => {
    const saved = await (await page.request.post("/api/extension/capture", { headers, data: { url: href, jsonLd: [posting(i)], text: description, advertChecks: ADVERT_CHECKS, incomplete: false } })).json();
    expect(saved).toMatchObject({ ok: true, duplicate: false });
    await expect.poll(async () => (await job(saved.id)).matchScore).toBeGreaterThan(80);
    return saved;
  };
  try {
    ctx.on("page", p => {
      const focus = () => {
        if (p.url().startsWith(host + "/")) void useTabFocus(p).catch(e => errors.push(String(e)));
      };
      p.on("domcontentloaded", focus);
      focus();
    });
    await ctx.exposeBinding("observeField", (_, name: string) => writes.push(name));
    await ctx.route("**/*", async route => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.origin === baseURL || u.protocol === "chrome-extension:") return route.continue();
      if (u.origin === host) {
        if (u.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (req.method() === "GET" && u.href === host + "/job/" + number(2)) {
          visits.push(u.href);
          return route.fulfill({ contentType: "text/html", body: success });
        }
        for (const i of [0, 1, 2, ...changedAgreements.keys()]) {
          if (req.method() === "GET" && u.pathname === new URL(url(i)).pathname) {
            visits.push(u.href);
            const observer = `<script>
              for (const event of ["input","change"]) document.addEventListener(event, e => observeField(event + ":" + e.target.name));
              document.addEventListener("click", e => observeField("click:" + e.target.innerText.trim()));
            </script>`;
            const page = changedAgreements.get(i) ?? guest(i);
            return route.fulfill({ contentType: "text/html", body: page + observer });
          }
          if (req.method() === "POST" && u.href === host + "/job/" + number(i)) {
            const contentType = req.headers()["content-type"];
            const data = await new Response(new Uint8Array(req.postDataBuffer()!), { headers: { "content-type": contentType } }).formData();
            posts.push(data);
            const body = i === 0 ? success + "<a href='/'>More Results</a>" : '<div role="status">You have successfully applied for this job</div>';
            return route.fulfill({ contentType: "text/html", body });
          }
        }
      }
      errors.push("Unexpected request " + req.url());
      return route.abort();
    });
    const options = await ctx.newPage();
    await options.goto(ext + "/options.html");
    await options.getByLabel("Connection code").fill(code);
    await options.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(options.getByText("Connected as “Finder browser”.")).toBeVisible();
    const saved = await capture(0);
    expect((await job(saved.id)).url).toBe(url(0));
    expect((await status(host + "/job/" + number(0))).existing.id).toBe(saved.id);
    await page.goto(settings);
    const finder = page.getByRole("checkbox", { name: /^NIJobFinder/ });
    const niJobs = page.getByRole("checkbox", { name: /^NIJobs/ });
    await expect(finder).not.toBeChecked();
    await expect(niJobs).toBeChecked();
    await expect(page.getByText(/Linen Exchange · Site not selected/)).toBeVisible();
    await page.getByLabel("Connected browser", { exact: true }).selectOption({ label: "Finder browser" });
    await page.getByLabel("Daily limit").fill("20");
    await page.getByRole("radio", { name: /Check forms only/ }).check();
    const save = page.getByRole("button", { name: "Save auto-apply settings" });
    await save.click();
    await expect(page.getByText("Checking only", { exact: true })).toBeVisible();
    const message = options.locator("#ni-message");
    const check = options.getByRole("button", { name: "Check now" });
    const run = async () => {
      await check.click();
      await expect(check).toBeEnabled({ timeout: 45_000 });
    };
    await options.getByRole("button", { name: "Start NIJobFinder checks" }).click();
    await expect(message).toContainText("Select the same site");
    expect(visits).toEqual([]);
    await niJobs.uncheck();
    await expect(save).toBeDisabled();
    await finder.check();
    await save.click();
    await expect(page.getByText(/1 waiting above 80/)).toBeVisible();
    await run();
    await expect(message).toContainText("Nothing was filled or sent");
    expect(visits).toEqual([url(0)]);
    expect(writes).toEqual([]);
    expect(posts).toEqual([]);
    expect((await job(saved.id)).documents).toEqual([]);
    expect((await status(tracked(1))).autoApplyOnSave).toBe(false);
    await shot(options, "finder-options", info.project.name);
    await page.reload();
    await page.getByRole("radio", { name: /Apply automatically/ }).check();
    await expect(page.getByText(/1 saved job meets/)).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Allow replacement/ })).toHaveCount(0);
    const confirm = page.getByRole("checkbox", { name: /I authorise/ });
    await confirm.check();
    await niJobs.check();
    await expect(confirm).not.toBeChecked();
    await niJobs.uncheck();
    await expect(confirm).toHaveAccessibleName(/on NIJobFinder/);
    await confirm.check();
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await shot(page, "finder-rules", info.project.name);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await expect(confirm).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await shot(page, "finder-mobile", info.project.name);
    await finder.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    for (const site of [niJobs, finder]) {
      expect(await site.evaluate(el => {
        const r = el.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
      })).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("mobile-sites.png") });
    await save.click();
    await expect(page.getByText("Applying automatically", { exact: true })).toBeVisible();
    expect((await status("https://www.nijobs.com/job/2098100")).autoApplyOnSave).toBe(false);
    expect((await status(tracked(1))).autoApplyOnSave).toBe(true);
    // Starting one board must never pick up a different board's queued submission.
    await options.getByRole("button", { name: "Start NIJobs checks" }).click();
    await expect(message).toContainText("Select the same site");
    await expect(options.locator("#ni-state")).toHaveText("Running · NIJobs and NIJobFinder");
    expect(visits).toEqual([url(0)]);
    expect(posts).toEqual([]);
    await run();
    await expect(message).toContainText("NIJobFinder confirmed submission");
    expect(visits).toEqual([url(0), url(0)]);
    expect(posts).toHaveLength(1);
    const form = posts[0];
    expect(form.get("firstName")).toBe("Alex");
    expect(form.get("lastName")).toBe("Example");
    expect(form.get("email")).toBe("alex@example.com");
    expect(form.get("coverLetter")).toContain("Dear Hiring Manager");
    expect(form.get("coverLetter")).toContain("BI Analyst role at Linen Exchange");
    for (const key of ["cvDatabaseOptIn", "jobAlerts", "_up_SiteMarketing", "_up_ThirdPartyMarketing"]) expect(form.has(key)).toBe(false);
    const pdf = form.get("cv") as File;
    expect(pdf.name).toBe("Alex-Example-CV-Linen-Exchange.pdf");
    expect(pdf.size).toBeGreaterThan(1000);
    expect(pdf.size).toBeLessThanOrEqual(1_000_000);
    expect(await pdf.slice(0, 5).text()).toBe("%PDF-");
    expect(writes).toEqual([...["firstName", "lastName", "email", "coverLetter", "cv"].flatMap(k => ["input:" + k, "change:" + k]), "click:Send application"]);
    const sent = await job(saved.id);
    expect(sent.application).toMatchObject({ status: "applied", method: "NIJobFinder auto-apply" });
    expect(sent.submittedDocuments).toHaveLength(2);
    await page.goto("/jobs/" + saved.id);
    await expect(page.getByRole("link", { name: "NIJobFinder auto-apply" })).toBeVisible();
    await expect(page.getByLabel("Via", { exact: true })).toHaveValue("NIJobFinder auto-apply");

    const site = await ctx.newPage();
    await site.goto(tracked(1));
    const tabId = await options.evaluate<number>('chrome.tabs.query({url:"https://www.nijobfinder.co.uk/*"}).then(t => t[0].id)');
    const popup = await ctx.newPage();
    await popup.setViewportSize({ width: 360, height: 600 });
    await popup.goto(ext + "/popup.html?tab=" + tabId);
    await expect(popup.getByText(/NIJobFinder auto-apply is on/)).toBeVisible();
    await expect(popup.getByLabel("Employer")).toHaveValue(company(1));
    await shot(popup, "finder-save", info.project.name);
    const response = popup.waitForResponse(r => r.url().endsWith("/api/extension/capture") && r.request().method() === "POST");
    await popup.getByRole("button", { name: "Save to Jobs" }).click();
    const savedCapture = await response;
    expect(savedCapture.request().postDataJSON()).toMatchObject({ advertChecks: ADVERT_CHECKS, incomplete: false });
    const second = await savedCapture.json();
    await expect(popup.getByText("Saved to Jobs.")).toBeVisible();
    await popup.close();
    await site.close();
    await expect.poll(async () => (await job(second.id)).matchScore).toBeGreaterThan(80);
    await run();
    expect(posts).toHaveLength(2);
    expect((await job(second.id)).application).toBeNull();
    await run();
    await expect(message).toContainText("No eligible saved jobs");
    expect(posts).toHaveLength(2);
    await page.goto(settings);
    await expect(page.getByText("Check NIJobFinder", { exact: true })).toBeVisible();
    await expect(page.getByText(/NIJobFinder may have received/)).toBeVisible();
    await shot(page, "finder-activity", info.project.name);

    // Simulate the tab navigating before Chrome can inject the click.
    // The new document has a genuine-looking banner on the same listing.
    const lost = await capture(2);
    const redirected = host + "/job/" + number(2);
    await ctx.serviceWorkers()[0].evaluate(`(() => {
      const execute = chrome.scripting.executeScript;
      chrome.scripting.executeScript = async injection => {
        if (injection.args?.[1] !== "submit") return execute(injection);
        chrome.scripting.executeScript = execute;
        const tabId = injection.target.tabId;
        const loaded = new Promise(resolve => {
          const listen = (id, change) => {
            if (id !== tabId || change.status !== "complete") return;
            chrome.tabs.onUpdated.removeListener(listen);
            resolve();
          };
          chrome.tabs.onUpdated.addListener(listen);
        });
        await chrome.tabs.update(tabId, { url: ${JSON.stringify(redirected)} });
        await loaded;
        return execute(injection);
      };
    })()`);
    await run();
    expect(visits.at(-1)).toBe(redirected);
    expect(posts).toHaveLength(2);
    expect((await job(lost.id)).application).toBeNull();
    await page.goto("/jobs/" + lost.id);
    await expect(page.getByText("Check NIJobFinder", { exact: true })).toHaveCount(1);
    const count = writes.length;
    for (const i of changedAgreements.keys()) {
      const extra = await capture(i);
      await run();
      expect(visits.at(-1)).toBe(url(i));
      expect(writes).toHaveLength(count);
      expect(posts).toHaveLength(2);
      expect((await job(extra.id)).documents).toEqual([]);
    }
    const previousVisits = visits.length;
    const rejected = url(6) + "?utm_source=https%3A%2F%2Fexample.com";
    expect((await status(rejected)).autoApplyOnSave).toBe(false);
    const ambiguous = await capture(6, rejected);
    expect((await job(ambiguous.id)).url).toBe(rejected);
    await run();
    await expect(message).toContainText("No eligible saved jobs");
    expect(visits).toHaveLength(previousVisits);
    await page.goto(settings);
    await page.getByRole("button", { name: "Stop auto-apply" }).click();
    await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
    await options.getByRole("button", { name: "Stop checks" }).click();
    await expect(options.locator("#ni-state")).toHaveText("Stopped");
    await expect.poll(() => options.evaluate('chrome.alarms.get("nijobs").then(a => !!a)')).toBe(false);
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify({ ...report(), visits, posts: posts.length, writes }, null, 2));
    await close();
  }
  expect(errors).toEqual([]);
});

test("NIJobFinder auto-apply: rejects changed adverts, extra choices, altered uploads and unrelated receipts", async ({ page, baseURL }, info) => {
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  await login(page);
  const download = await page.request.get("/api/extension/download");
  const { ctx, ext, close } = await launchExtension(await download.body(), [host + "/*"], blockDns);
  const { errors, report } = watch(ctx);
  let markup = "";
  try {
    await ctx.route("**/*", route => {
      const req = route.request();
      if (req.url().startsWith(ext)) return route.continue();
      if (req.url() === host + "/favicon.ico") return route.fulfill({ status: 204 });
      if (req.method() === "GET" && [url(0), url(1)].includes(req.url())) return route.fulfill({ contentType: "text/html", body: markup });
      errors.push("Unexpected request " + req.url());
      return route.abort();
    });
    const target = await ctx.newPage();
    const options = await ctx.newPage();
    await options.goto(ext + "/options.html");
    const task = { id: "finder", site: "NIJobFinder", listing: "nijobfinder:" + number(0), title, company: company(0), mode: "send",
      descriptionHash: createHash("sha256").update(description.toLowerCase()).digest("hex") };
    // Invoke the downloaded function in its isolated world with no token.
    const run = (step: string, data?: unknown) => options.evaluate<{
      reason?: string; spec?: { cv: string; field: string; letter: string }; filled?: boolean; valid?: boolean; confirmed?: boolean;
    }>(`(async () => {
      const { niJobFinderStep } = await import(chrome.runtime.getURL("nijobfinder.js"));
      const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(host + "/*")} });
      const { advertNotices } = await import(chrome.runtime.getURL("advert.js"));
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: advertNotices });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: niJobFinderStep,
        args: ${JSON.stringify([task, step, data ?? null])} });
      return frame.result;
    })()`);
    const base = guest(0);
    const visit = async (html = base, href = url(0)) => {
      markup = html;
      await target.goto(href);
      await useTabFocus(target);
      return run("inspect");
    };
    const spec = (await visit()).spec;
    expect(spec).toEqual({ field: "required", letter: "text", cv: "pdf", replaceCv: false });
    const sharing = "label:has([name=cvDatabaseOptIn])";
    expect((await visit(base + `<style>label[for=email]::after { content: "*" }
      ${sharing}::after { content: "required"; display: none }</style>`)).spec).toEqual(spec);
    const named = base.replace('name="cv"', 'name="cv" aria-describedby="cv-help-text"')
      .replace('name="jobAlerts"', 'name="jobAlerts" aria-labelledby="alerts"') +
      '<span hidden id="alerts">Email me similar jobs when they become available</span>';
    expect((await visit(named)).spec).toEqual(spec);
    expect((await visit(named + '<style>#alerts::after { content: "*" }</style>')).reason).toBe("question");
    expect((await visit(named + '<span hidden id="cv-help-text">Other file</span>')).reason).toBe("question");
    const facts = "<dt>Job reference</dt><dd>123456</dd><dt>Salary</dt><dd>Not disclosed</dd>";
    const listing = base.replace("</dl>", facts + "</dl>") + "<footer>If you have any questions, please contact us.</footer>";
    expect((await visit(listing)).spec).toEqual(spec);
    expect((await visit(listing.replace(facts, "<dt>Please quote</dt>" + facts))).reason).toBe("advert");
    await visit("<p>Thank you</p>");
    expect((await run("receipt")).confirmed).toBe(false);
    for (const role of ["status", "alert"]) {
      await visit(`<div role="${role}">You have successfully applied for this job</div>`);
      expect((await run("receipt")).confirmed).toBe(false);
    }
    expect((await visit(base.replaceAll("Write SQL", "WriteSQL"))).reason).toBe("advert");
    expect((await visit(base + "<section><h2>How to apply</h2>Attach two references.</section>")).reason).toBe("advert");
    expect((await visit(base + "<strong>How to apply for this role?</strong><p>CVs will not be accepted.</p>")).reason).toBe("advert");
    expect((await visit(base + "<p>Do not use A<em>I</em> to draft your application.</p>")).reason).toBe("advert");
    expect((await visit(base + "<p>When applying, state</p><p>your salary expectations.</p>")).reason).toBe("advert");
    expect((await visit(base.replace("<textarea ", '<textarea aria-description="Write this in your own words" '))).reason).toBe("question");
    // Capture decodes HTML entities in the structured heading and employer.
    const escaped = base.replace('"title":"BI Analyst"', '"title":"BI&#32;Analyst"')
      .replace('"name":"Linen Exchange"', '"name":"Linen&#32;Exchange"');
    expect((await visit(escaped)).spec).toEqual(spec);
    for (const markup of [
      "&lt;p&gt;" + description + "&lt;/p&gt;",
      "&amp;lt;p&amp;gt;" + description + "&amp;lt;/p&amp;gt;",
      "<p>Write SQL</p>&lt;p&gt;" + description.slice(9) + "&lt;/p&gt;",
    ]) {
      // Only the first occurrence, in JSON-LD, changes. The visible text must still agree.
      const encoded = base.replace("<p>" + description + "</p>", markup);
      expect((await visit(encoded)).spec).toEqual(spec);
      expect((await visit(encoded.replace("Write SQL", "Write Java"))).reason).toBe("advert");
    }
    expect((await visit(base.replace(".doc,.docx,.pdf,.rtf", ".docx"))).spec?.cv).toBe("docx");
    for (const [from, to, reason] of [
      [url(0), url(1), "mismatch"],
      ["<h1>BI Analyst", "<h1>Another title", "mismatch"],
      ["Linen Exchange</a>", "Someone Else</a>", "mismatch"],
      ['value="REF-0"', 'value="REF-1"', "mismatch"],
      ['"directApply":true', '"directApply":false', "external"],
      ['"directApply":true', '"directApply":true,"validThrough":"2020-02-01"', "closed"],
      ["Write SQL", "Write Java", "advert"],
      ['class="mds-prose"><p>Write SQL', 'class="mds-prose"><p>Changed', "advert"],
      ['href="#application-form"', 'href="https://ats.example/apply"', "external"],
      ['action="/job/' + number(0), 'action="/job/' + number(1), "destination"],
      ['method="POST"', 'method="GET"', "destination"],
      ['multipart/form-data', 'application/x-www-form-urlencoded', "destination"],
      ['<button data-hook', '<button formaction="https://ats.example" data-hook', "destination"],
      ["Send application", "Create account", "destination"],
      ["</form>", "<button>Send application</button></form>", "destination"],
      ["</form>", '<input type="hidden" name="cvDatabaseOptIn" value="true"></form>', "question"],
      ['<input type="checkbox" name="cvDatabaseOptIn" value="true">', "", "form"],
      ["</form>", '<label>Additional question<input name="other"></label></form>', "question"],
      ["</form>", '<p>I agree to enrol</p></form>', "question"],
      ["</form>", '<p>By clicking send application you agree to further marketing.</p></form>', "question"],
      ["</form>", '<p>By applying, you confirm that you have a driving licence.</p></form>', "question"],
      ["<button data-hook", extraConsent + "<button data-hook", "question"],
      ["</form>", "</form>" + extraConsent, "question"],
      ["who may contact you.", "who may contact you and share your CV.", "question"],
      ['href="/terms-and-conditions"', 'href="/new-conditions"', "question"],
      ['href="/logon">Sign in', 'href="/profile">Manage your account', "login"],
      ["</form>", '<input type="checkbox" name="consent"></form>', "question"],
      ["</form>", '<div role="checkbox">Subscribe</div></form>', "question"],
      ["</form>", '<iframe title="Challenge"></iframe></form>', "login"],
      ["</form>", '<div role="dialog">Check your identity</div></form>', "login"],
      ["</main>", success + "</main>", "closed"],
      ["Add a cover message <span>required</span>", "Optional cover message", "question"],
      ["</textarea>", "My saved draft</textarea>", "saved"],
      ['name="jobAlerts"', 'name="jobAlerts" required', "question"],
      ['value="true">Save my CV', 'value="true" aria-describedby="must"><span hidden id="must">Mandatory</span>Save my CV', "question"],
      ["me for new roles", 'me for new roles<img alt="*">', "question"],
      ['id="firstName"', 'id="firstName" aria-label="Referee name"', "question"],
      ['id="lastName"', 'id="lastName" autocomplete="organization"', "question"],
      ["Email me similar jobs", "I confirm my eligibility", "question"],
      [".doc,.docx,.pdf,.rtf", ".txt", "attachment"],
      ["1MB", "100 KB", "attachment"],
    ]) {
      expect(base).toContain(from);
      expect((await visit(base.replace(from, to))).reason, to).toBe(reason);
    }
    for (const name of ["cvDatabaseOptIn", "jobAlerts", "_up_SiteMarketing", "_up_ThirdPartyMarketing"]) {
      expect((await visit(base.replace('name="' + name + '"', 'checked name="' + name + '"'))).reason, name).toBe("saved");
    }
    const contact = { name: "Alex Example", email: "alex@example.com" };
    const cv = { name: "Tailored.pdf", type: "application/pdf", data: "JVBERi0=" };
    const files = { cv, letter: "Dear Hiring Manager,\n\nPlease find my CV enclosed." };
    // A queued change can alter the spoken instruction without changing innerText.
    for (const rule of [
      `${sharing}::after { content: " (required)" }`,
      `${sharing} i::after { content: " *" / " required" }`,
      'label[for=coverLetter] span::before { content: "Do not use AI." }',
    ]) {
      await visit(base.replace("me for new roles", 'me for new roles<i style="display:contents"></i>'));
      expect((await run("edit", { spec, contact })).spec).toEqual(spec);
      await target.locator("#email").evaluate((el, css) => el.addEventListener("input", () => queueMicrotask(() => {
        document.head.appendChild(document.createElement("style")).textContent = css;
      })), rule);
      expect(await run("fill", files), rule).toEqual({ reason: "question" });
      await expect(target.locator("#email")).toHaveValue(contact.email);
      await expect(target.locator("#coverLetter")).toHaveValue("");
      await expect(target.locator("#cv")).toHaveValue("");
    }
    await visit(base.replace('type="email"', 'type="email" value="other@example.com"'));
    expect((await run("edit", { spec, contact })).reason).toBe("contact");
    await visit();
    expect((await run("edit", { spec, contact: { ...contact, name: "Alex" } })).reason).toBe("contact");
    await target.bringToFront();
    expect((await run("edit", { spec, contact })).reason).toBe("interrupted");
    await options.bringToFront();
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    expect((await run("fill", { cv, letter: "" })).reason).toBe("attachment");
    expect((await run("fill", { ...files, cv: { ...cv, data: Buffer.alloc(1_000_001).toString("base64") } })).reason).toBe("size");
    await expect(target.locator("#email")).toHaveValue("");
    await expect(target.locator("#cv")).toHaveValue("");
    expect((await run("fill", files)).filled).toBe(true);
    await expect(target.locator("#cv")).toBeHidden();
    const label = target.locator(".mds-file-upload__file-name");
    await expect(label).toHaveText(cv.name);
    expect((await run("validate")).valid).toBe(true);
    // Change the form after validation, as if a site handler ran during
    // the server's final authorisation. No submission may get through.
    const submit = "[data-hook=submit-application-button]";
    await target.locator(submit).evaluate(button => button.addEventListener("click", () => button.setAttribute("data-clicked", "yes")));
    const required = await target.addStyleTag({ content: `${sharing}::before { content: "*" }` });
    expect((await run("submit")).reason).toBe("question");
    await required.evaluate(el => el.parentNode!.removeChild(el));
    for (const [selector, position] of [[submit, "beforebegin"], ["#application-form form", "afterend"]] as const) {
      await target.locator(selector).evaluate((el, { position, html }) => el.insertAdjacentHTML(position, html), { position, html: extraConsent });
      expect((await run("submit")).reason).toBe("question");
      await target.getByText("Submission authorises NIJobFinder").evaluate(el => el.remove());
    }
    const link = (name: string, href: string) => target.getByRole("link", { name }).evaluate((a, path) => a.setAttribute("href", path), href);
    await link("terms and conditions", "/new-conditions");
    await link("contact us", "/terms-and-conditions");
    expect((await run("submit")).reason).toBe("question");
    await link("terms and conditions", "/terms-and-conditions");
    await link("contact us", "/contact-us");
    await expect(target.locator(submit)).not.toHaveAttribute("data-clicked", "yes");
    for (const attribute of ["aria-label", "placeholder"]) {
      const message = target.locator("#coverLetter");
      await message.evaluate((el, key) => el.setAttribute(key, "State your salary expectations"), attribute);
      expect((await run("submit")).reason).toBe("question");
      await message.evaluate((el, key) => el.removeAttribute(key), attribute);
    }
    for (const [selector, value, reason] of [
      ["#firstName", "Bob", "attachment"], ["#email", "bob@example.com", "attachment"], ["#coverLetter", "Other", "attachment"],
    ]) {
      const field = target.locator(selector);
      const original = await field.inputValue();
      // Mutate as the page would. A Playwright fill takes focus and would
      // only exercise the separate user-takeover guard tested above.
      const change = (v: string) => field.evaluate((el, next) => { (el as HTMLInputElement).value = next; }, v);
      await change(value);
      expect((await run("submit")).reason).toBe(reason);
      await change(original);
    }
    const share = (on: boolean) => target.locator("[name=cvDatabaseOptIn]").evaluate((el, checked) => { (el as HTMLInputElement).checked = checked; }, on);
    await share(true);
    expect((await run("submit")).reason).toBe("saved");
    await share(false);
    await label.evaluate(el => { el.textContent = "Another.pdf"; });
    expect((await run("submit")).reason).toBe("attachment");
    await label.evaluate((el, name) => { el.textContent = name; }, cv.name);
    await target.locator("#cv").setInputFiles({ name: cv.name, mimeType: cv.type, buffer: Buffer.from("different") });
    expect((await run("submit")).reason).toBe("attachment");
    await visit(success, url(1));
    expect((await run("receipt")).confirmed).not.toBe(true);
    await visit('<section id="job-description">' + success + "</section>");
    expect((await run("receipt")).confirmed).toBe(false);
    await visit(success + '<script type="application/ld+json">' + posting(1) + '</script>');
    expect((await run("receipt")).confirmed).not.toBe(true);
    await visit(success + '<div class="mds-message--error">Unable to send</div>');
    expect((await run("receipt")).confirmed).toBe(false);
    await visit('<div>You have successfully applied for this job previously</div>');
    expect((await run("receipt")).confirmed).toBe(false);
    await visit(success);
    expect((await run("receipt")).confirmed).toBe(true);
  } finally {
    fs.writeFileSync(info.outputPath("extension-browser-health.json"), JSON.stringify(report(), null, 2));
    await close();
  }
  expect(errors).toEqual([]);
});

test("cross-board duplicate review links to the tracked vacancy with auto-apply off", async ({ page, baseURL }, info) => {
  if (process.env.E2E_BASE_URL || process.env.E2E_LIVE || !baseURL?.startsWith("http://127.0.0.1:")) throw new Error("Requires the managed local mock app.");
  await login(page);
  await page.goto("/settings?tab=extension");
  await page.getByLabel("Name this browser").fill("Duplicate review");
  await page.getByRole("button", { name: "Create connection code" }).click();
  const code = await page.getByLabel("Connection code").inputValue();
  const headers = { Authorization: "Bearer " + code.split("#")[1] };
  const capture = async (url: string, title: string) => {
    const response = await page.request.post("/api/extension/capture", { headers, data: {
      url, jsonLd: [posting(0)], text: description, advertChecks: ADVERT_CHECKS, incomplete: false, fields: { title, company: "Dockside Analytics" },
    } });
    const saved = await response.json();
    expect(saved).toMatchObject({ ok: true, duplicate: false });
    // The mock assessment finishes after capture returns. Wait before loading the server-rendered preview.
    await expect.poll(async () => {
      const { jobs } = await (await page.request.get("/api/export")).json();
      return jobs.find((job: { id: string }) => job.id === saved.id)?.matchScore;
    }).toBeGreaterThan(80);
    return saved.path as string;
  };
  const tracked = await capture("https://www.nijobs.com/job/900005432", "BI Analyst");
  const copy = await capture(url(45), "BI Analyst – Belfast (Hybrid)");
  await page.goto(tracked);
  await page.getByLabel("Status", { exact: true }).selectOption("preparing");
  await page.getByRole("button", { name: "Track this application" }).click();
  await expect(page.getByText("Marked as preparing.")).toBeVisible();
  await page.goto(settings);
  await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
  const row = page.locator("#saved li").filter({ has: page.locator(`a[href="${copy}"]`) });
  await expect(row).toContainText("Possible duplicate");
  const review = row.getByRole("link", { name: "Review matching vacancy" });
  await expect(review).toHaveAttribute("href", tracked);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 920 });
    await review.scrollIntoViewIfNeeded();
    await expect(review).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await shot(page, "duplicate-review-" + width, info.project.name);
  }
  await review.click();
  await expect(page).toHaveURL(tracked);
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("preparing");
});
