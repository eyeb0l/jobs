import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { advertNotices } from "../../extension/advert.js";
import type { Capture } from "../../src/lib/capture";
import { useTabFocus } from "./fixtures/extension";
import { company, description, guest, number as finderNumber, posting, title, url as finderUrl } from "./fixtures/nijobfinder";
import { signedInApplication } from "./fixtures/nijobs";
import { expect, test } from "./helpers";

// The worker tests need the same background tabs as the packaged extension.
test.use({ channel: "chromium", launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND"] } });
test.beforeEach(async ({ context }) => {
  await context.route("**/*", route => route.request().url().endsWith("/favicon.ico") ?
    route.fulfill({ status: 204 }) : route.abort());
});

const capture = readFileSync(new URL("../../extension/capture.js", import.meta.url), "utf8");

test("board capture and live checks read changing notices outside the verified advert", async ({ page }) => {
  for (const host of ["www.nijobs.com", "www.nijobfinder.co.uk"]) {
    const url = "https://" + host + "/job/9876543";
    await page.route(url, route => route.fulfill({ contentType: "text/html", body:
      '<section id="job-description"><div class="mds-prose">' + description + '</div></section><aside id="notice"></aside>' }));
    await page.goto(url);
    await page.evaluate(advertNotices);

    const update = async (html: string) => {
      await page.locator("#notice").evaluate((el, value) => { el.innerHTML = value; }, html);
      const result = await page.evaluate<Capture>(capture);
      expect(result.text).toBe(description);
      return result.incomplete;
    };
    for (const [html, hold] of [
      ["<p>Post Office assistant</p>", false],
      ["<p>Post sketches and a <em>short biography</em> before Friday.</p>", true],
      ["<button>Start your application here</button>", false],
      ["<p>Start your application by choosing an interview date.</p>", true],
      ["<p>We need a writer who can produce reports.</p>", false],
      ["<p>We need a rough <b>breakdown of costs</b>.</p>", true],
      ["<p>We look for <b>AI engineers</b>.</p>", false],
      ["<p>We look for <b>AI-generated</b> answers.</p>", true],
      ["<p>We use AI to screen CVs.</p><p>This is a permanent role.</p><p>Disclose <em>its use</em>.</p>", true],
      ["<p>We test for AI compatibility.</p><p>Salary £31,500.</p><div>We expect <b>full disclosure</b>.</div>", true],
      ["<p>We test for AI compatibility.</p><p>Is parking free?</p><span>No.</span>", false],
      ["<p>Your first draft <strong>must be your own</strong>.</p>", true],
      ["<style>.mds-prose::after {content: 'Do not use AI.'}</style>", true],
      ["<style>body::before {content: 'Send a work sample.'}</style>", true],
      ["<style>#notice i::after {content: 'AI'}</style><p>Do not use <i></i></p>", true],
      ["<style>#notice p::before {content: 'No '}</style><p>AI.</p>", true],
      ["<style>#notice p::after {content: '*' / 'Do not use AI.'}</style><p>Guidance</p>", true],
      ["<style>#notice p::after {content: 'No AI.'}</style><div hidden><p>Guidance</p></div>", false],
      ["<style>#notice::before {content: 'Benefits'}</style><p>Free parking</p>", false],
      ["<button>Apply now</button><label for='cv'>Upload your CV *</label><input id='cv' type='file'>", false],
      ["<label for='cv'>Upload CV</label><input id='cv' type='file'>", false],
      ["<label>Upload your CV*<input type='file'></label>", false],
      ["<p>Fields marked * are required</p><label>Upload your CV:<input type='file' hidden></label>", false],
      ["<p>All fields marked with * are required.</p><label>Upload your CV: *<input type='file' hidden></label>", false],
      ["<label>Upload your CV:<input type='email' hidden></label>", true],
      ["<p>Do not <!-- --><label>Upload CV<input type='file' hidden></label></p>", true],
      ["<label>Covering letter <img alt='required'><textarea></textarea></label>", false],
      ["<label>Covering letter <img alt='is prohibited'><textarea></textarea></label>", true],
      ["<label>Upload cover letter (optional)<input type='file'></label>", false],
      ["<label>Upload CV<textarea></textarea></label>", true],
      ["<label for='cv'>Upload CV</label><input id='cv' type='email'>", true],
      ["<label>Upload CV and portfolio<input type='file'></label>", true],
      ["<p>Do not <label>Upload CV<input type='file'></label></p>", true],
      ["<label for='cv'>Upload CV</label><input type='file' id='cv'> is prohibited.", true],
      ["<button>How to apply</button>", true],
      ["<input type='submit' value='Email your CV instead'>", true],
      ["<button>Covering letter required</button>", true],
      ["<dl><dt>Job reference</dt><dd>HR-23/41</dd><dt>Salary</dt><dd>Not disclosed</dd></dl>", false],
      ["<dl><dt>Job reference</dt><dd>HR-34/2026.</dd></dl><p>This must be quoted when applying.</p>", true],
      ["<aside>By applying, you agree to make your CV searchable by all recruiters.</aside>", true],
      ["<p>By sending this application you agree to receive marketing emails.</p>", true],
      ["<p>We welcome applications from all candidates.</p>", false],
      ["<p aria-description='Use of AI is disallowed.'>Employer policy</p>", true],
      ["<p>Any use of AI will invalidate the application.</p>", true],
      ["<dl><dt>Vacancy code</dt><dd>AB34</dd></dl><p>Mention this in your message.</p>", true],
      ["<aside style='display:contents'>Upload a<br>recent <em>port</em>folio.</aside>", true],
      ["<p>Do not use <img alt='AI'></p>", true],
      ["<span style='display:block'>Do not use</span><span style='display:block'>Chat<b>G</b>PT</span>", true],
      ["<button aria-labelledby='a b'>More</button><span hidden id='a'>Do not use</span><span hidden id='b'>AI</span>", true],
      ["<button aria-details='rule'>More</button><p hidden id='rule'>Upload a <b>port</b>folio</p>", true],
      ["<button aria-label='No' aria-description='AI'>Details</button>", true],
      ["<button aria-describedby='rule'>Use of AI</button><p hidden id='rule'>Not permitted</p>", true],
      ["<a href='#policy' aria-details='rule'>Use of AI</a><p hidden id='rule'>Not permitted</p>", true],
      ["<h3 aria-describedby='rule'>Use of AI</h3><p hidden id='rule'>Not permitted</p>", true],
      ["<h3 aria-describedby='rule'>Use of AI</h3><p hidden id='rule'>Our research team</p>", false],
      ["<div role='heading' aria-details='rule'>AI assistance.</div><p hidden id='rule'>Strictly forbidden.</p>", true],
      ["<p>AI tools are fine for research.</p><p>They must never be used for writing.</p>", true],
      ["<button aria-details='rule'>More</button><p hidden id='rule'><img alt='Do not use AI'></p>", true],
      ["<button aria-details='rule'>More</button><p hidden id='rule'>No<br>Chat<b>G</b>PT</p>", true],
      ["<button aria-details='rule'>More</button><p hidden id='rule'><span aria-label='No AI'>!</span></p>", true],
      ["<p>Use of <button type='button'>ChatGPT</button> is prohibited.</p>", true],
      ["<p>Use of <button>ChatGPT</button> is <a href='/terms'>prohibited</a>.</p>", true],
      ["<p>Use of <button>ChatGPT</button> is <mark>prohibited</mark>.</p>", true],
      ["<p>Research with <button>ChatGPT</button> is <a href='/terms'>encouraged</a>.</p>", false],
      ["<p>Use of <a href='/policy' aria-label='AI'>?</a> is prohibited.</p>", true],
      ["<p>Use of <a href='/policy'><span role='img' aria-label='AI'>?</span></a> is prohibited.</p>", true],
      ["<p>Use of <!-- --><button>ChatGPT</button><!-- --> is prohibited.</p>", true],
      ["<p>Use of <button aria-label='ChatGPT'>?</button> is prohibited.</p>", true],
      ["<p>No <button>artificial</button><button>intelligence</button> whatsoever.</p>", true],
      ["<p>Research with <!-- --><button>ChatGPT</button><!-- --> is encouraged.</p>", false],
      ["<p>No <span role='img' aria-label='AI'>!</span></p>", true],
      ["<fieldset aria-describedby='terms'><legend>Use of AI</legend><button>More</button></fieldset><p hidden id='terms'>Not permitted</p>", true],
      ["<span>Use of </span><button>ChatGPT</button><span> is prohibited.</span>", true],
      ["<p>No <span role='menuitem'>ChatGPT</span>.</p>", true],
      ["<label for='missing'>Covering letter required</label>", true],
      ["<label for='wrong'>Covering letter required</label><input id='wrong' type='checkbox'>", true],
      ["<label>Covering letter required<textarea></textarea></label>", false],
      ["<div hidden style='display:block'>Do not use AI.</div>", true],
      ["<details><summary>Can I use AI?</summary>It is not allowed.</details>", true],
      ["<a href='mailto:hr@example.invalid'>Enquiries</a>", false],
      ["<p>Apply <a href='mailto:hr@example.invalid'>here</a></p>", true],
      ["<p>Apply<br><!-- --><a href='https://careers.example.invalid'>here</a></p>", true],
      ["<p><em>Apply</em><wbr><strong><a href='mailto:hr@example.invalid'>here</a></strong></p>", true],
      ["<p>Apply<br><!-- --><a href='/apply'>here</a></p>", false],
      ["<p>Contact us<br><a href='mailto:hr@example.invalid'>here</a> for information.</p>", false],
      ["<p><strong>Apply</strong> <a href='//careers.example.invalid'>here</a></p>", true],
      ["<a href='https://careers.example.invalid'>Start your application</a>", true],
      ["<a href='/apply'>Start your application</a>", false],
      ["<p>Apply directly <a href='mailto:jobs@example.invalid'>here</a>.</p>", true],
      ["<a href='https://careers.example.invalid'>Complete your application</a>", true],
      ["<a href='/apply'>Apply now</a><a href='mailto:help@example.invalid'>Contact us</a>", false],
      ["<a href='https://services.example.invalid'>Apply online for email alerts</a>", false],
      ["<button>Apply</button><a href='mailto:hr@example.invalid'>Enquiries only</a>", false],
      ["<a href='https://careers.example.invalid/vacancy'>More information</a>", false],
      ["<a href='/apply'>Apply now</a>", false],
      ["<input type='file' aria-label='CV' aria-description='Required'>", false],
      ["<textarea aria-describedby='rule'></textarea><p hidden id='rule'>Enter the job ref HR/38-2.</p>", true],
      ["<textarea aria-describedby='rule'></textarea><p hidden id='rule'>A covering letter is required.</p>", false],
      ["<input aria-labelledby='a'><p id='a'><textarea>Do not use AI.</textarea></p>", false],
      ["<button aria-details='a'>Enquiries</button><p id='a' hidden><input value='Do not use AI.'></p>", false],
      ["<div hidden aria-label='Do not use AI.'></div><button style='display:none'>Upload a portfolio</button>", false],
      ["<p hidden>Do not use AI.</p><input value='Upload a portfolio.'>", false],
      ["<div role='note' aria-description='Avoid assistance from AI.'></div>", true],
      ["<details><summary>Notes</summary>Enter the job ref HR/38-2.</details>", true],
    ] as const) {
      expect(await update(html), html).toBe(hold);
      expect(await page.evaluate<boolean>("__jobsExtraInstructions([document.querySelector('section')])"), html).toBe(hold);
    }
    // A destination can change without the caption or advert changing.
    for (const prefix of ["", "Apply online ", "Apply directly "]) {
      expect(await update(prefix + "<a id='apply' href='#application-form'>" + (prefix ? "here" : "Apply here") + "</a>")).toBe(false);
      for (const href of ["mailto:hr@example.invalid", "https://careers.example.invalid/apply", "#application-form"]) {
        await page.locator("#apply").evaluate((el, value) => el.setAttribute("href", value), href);
        const result = await page.evaluate<Capture>(capture);
        expect(result.incomplete, prefix + href).toBe(!href.startsWith("#"));
        expect(result.text).toBe(description);
      }
    }
    const advert = page.locator(host === "www.nijobs.com" ? "section" : ".mds-prose");
    await update("");
    for (const prefix of ["Please apply through the ", "Apply now via ", "Complete your application using "]) {
      await page.locator(".mds-prose").evaluate((el, text) => {
        el.innerHTML = text + "<a href='#application-form' id='apply'>link below</a>.";
      }, description + " " + prefix);
      for (const href of ["#application-form", "mailto:jobs@example.invalid", "https://careers.example.invalid"]) {
        await page.locator("#apply").evaluate((el, value) => el.setAttribute("href", value), href);
        const result = await page.evaluate<Capture>(capture);
        expect(result.text).toBe(description + " " + prefix + "link below.");
        expect(result.incomplete, prefix + href).toBe(!href.startsWith("#"));
      }
    }
    await page.locator(".mds-prose").evaluate((el, text) => { el.textContent = text; }, description);
    // The same innerText can acquire new accessible help after inspection.
    await page.locator(".mds-prose").evaluate(el => el.setAttribute("aria-describedby", "help"));
    expect(await update("<p hidden id='help'>Provide proof of qualifications.</p>")).toBe(true);
    expect(await update("<p hidden id='help'>Salary: £32,000.</p>")).toBe(false);

    // Pair each omitted fragment with the words that were actually
    // captured. A previously checked instruction alone must stay clear.
    for (const [ending, icon, help, shadow, hold] of [
      [" No", "AI", "", "", true],
      [" Do not use", "AI", "", "", true],
      [" Please submit your", "", "portfolio", "", true],
      [" Use of AI", "", "Not permitted", "", true],
      [" Use of AI", "", "Our research team", "", false],
      [" Please submit your CV.", "Company logo", "Job description", "", false],
      [" AI", "", "", "No <slot></slot>", true],
      [" AI", "", "", "Research on <slot></slot>", false],
    ] as const) {
      await advert.evaluate((el, [text, icon, shadow]) => {
        el.setAttribute("aria-describedby", "help");
        el.textContent = text;
        if (icon) el.appendChild(document.createElement("img")).alt = icon;
        if (shadow) {
          const host = el.appendChild(document.createElement("span"));
          host.textContent = "AI";
          host.attachShadow({ mode: "open" }).innerHTML = shadow;
        }
      }, [description + (shadow ? " " : ending), icon, shadow]);
      await page.locator("#help").evaluate((el, value) => { el.textContent = value; }, help);
      const result = await page.evaluate<Capture>(capture);
      expect(result.text).toBe(description + ending);
      expect(result.incomplete, ending + icon + help + shadow).toBe(hold);
      if (shadow && hold) {
        await advert.evaluate(el => {
          el.firstElementChild!.shadowRoot!.innerHTML = "<span hidden>No <slot></slot></span>";
        });
        expect((await page.evaluate<Capture>(capture)).incomplete).toBe(false);
      }
    }
    await page.locator("section").evaluate((el, text) => {
      el.removeAttribute("aria-describedby");
      el.innerHTML = '<div class="mds-prose">' + text + '</div>';
    }, description);

    // Shadow contents are absent from the verified description. Give
    // the page and two widgets the same ID with different guidance.
    await page.locator(".mds-prose").evaluate(el => {
      for (const text of ["Research team", "Not permitted"]) {
        const widget = el.appendChild(document.createElement("span")).attachShadow({ mode: "open" });
        widget.innerHTML = '<span hidden id="help">' + text + "</span>";
      }
      el.children[0].shadowRoot!.innerHTML += '<span aria-describedby="help">Use of AI</span>';
    });
    expect(await update("<p hidden id='help'>Not permitted</p>")).toBe(false);
    await page.locator(".mds-prose").evaluate(el => {
      el.children[0].shadowRoot!.querySelector("#help")!.textContent = "Not permitted";
    });
    expect(await update("<p hidden id='help'>Research team</p>")).toBe(true);
    await page.locator(".mds-prose").evaluate(el => {
      el.children[0].shadowRoot!.innerHTML = "<span></span>";
      el.children[0].shadowRoot!.firstElementChild!.attachShadow({ mode: "open" }).textContent = "No AI.";
    });
    expect(await update("")).toBe(true);
    await page.locator(".mds-prose").evaluate(el => { (el.children[0] as HTMLElement).hidden = true; });
    expect(await update("")).toBe(false);
    await page.locator("#notice").evaluate(el => {
      el.innerHTML = '<span slot="tool">AI</span>';
      el.attachShadow({ mode: "open" }).innerHTML = 'No <slot name="tool"></slot>. Questions?';
    });
    expect((await page.evaluate<Capture>(capture)).incomplete).toBe(true);
    await page.locator("#notice").evaluate(el => { el.children[0].slot = "unused"; });
    expect((await page.evaluate<Capture>(capture)).incomplete).toBe(false);
  }
});

const listing = "900001102";
const url = "https://www.nijobs.com/job/" + listing;
const task = { id: "notices", listing, title, company: company(0),
  descriptionHash: createHash("sha256").update(description.toLowerCase()).digest("hex") };
const native = readFileSync(new URL("../../extension/nijobs.js", import.meta.url), "utf8").replace(/^export /gm, "");
type Inspection = { reason?: string; spec?: { field: string } };

const nativePage = `<script type="application/ld+json">${posting(0)}</script><main><h1>${title}</h1>
    <div data-at="job-ad-description">${description}</div>
    <form action="/apply/${listing}/submit" method="post">
      <label>Email <input type="email" name="email" required></label>
      <label>Upload your CV * <input type="file" name="cv" required></label>
      <label for="letter">Covering letter</label><textarea name="letter" id="letter"></textarea>
      <span hidden id="help">A covering letter is required.</span><button type="submit">Apply</button>
    </form></main>`;

test("both boards check job facts and account navigation again at form inspection", async ({ page }) => {
  const finder = readFileSync(new URL("../../extension/nijobfinder.js", import.meta.url), "utf8").replace(/^export /gm, "");
  const facts = "<dl><dt>Salary</dt><dd>£30,000</dd><dt>Contract type</dt><dd>Permanent</dd></dl>";
  const link = "<a href='/account/cv'>Upload CV</a>";
  const nav = "<nav>" + link + "</nav>";
  const header = "<header aria-label='Account'>" + nav + "</header>";
  const hybrid = facts.replace("Contract type", "Work type").replace("Permanent", "Hybrid");
  for (const [address, form, script, inspect, job] of [
    [url, nativePage, native, "niJobsStep", task],
    [finderUrl(0), guest(0), finder, "niJobFinderStep", { ...task, site: "NIJobFinder", listing: "nijobfinder:" + finderNumber(0) }],
  ] as const) {
    const body = form.replace("</h1>", "</h1><aside id='facts'></aside>");
    await page.route(address, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }));
    await page.goto(address);
    await page.evaluate(advertNotices);
    const inspectPage = () => page.evaluate<Inspection>(`(() => {
      ${script}
      return ${inspect}(${JSON.stringify({ ...job, mode: "check" })}, "inspect");
    })()`);
    for (const [html, hold] of [
      [facts, false],
      ["<p>Employment<br>type: Fixed-term • Salary £26,000</p>", false],
      ["<p>Salary: Not disclosed Job <strong>type</strong>: Part-time</p>", false],
      [facts + "<p>Type<br>your <em>salary</em>.</p>", true],
      ["<p>Type your expected salary.</p>" + facts, true],
      [facts + "<span aria-label='Type your salary'>Details</span>", true],
      [nav, false],
      [header, false],
      [header.replace("/account/cv", "/apply"), true],
      [header.replace("<nav>", "<nav title='Before applying'>"), true],
      [header.replace("<header", "<header aria-description='Required'"), true],
      [header.replace("<header", "<header aria-describedby='missing'"), true],
      [header.replace("</nav>", "</nav><button>Next</button>"), true],
      [header.replace("<nav>", "First <nav>"), true],
      [header.replace("</nav>", "</nav> to proceed"), true],
      [header.replace("<nav>", "<div><nav>").replace("</nav>", "</nav></div>"), true],
      ["<style>header::after {content:' to proceed'}</style>" + header, true],
      ["<span>First</span>" + header, true],
      [hybrid, false],
      [hybrid + "<p>Type your salary below.</p>", true],
      ["<nav aria-label='Account'>" + link + "</nav>", false],
      ["<nav aria-label='Account'><a href='/apply'>Upload CV</a></nav>", true],
      ["<nav aria-label='Account' aria-description='Required'>" + link + "</nav>", true],
      ["<nav aria-label='To apply'>" + link + "</nav>", true],
      ["<nav aria-label='Account'><button>Upload CV</button></nav>", true],
      [facts.replace("Contract type", "Workplace type").replace("Permanent", "Hybrid"), false],
      ["<style>nav::before {content:''}</style>" + nav, false],
      ["<style>nav::before {content:'To apply '}</style>" + nav, true],
      ["<style>nav a::after {content:' to proceed'}</style>" + nav, true],
      [facts + "<nav><a href='" + new URL("/profile/cv/", address).href + "'>Upload CV</a></nav>", false],
      [link, true],
      ["<form>" + nav + "</form>", true],
      ["<section role='form'>" + nav + "</section>", true],
      ["<nav><button>Upload CV</button></nav>", true],
      ["<span>To apply</span>" + nav, true],
      ["<nav><span>To apply</span> " + link + "</nav>", true],
      ["<nav>" + link + " to proceed</nav>", true],
      ["<nav><a href='/account/cv' role='button'>Upload CV</a></nav>", true],
      ["<nav><a href='/account/cv'>Upload CV and portfolio</a></nav>", true],
      ["<nav><a href='/account/cv' aria-label='Upload CV and references'>Upload CV</a></nav>", true],
      ["<nav><a href='/account/cv' aria-details='guidance'>Upload CV</a></nav><p hidden id='guidance'>Required</p>", true],
      [nav.replace("a href", "a id='step' href") + "<button aria-labelledby='step'>More</button>", true],
      [nav + "<p>Upload CV</p>", true],
      [nav + "<p>Type your salary.</p>", true],
    ] as const) {
      await page.locator("#facts").evaluate((el, value) => { el.innerHTML = value; }, html);
      const result = await page.evaluate<Capture>(capture);
      expect(result.text).toBe(description);
      expect(result.incomplete, html).toBe(hold);
      const inspection = await inspectPage();
      if (hold) expect(inspection, html).toEqual({ reason: "advert" });
      else expect(inspection.spec, html).toBeDefined();
    }
    // Recheck the destination even while the visible caption stays put.
    await page.locator("#facts").evaluate((el, value) => { el.innerHTML = value; }, header);
    for (const href of ["/account/cv", "/apply", "/account/cv#next", "#cv", "/profile/cv?apply", "//other.example.invalid/account/cv"]) {
      await page.locator("#facts a").evaluate((el, value) => el.setAttribute("href", value), href);
      const hold = href !== "/account/cv";
      expect((await page.evaluate<Capture>(capture)).incomplete, href).toBe(hold);
      expect((await inspectPage()).reason, href).toBe(hold ? "advert" : undefined);
    }
    expect(page.url()).toBe(address);
  }
});

test("a personal details heading must introduce a plain contact section", async ({ page }) => {
  const name = "<label>Name <input name='name' required></label>";
  const contact = "<section aria-labelledby='who'><h2 id='who'>Your personal information</h2>" + name + "</section>";
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: nativePage }));
  await page.goto(url);
  await page.evaluate(advertNotices);
  const inspect = () => page.evaluate<Inspection>(`(() => {
    ${native}
    return niJobsStep(${JSON.stringify({ ...task, mode: "check" })}, "inspect");
  })()`);
  const form = page.locator("form");
  const original = await form.innerHTML();
  for (const [html, hold] of [
    [contact, false],
    [contact.replace("<label>Name ", "<label aria-label='Name'>"), false],
    ["<fieldset><legend>Personal details</legend>" + name + "</fieldset>", false],
    ["<section><h3>Your personal information</h3>" + name + "</section>", false],
    [contact.replace(name, ""), true],
    [contact.replace("Name ", "Omit "), true],
    [contact.replace("Name ", "Salary "), true],
    [contact.replace("<label", "<label aria-label='Omit'"), true],
    [contact.replace("<input", "<input title='Redact'"), true],
    [contact + "<style>#who + label::before {content:'Omit '}</style>", true],
    [contact.replace("Your personal", "Omit your personal"), true],
    [contact.replace("</h2>", "</h2><p>must be redacted.</p>"), true],
    ["<p>Redact</p>" + contact, true],
    [contact + "<p>must be omitted.</p>", true],
    [contact + "<p>are forbidden.</p>", true],
    [contact.replace("<section", "<section title='Omit'"), true],
    [contact + "<button type='button' aria-describedby='who'>Omit</button>", true],
    [contact + "<style>#who::before {content:'Redact '}</style>", true],
    [contact + "<div>Do not use AI.</div>", true],
  ] as const) {
    await form.evaluate((el, value) => { el.innerHTML = value; }, html + original);
    expect((await page.evaluate<Capture>(capture)).incomplete, html).toBe(hold);
    const result = await inspect();
    if (hold) expect(result.reason, html).toBeDefined();
    else expect(result.spec?.field, html).toBe("optional");
  }
});

test("native field inspection counts every letter requirement and stops on contradictions", async ({ page }) => {
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: nativePage }));
  await page.goto(url);
  await page.evaluate(advertNotices);
  const inspect = () => page.evaluate<Inspection>(`(() => {
    ${native}
    return niJobsStep(${JSON.stringify({ ...task, mode: "check" })}, "inspect");
  })()`);
  const letter = page.locator("#letter");
  expect((await inspect()).spec?.field).toBe("optional");
  for (const name of ["title", "placeholder", "aria-describedby", "aria-details"]) {
    const value = name.startsWith("aria-") ? "help" : "Covering letter required";
    await letter.evaluate((el, [attr, text]) => el.setAttribute(attr, text), [name, value]);
    expect((await inspect()).spec?.field, name).toBe("required");
    await letter.evaluate(el => el.setAttribute("aria-label", "Covering letter (optional)"));
    expect((await inspect()).reason, name).toBe("question");
    await letter.evaluate(el => { el.removeAttribute("aria-label"); el.setAttribute("aria-required", "false"); });
    expect((await inspect()).reason, name).toBe("question");
    await letter.evaluate((el, attr) => { el.removeAttribute("aria-required"); el.removeAttribute(attr); }, name);
  }
  await letter.evaluate(el => el.setAttribute("aria-details", "missing"));
  expect((await inspect()).reason).toBe("question");
  await letter.evaluate(el => {
    el.removeAttribute("aria-details");
    el.setAttribute("aria-labelledby", "note");
    document.body.insertAdjacentHTML("beforeend", '<span id="note">Covering letter</span><style id="marker"></style>');
  });
  const marker = page.locator("#marker");
  for (const [content, expected] of [
    ["' *' / 'required'", "required"], ["' (optional)'", "optional"], ["' mandatory'", "required"],
    ["' *' / 'Do not use AI.'", "question"], ["' not accepted'", "question"], ["' and a portfolio required'", "question"],
  ]) {
    await marker.evaluate((el, value) => { el.textContent = "#note::after {content:" + value + "}"; }, content);
    expect((await page.evaluate<Capture>(capture)).incomplete, content).toBe(expected === "question");
    const result = await inspect();
    expect(result.reason ?? result.spec?.field, content).toBe(expected);
  }
  await marker.evaluate(el => { el.textContent = "#note::after {content:' *' / 'required'}"; });
  await letter.evaluate(el => el.setAttribute("aria-required", "false"));
  expect((await inspect()).reason).toBe("question");
  await letter.evaluate(el => { el.removeAttribute("aria-required"); el.removeAttribute("aria-labelledby"); });
  expect((await inspect()).reason).toBe("advert");
  await letter.evaluate(el => el.setAttribute("aria-labelledby", "note"));
  await page.locator("#note").evaluate(el => el.insertAdjacentHTML("beforebegin", '<button aria-labelledby="note">More</button>'));
  expect((await page.evaluate<Capture>(capture)).incomplete).toBe(true);
  await page.locator("button[aria-labelledby=note]").evaluate(el => el.remove());
  await page.locator("#note").evaluate(el => el.insertAdjacentHTML("beforebegin", '<span id="note" hidden>Covering letter</span>'));
  expect((await page.evaluate<Capture>(capture)).incomplete).toBe(true);
  await page.locator("#marker,#note").evaluateAll(nodes => nodes.forEach(el => el.remove()));

  // A recognised external Apply destination gets its specific warning.
  // A separate instruction must still prevent an otherwise valid navigation.
  const destination = new URL("/apply/" + listing + "/form", url).href;
  await page.locator("form").evaluate(el => {
    el.outerHTML = '<a id="apply" href="https://careers.example.invalid/apply">Apply now</a><aside></aside>';
  });
  expect(await inspect()).toEqual({ reason: "external" });
  await page.locator("#apply").evaluate((el, value) => el.setAttribute("href", value), destination);
  expect(await inspect()).toEqual({ navigate: destination });
  await page.locator("aside").evaluate(el => { el.innerHTML = '<a href="mailto:jobs@example.invalid">Apply here</a>'; });
  expect(await inspect()).toEqual({ reason: "advert" });
  expect(page.url()).toBe(url);
});

test("only the newly opened CV menu can exempt its own removal action", async ({ page, context }) => {
  const html = `<script type="application/ld+json">${posting(0)}</script><main><h1>${title}</h1>
    <div data-at="job-ad-description">${description}</div>
    <form action="/apply/${listing}/submit" method="post" enctype="multipart/form-data">
      <label>Email <input type="email" name="email" required></label>
      <div aria-label="CV"><span>Default CV.pdf</span><input type="hidden" name="cvId" value="default">
        <button type="button" aria-label="CV options" aria-haspopup="menu" aria-controls="cv-menu">…</button>
        <div role="menu" id="cv-menu" hidden>
          <button id="remove" type="button" role="menuitem">Remove file</button>
          <button type="button" role="menuitem">Preview</button>
        </div></div>
      <label>Covering letter<textarea name="letter"></textarea></label><button type="submit">Apply</button>
    </form><aside></aside><span id="warning" hidden>Delete permanently</span></main>`;
  await page.route(url, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(url);
  await page.evaluate(advertNotices);
  await useTabFocus(page);
  const foreground = await context.newPage();
  try {
    await foreground.bringToFront();
    const run = (step: "inspect" | "edit" | "remove", data?: object) => page.evaluate<Inspection>(`(() => {
      ${native}
      return niJobsStep(...${JSON.stringify([{ ...task, mode: "send" }, step, data])});
    })()`);
    const contact = { name: "Alex Example", email: "alex@example.com", phone: "07700900123" };
    const menu = page.locator("#cv-menu");
    const option = menu.locator("#remove");
    await page.evaluate(() => {
      const panel = document.getElementById("cv-menu")!;
      document.querySelector<HTMLButtonElement>("[aria-haspopup]")!.onclick = () => { panel.hidden = false; };
      // Record only the click. The fixture has no file, removal or submission handler.
      panel.querySelector("button")!.onclick = () => { panel.dataset.clicked = "yes"; };
    });
    await menu.evaluate(el => el.removeAttribute("hidden"));
    expect(await run("inspect")).toEqual({ reason: "advert" });
    for (const [label, change] of [
      ["Remove file", ""], ["Remove this file", ""], ["Remove attachment", ""], ["Remove this attachment", ""],
      ["Remove file", "help"], ["Remove file", "notice"], ["Remove file", "unrelated"], ["Remove file", "title"],
      ["Remove file", "warning"], ["Remove CV", "warning"], ["Remove", "missing"],
    ]) {
      await menu.evaluate(el => { el.setAttribute("hidden", ""); delete el.dataset.clicked; });
      await option.evaluate((el, text) => {
        el.textContent = text;
        el.setAttribute("aria-label", text);
        el.removeAttribute("aria-description");
        el.removeAttribute("aria-describedby");
        el.removeAttribute("title");
      }, label);
      await page.locator("aside").evaluate(el => { el.replaceChildren(); });
      const { spec } = await run("inspect");
      expect(spec).toBeDefined();
      expect(await run("edit", { spec, contact })).toEqual({ menu: true });
      if (change === "help") await option.evaluate(el => el.setAttribute("aria-description", "Do not use AI."));
      if (change === "title") await option.evaluate(el => el.setAttribute("title", "Remove from profile"));
      if (change === "warning" || change === "missing") {
        await option.evaluate((el, target) => el.setAttribute("aria-describedby", target), change);
      }
      if (change === "notice") await page.locator("aside").evaluate(el => { el.textContent = "No AI."; });
      if (change === "unrelated") await page.locator("aside").evaluate(el => { el.innerHTML = "<button>Remove file</button>"; });
      expect(await run("remove"), label + change).toEqual(change ? { reason: "advert" } : { removed: true });
      expect(await menu.getAttribute("data-clicked")).toBe(change ? null : "yes");
    }
  } finally {
    await foreground.close();
  }
});

test("only the validated CV picker gets a caption exemption", async ({ page, context }) => {
  const smart = readFileSync(new URL("../../extension/nijobs-application.js", import.meta.url), "utf8").replace(/^export /gm, "");
  const application = "https://www.nijobs.com/job/51a497da-637a-49f6-9630-000000000001/application/smart-apply?locale=en_IE";
  const html = signedInApplication(url, task.company).split("<script>")[0]
    .replace("<main>", '<main aria-label="Job details">')
    .replace(/<div id="cv">[\s\S]*?<\/article><\/div>/,
      '<div id="cv"><button type="button" id="picker">Choose file</button></div>');
  await page.route(application, route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(application, { referer: url });
  await page.evaluate(advertNotices);
  await useTabFocus(page);
  const foreground = await context.newPage();
  try {
    await foreground.bringToFront();
    // Inspection is the only step. No handlers, staged files or deletion permission exist.
    const inspect = () => page.evaluate<Inspection>(`(() => {
      ${smart}
      return niJobsApplication(${JSON.stringify({ ...task, mode: "send", allowCvDeletion: false })}, "form");
    })()`);
    for (const caption of ["Choose file", "Upload CV", "Add CV", "Upload your CV", "Attach a file"]) {
      await page.locator("#picker").evaluate((el, text) => { el.textContent = text; }, caption);
      expect((await inspect()).spec?.field, caption).toBe("optional");
    }
    await page.locator("#picker").evaluate(el => el.setAttribute("aria-label", "Upload your CV"));
    expect((await inspect()).spec?.field).toBe("optional");
    await page.locator("#picker").evaluate(el => {
      el.insertAdjacentHTML("afterend", '<span hidden id="picker-name">Upload your CV</span>');
      el.setAttribute("title", "Upload CV");
      el.setAttribute("aria-labelledby", "picker-name");
    });
    expect((await inspect()).spec?.field).toBe("optional");
    await page.locator("#picker-name").evaluate(el => { el.textContent = "Upload a portfolio"; });
    expect((await inspect()).reason).toBe("question");
    await page.locator("#picker-name").evaluate(el => { el.textContent = "Upload your CV"; });
    await page.locator("#picker").evaluate(el => el.setAttribute("aria-describedby", "picker-name"));
    expect((await inspect()).reason).toBe("advert");
    await page.locator("#picker").evaluate(el => el.removeAttribute("aria-describedby"));
    await page.locator("main").evaluate(el => el.insertAdjacentHTML("afterbegin",
      '<h3 aria-describedby="policy">Use of AI</h3><p hidden id="policy">Not permitted</p>'));
    expect((await inspect()).reason).toBe("advert");
    await page.locator("#policy").evaluate(el => { el.textContent = "Research team"; });
    expect((await inspect()).spec?.field).toBe("optional");
    await page.locator("#picker").evaluate(el => el.setAttribute("aria-description", "Do not use AI."));
    expect((await inspect()).reason).toBe("advert");
    await page.locator("#picker").evaluate(el => el.setAttribute("aria-description", "Not permitted."));
    expect((await inspect()).reason).toBe("advert");
    await page.locator("#picker").evaluate(el => { el.removeAttribute("aria-description"); document.body.append(el); });
    expect((await inspect()).reason).toBe("advert");
  } finally {
    await foreground.close();
  }
});
