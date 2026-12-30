import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { advertNotices } from "../../extension/advert.js";
import { useTabFocus } from "./fixtures/extension";
import { company, description, guest, number, posting, title, url } from "./fixtures/nijobfinder";
import { signedInApplication } from "./fixtures/nijobs";
import { expect, test } from "./helpers";

test.use({ channel: "chromium", launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND"] } });

const listing = "900001102";
const advert = "https://www.nijobs.com/job/" + listing;
const applicationId = "51a497da-637a-49f6-9630-000000000001";
const application = "https://www.nijobs.com/job/" + applicationId + "/application/smart-apply?locale=en_IE";
const contact = { name: "Alex Example", email: "alex@example.com", phone: "07700900123" };
const cv = { name: "Tailored.pdf", type: "application/pdf", data: "JVBERi0=" };
const letter = "Synthetic cover message";
const native = `<!doctype html><script type="application/ld+json">${posting(0)}</script>
  <main><h1>${title}</h1><div data-at="job-ad-description">${description}</div>
  <form action="/apply/${listing}/submit" method="post" enctype="multipart/form-data">
    <label>Email <input type="email" name="email" required></label>
    <label>Upload your CV * <input type="file" name="cv" required></label>
    <label for="letter">Covering letter</label><textarea id="letter" name="letter"></textarea>
    <button type="submit">Apply</button>
  </form></main>`;
const smart = signedInApplication(advert, company(0)).split("<script>")[0]
  .replace(/<div id="cv">[\s\S]*?<\/article><\/div>/,
    '<div id="cv"><button type="button" id="picker">Choose file</button></div>');
const forms = [[advert, native], [url(0), guest(0)]] as const;
const submit = 'button[type=submit],button[data-hook="submit-application-button"],button[data-testid="submit-button"]';

type Result = { reason?: string; spec?: { field: string }; filled?: boolean; valid?: boolean; needsLetter?: boolean };

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", route => route.request().url().endsWith("/favicon.ico") ?
    route.fulfill({ status: 204 }) : route.abort());
  const foreground = await context.newPage();
  await foreground.bringToFront();
  await useTabFocus(page);
});

async function visit(page: Page, target: string, html: string, allowCvDeletion = false) {
  const finder = target === url(0);
  const [script, fn] = finder ? ["nijobfinder", "niJobFinderStep"] :
    target === application ? ["nijobs-application", "niJobsApplication"] : ["nijobs", "niJobsStep"];
  const source = readFileSync(new URL(`../../extension/${script}.js`, import.meta.url), "utf8").replace(/^export /gm, "");
  const task = { id: "changes", site: finder ? "NIJobFinder" : "NIJobs", mode: "send", title, company: company(0),
    listing: finder ? "nijobfinder:" + number(0) : listing, applicationId, allowCvDeletion,
    descriptionHash: createHash("sha256").update(description.toLowerCase()).digest("hex") };
  await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }), { times: 1 });
  await page.goto(target, target === application ? { referer: advert } : {});
  await useTabFocus(page);
  await page.evaluate(advertNotices);
  // File events are observable by a site's immediate upload handler, even if
  // the worker catches a restriction and never clicks the submit button.
  await page.evaluate(selector => {
    document.body.append(document.createElement("aside"));
    document.querySelector(selector)!.addEventListener("click", event => {
      event.preventDefault();
      document.body.dataset.clicked = "true";
    });
    const picker = document.querySelector<HTMLButtonElement>("#picker");
    if (picker) {
      const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
      picker.onclick = () => input.click();
      input.onchange = () => {
        const slot = document.querySelector("#cv")!;
        slot.innerHTML = '<article><span></span><div>Uploaded today</div><button type="button" aria-haspopup="menu">…</button></article>';
        slot.querySelector("span")!.textContent = input.files![0].name;
      };
    }
    for (const type of ["input", "change"]) document.addEventListener(type, event => {
      const file = (event.target as HTMLInputElement).files?.[0];
      if (file) document.body.dataset.files = (document.body.dataset.files || "") + type + ":" + file.name + " ";
    }, true);
  }, submit);
  return (step: string, data?: unknown) => page.evaluate<Result>(`(() => {
    ${source}
    return ${fn}(...${JSON.stringify([task, step, data ?? null])});
  })()`);
}

test("NIJobs reads required and conflicting markers on the letter and its associated label", async ({ page }) => {
  const run = await visit(page, advert, native);
  const field = page.locator("#letter");
  const label = page.locator('label[for="letter"]');
  await page.locator("aside").evaluate(el => {
    el.innerHTML = '<span hidden id="name">Covering letter</span><span hidden id="marker">required</span>';
  });
  for (const [owner, attr, value] of [
    [field, "aria-required", "True"],
    [label, "aria-label", "Covering letter required"],
    [label, "title", "Covering letter mandatory"],
    [label, "aria-labelledby", "name marker"],
    [label, "aria-describedby", "marker"],
    [field, "aria-labelledby", "name marker"],
  ] as const) {
    await owner.evaluate((el, [key, val]) => el.setAttribute(key, val), [attr, value]);
    expect((await run("inspect")).spec?.field, attr).toBe("required");
    await field.evaluate(el => el.setAttribute("aria-label", "Covering letter (optional)"));
    expect((await run("inspect")).reason, attr).toBe("question");
    await field.evaluate(el => el.removeAttribute("aria-label"));
    await owner.evaluate((el, key) => el.removeAttribute(key), attr);
    expect((await run("inspect")).spec?.field, attr).toBe("optional");
  }
  for (const marker of ['<img alt="required">', '<span aria-label="required"></span>', '<span aria-labelledby="marker"></span>']) {
    await label.evaluate((el, html) => { el.innerHTML = "Covering letter " + html; }, marker);
    expect((await run("inspect")).spec?.field, marker).toBe("required");
  }
  await label.evaluate(el => { el.textContent = ""; el.setAttribute("aria-labelledby", "name marker"); });
  expect((await run("inspect")).spec?.field).toBe("required");
  await label.evaluate(el => {
    el.removeAttribute("aria-labelledby");
    el.textContent = "Covering letter";
    el.insertAdjacentHTML("afterend", "<strong>required</strong>");
  });
  expect((await run("inspect")).spec?.field).toBe("required");
  await page.locator("strong").evaluate(el => el.remove());
  const style = await page.addStyleTag({ content: 'label[for="letter"]::after { content: " (required)" }' });
  expect((await run("inspect")).spec?.field).toBe("required");
  await style.evaluate(el => { el.parentNode!.removeChild(el); });
  await label.evaluate(el => el.setAttribute("aria-labelledby", "missing"));
  expect((await run("inspect")).reason).toBe("question");
  await page.locator("aside").evaluate(el => {
    el.innerHTML = '<span hidden id="missing">optional</span><span hidden id="missing">required</span>';
  });
  expect((await run("inspect")).reason).toBe("question");
  await label.evaluate(el => { el.removeAttribute("aria-labelledby"); el.setAttribute("aria-label", "Covering letter required"); });
  await field.evaluate(el => el.setAttribute("aria-required", "FALSE"));
  expect((await run("inspect")).reason).toBe("question");
  await field.evaluate(el => el.setAttribute("aria-required", "TRUE"));
  const { spec } = await run("inspect");
  expect((await run("edit", { spec, contact })).spec).toEqual(spec);
  expect((await run("fill", { cv, letter: null })).reason).toBe("attachment");
  await expect(page.locator("input[type=file]")).toHaveValue("");
});

test("NIJobs recognises visible markers immediately around a covering letter", async ({ page }) => {
  for (const [before, after, expected] of [
    [" (required) ", "", "required"], ["*", "", "required"], ["", " Required", "required"],
    ["", "<strong>Required</strong>", "required"], ["", "<strong hidden>Required</strong>", "optional"],
    ["", "<span>Required *</span>", "required"], ["*", "<span>Optional</span>", "question"],
    [" (optional) ", "<strong>Required</strong>", "question"],
  ]) {
    const html = native.replace("<textarea", before + "<textarea").replace("</textarea>", "</textarea>" + after);
    const run = await visit(page, advert, html);
    const result = await run("inspect");
    expect(result.reason || result.spec?.field, before + after).toBe(expected);
  }
  const wrapped = native.replace(/(<label for="letter">.*?<\/label>)/, "<div>$1<span>Required</span></div>");
  const wrappedInput = native.replace(/(<textarea.*?<\/textarea>)/, "<div><div>$1</div></div><span>Required</span>");
  const implicit = native.replace("letter</label><textarea", "letter<textarea")
    .replace("</textarea>", "</textarea></label><strong>Required</strong>");
  for (const html of [wrapped, wrappedInput, implicit]) {
    const run = await visit(page, advert, html);
    expect((await run("inspect")).spec?.field).toBe("required");
  }
  const run = await visit(page, advert, wrappedInput.replace("Required", ""));
  const { spec } = await run("inspect");
  expect(spec?.field).toBe("optional");
  expect((await run("edit", { spec, contact })).spec).toEqual(spec);
  await page.locator("input[type=email]").evaluate(email => email.addEventListener("input", () => {
    queueMicrotask(() => { document.querySelector("form span")!.textContent = "Required *"; });
  }));
  expect(await run("fill", { cv, letter: null })).toEqual({ reason: "mismatch" });
  expect(await page.locator("body").getAttribute("data-files")).toBeNull();
});

test("NIJobs keeps personal details out of employer and referee fields with generic labels", async ({ page }) => {
  const employer = '<fieldset><legend>Current employer</legend><label aria-label="Name"><input name="employerName" placeholder="Name of employer" required></label></fieldset>';
  const personal = '<fieldset><legend>Your contact details</legend><label aria-label="Name"><input name="name" placeholder="Full name" required></label></fieldset>';
  const phone = '<label>Mobile number <input name="phone" type="tel" aria-label="Phone" placeholder="07700 900123"></label>';
  const withField = (field: string) => native.replace("<label>Upload", field + "<label>Upload");
  for (const html of [
    withField(employer),
    native.replace(/<label>Email.*?<\/label>/, '<fieldset><legend>Referee</legend><label aria-label="Email"><input type="email" name="refereeEmail" required></label></fieldset>'),
    withField(personal.replace('name="name"', 'name="employerName"')),
    withField(personal.replace("<input", '<input id="referee_name"')),
    withField(personal.replace("Full name", "Name of employer")),
    withField(personal.replace("Your contact details", "Current employer")),
    withField(personal.replace("<fieldset>", '<fieldset name="currentEmployer">')),
    withField(personal.replace("<input", '<input aria-describedby="other"') + '<span hidden id="other">Name of referee</span>'),
    withField(phone.replace("07700 900123", "Referee phone number")),
    withField(phone.replace("<input", '<input aria-placeholder="Employer telephone number"')),
    withField(phone.replace('name="phone"', 'name="employer[phone]"')),
    withField('<div role="group" id="referee_contact">' + phone + "</div>"),
    withField('<div role="group" aria-label="Emergency contact"><label>Phone <input type="tel" name="phone"></label></div>'),
    withField('<label>Company name <input aria-label="Name" name="name"></label>'),
  ]) {
    const run = await visit(page, advert, html);
    expect(await run("inspect"), html).toEqual({ reason: "question" });
  }

  const split = '<label>First name <input name="first" required></label><label>Last name <input name="last" required></label>';
  for (const [variant, mobile] of [
    ["plain", '<label>Mobile number <input name="phone" type="tel"></label>'],
    ["late", phone], ["full", phone.replace("<input", '<input id="contactNumber"')],
    ["split", phone.replace("07700 900123", "e.g. +44 (0)7700 900123")],
    ["mask", phone.replace("07700 900123", "07xxx xxxxxx")],
  ]) {
    const run = await visit(page, advert, withField((variant === "split" ? split : personal) + mobile));
    const { spec } = await run("inspect");
    expect(spec).toBeDefined();
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    if (variant === "late") {
      await page.locator("input[type=email]").evaluate(email => email.addEventListener("input", () => {
        queueMicrotask(() => { document.querySelector("legend")!.textContent = "Current employer"; });
      }));
      expect(await run("fill", { cv, letter })).toEqual({ reason: "mismatch" });
      await expect(page.locator("input[name=name]")).toHaveValue("");
      expect(await page.locator("body").getAttribute("data-files")).toBeNull();
      continue;
    }
    expect(await run("fill", { cv, letter })).toEqual({ filled: true });
    expect(await run("validate")).toEqual({ valid: true });
    const names = variant === "split" ? { first: "Alex", last: "Example" } : { name: contact.name };
    expect(await page.locator("form").evaluate(el => Object.fromEntries(new FormData(el as HTMLFormElement))))
      .toMatchObject({ ...names, email: contact.email, phone: contact.phone });
    expect(await run("submit")).toEqual({ clicked: true });
  }
});

test("NIJobs verifies who owns an accessible email field before each edit", async ({ page }) => {
  const email = '<label aria-label="Email"><input type="email" name="field_2" required></label>';
  const applicant = '<section aria-labelledby="who"><h2 id="who">Your contact details</h2>' + email + "</section>";
  const run = await visit(page, advert, native.replace(/<label>Email.*?<\/label>/, '<div id="owner"></div>'));
  for (const part of [
    applicant.replace("Your contact details", "Referee"),
    '<div role="group"><h2>Current employer</h2>' + email + "</div>",
    '<section><h3>Referee</h3><div>' + email + "</div></section>",
    '<section><div><h3><img alt="Referee"></h3></div>' + email + "</section>",
    '<section><header><h2>Referee</h2><h3>Contact details</h3></header>' + email + "</section>",
    '<div aria-label="Emergency contact">' + email + "</div>",
    '<div id="currentEmployer">' + email + "</div>",
    '<section aria-labelledby="missing">' + email + "</section>",
    '<section hidden>' + email + "</section>",
    '<span hidden id="who" aria-label="Referee">Email</span>' + email.replace("<input", '<input aria-labelledby="who"'),
    '<style>#who::before { content: "Referee " }</style><span hidden id="who">Email</span>' +
      email.replace("<input", '<input aria-labelledby="who"'),
    email.replace("<input", '<img alt="Referee"><input'),
    email.replace("<input", "<svg><title>Referee</title></svg><input"),
    email.replace("<input", '<input autocomplete="organization"'),
    email.replace("<input", '<input autocomplete="section-referee email"'),
    email.replace("<input", '<input autocomplete="section-currentEmployer email"'),
  ]) {
    await page.locator("#owner").evaluate((el, html) => { el.innerHTML = html; }, part);
    expect(await run("inspect"), part).toEqual({ reason: "question" });
  }
  const first = '<label>First name<input required name="firstName" autocomplete="given-name"></label>';
  const html = first + applicant.replace("<input", '<input autocomplete="section-applicant email"');
  for (const change of ["heading", "autocomplete", "unchanged"]) {
    const next = await visit(page, advert, native.replace(/<label>Email.*?<\/label>/, html));
    const { spec } = await next("inspect");
    expect(spec).toBeDefined();
    expect((await next("edit", { spec, contact })).spec).toEqual(spec);
    await page.locator("[name=firstName]").evaluate((field, change) => field.addEventListener("input", () => queueMicrotask(() => {
      if (change === "heading") document.getElementById("who")!.textContent = "Referee";
      if (change === "autocomplete") document.querySelector("[name=field_2]")!.setAttribute("autocomplete", "organization");
    })), change);
    const allowed = change === "unchanged";
    expect(await next("fill", { cv, letter }), change).toEqual(allowed ? { filled: true } : { reason: "mismatch" });
    expect(await page.locator("[name=field_2]").inputValue()).toBe(allowed ? contact.email : "");
    if (allowed) {
      expect(await next("validate")).toEqual({ valid: true });
      expect(await next("submit")).toEqual({ clicked: true });
    } else expect(await page.locator("body").getAttribute("data-files")).toBeNull();
  }
});

test("NIJobs reconciles accessible document labels with explicit field names and IDs", async ({ page }) => {
  const html = native.replace(/<label>Upload[\s\S]*?<\/textarea>/, `
    <label for="a" aria-label="Covering letter"><svg></svg></label><input type="file" id="a" name="cv">
    <label for="b" aria-label="CV"><svg></svg></label><input type="file" id="b" name="coverLetter">`);
  const run = await visit(page, advert, html);
  for (const [first, second] of [["cv", "coverLetter"], ["x", "cover_letter"], ["application[resume]", "y"]]) {
    await page.locator("input[type=file]").evaluateAll((els, names) =>
      els.forEach((el, i) => el.setAttribute("name", names[i])), [first, second]);
    expect(await run("inspect"), first + " " + second).toEqual({ reason: "attachment" });
  }
  await page.locator("input[type=file]").evaluateAll(els => {
    els[0].setAttribute("name", "letter");
    els[1].setAttribute("name", "cv");
    const label = document.querySelector<HTMLLabelElement>('label[for="a"]')!;
    label.htmlFor = els[0].id = "cvFile";
  });
  expect(await run("inspect")).toEqual({ reason: "attachment" });
  await page.evaluate(() => {
    const label = document.querySelector<HTMLLabelElement>('label[for="cvFile"]')!;
    label.htmlFor = document.querySelector("#cvFile")!.id = "a";
  });
  const { spec } = await run("inspect");
  expect(spec).toMatchObject({ cv: "pdf", letter: "pdf" });
  expect((await run("edit", { spec, contact })).spec).toEqual(spec);
  expect(await run("fill", { cv, letter: { ...cv, name: "Letter.pdf" } })).toEqual({ filled: true });
  expect(await run("validate")).toEqual({ valid: true });
  expect(await page.locator("form").evaluate(form => {
    const data = new FormData(form as HTMLFormElement);
    return ["cv", "letter"].map(key => (data.get(key) as File).name);
  })).toEqual(["Tailored.pdf", "Letter.pdf"]);
});

test("NIJobs keeps the inspected CV and letter attached to their own file inputs", async ({ page }) => {
  const html = native.replace(/<label>Upload[\s\S]*?<\/textarea>/, `
    <label for="a" aria-label="CV"></label><input type="file" id="a" name="document_0" accept=".pdf">
    <label for="b" aria-label="Covering letter"></label><input type="file" id="b" name="document_1" accept=".pdf">`);
  for (const when of ["edit", "contact", "letter", "unchanged"]) {
    const run = await visit(page, advert, html);
    const { spec } = await run("inspect");
    expect(spec).toMatchObject({ field: "optional", cv: "pdf", letter: "pdf" });
    await page.evaluate(when => {
      const labels = document.querySelectorAll<HTMLLabelElement>("label[for]");
      const swap = () => { [labels[0].ariaLabel, labels[1].ariaLabel] = [labels[1].ariaLabel, labels[0].ariaLabel]; };
      if (when === "edit") swap();
      if (when === "contact") document.querySelector("input[type=email]")!.addEventListener("change", swap);
      if (when === "letter") document.querySelector("#b")!.addEventListener("input", swap);
    }, when);
    const result = await run("edit", { spec, contact });
    if (when === "edit") expect(result.reason).toBe("mismatch");
    else {
      expect(result.spec).toEqual(spec);
      const filled = await run("fill", { cv, letter: { ...cv, name: "Letter.pdf" } });
      if (when === "unchanged") {
        expect(filled).toEqual({ filled: true });
        expect(await run("validate")).toEqual({ valid: true });
        expect(await page.locator("input[type=file]").evaluateAll(els =>
          els.map(el => (el as HTMLInputElement).files![0].name))).toEqual(["Tailored.pdf", "Letter.pdf"]);
        continue;
      }
      expect(filled.reason).toBe("mismatch");
    }
    expect(await page.locator("body").getAttribute("data-files")).toBe(when === "letter" ? "input:Letter.pdf " : null);
  }
});

test("NIJobs and NIJobFinder recheck instructions between contact, letter and CV handoffs", async ({ page }) => {
  for (const [target, html] of forms) {
    for (const trigger of ["queuedContact", "email", "hidden", "textarea", "file", "unchanged"]) {
      const run = await visit(page, target, html);
      const { spec } = await run("inspect");
      expect((await run("edit", { spec, contact })).spec).toEqual(spec);
      await page.evaluate(trigger => {
        const reveal = () => { document.querySelector("aside")!.textContent = trigger === "unchanged" ? "Saved" : "No AI."; };
        const email = document.querySelector("input[type=email]")!;
        if (trigger === "queuedContact") {
          email.addEventListener("input", () => queueMicrotask(reveal));
          email.addEventListener("change", () => { document.querySelector("aside")!.textContent = ""; });
        } else if (trigger === "hidden") email.addEventListener("change", () => {
          document.querySelector<HTMLInputElement>("input[type=file]")!.hidden = true;
        });
        else if (trigger === "file") document.querySelector("input[type=file]")!.addEventListener("input", reveal);
        else document.querySelector(trigger === "email" ? "input[type=email]" : "textarea")!
          .addEventListener("change", () => queueMicrotask(reveal));
      }, trigger);
      const result = await run("fill", { cv, letter });
      const allowed = trigger === "unchanged";
      const reason = trigger === "hidden" ? (target === advert ? "mismatch" : "question") : "advert";
      expect(result, target + " " + trigger).toEqual(allowed ? { filled: true } : { reason });
      // The file is already exposed at input. A new restriction there
      // must still suppress the change event that starts the upload.
      expect(await page.locator("body").getAttribute("data-files")).toBe(allowed ?
        "input:Tailored.pdf change:Tailored.pdf " : trigger === "file" ? "input:Tailored.pdf " : null);
      expect(await page.locator("input[type=file]").evaluate(el => (el as HTMLInputElement).files!.length)).toBe(allowed || trigger === "file" ? 1 : 0);
      expect(await page.locator("textarea").first().inputValue()).toBe(["queuedContact", "email", "hidden"].includes(trigger) ? "" : letter);
      if (allowed) expect(await run("validate")).toEqual({ valid: true });
    }
  }
});

test("NIJobs rechecks generated markers inside the covering letter label after an edit", async ({ page }) => {
  const html = native.replace("Covering letter", "Covering letter<span><i></i></span>") + `<style>
    .required::after, .hidden::after { content: " (required)" }
    .optional::after { content: " (optional)" }
    .contents { display: contents }
    .contents::before { content: " *" }
    .hidden::after { display: none }
  </style>`;
  for (const marker of ["required", "optional", "contents", "hidden"]) {
    const run = await visit(page, advert, html);
    const label = page.locator("label[for=letter]");
    const width = await label.evaluate(el => el.getBoundingClientRect().width);
    const { spec } = await run("inspect");
    expect(spec?.field).toBe("optional");
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    await page.locator("input[type=email]").evaluate((email, marker) => email.addEventListener("input", () => {
      queueMicrotask(() => { document.querySelector("label[for=letter] i")!.className = marker; });
    }), marker);
    const result = await run("fill", { cv, letter: null });
    if (marker === "contents") {
      expect(await label.locator("i").evaluate(el => el.getClientRects().length)).toBe(0);
      expect(await label.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(width);
    } else {
      await expect(page.locator("#letter")).toHaveAccessibleName(marker === "hidden" ? "Covering letter" : "Covering letter (" + marker + ")");
    }
    if (marker === "required" || marker === "contents") {
      expect(result, marker).toEqual({ reason: "mismatch" });
      expect(await page.locator("body").getAttribute("data-files")).toBeNull();
      await expect(page.locator("input[type=file]")).toHaveValue("");
      expect((await run("inspect")).spec?.field).toBe("required");
    } else {
      expect(result).toEqual({ filled: true });
      expect(await run("validate")).toEqual({ valid: true });
      expect(await run("submit")).toEqual({ clicked: true });
    }
  }
});

test("NIJobs checks generated guidance and spoken alternatives before sharing either document", async ({ page }) => {
  const marker = '<span id="late"><i></i></span>';
  const variants = {
    nested: native.replace("Covering letter", "Covering letter" + marker),
    adjacent: native.replace("<textarea", marker + "<textarea"),
    named: native.replace("<textarea", '<textarea aria-labelledby="late"') + '<span hidden id="late">Covering letter<i></i></span>',
    help: native.replace("<textarea", '<textarea aria-describedby="late"') + '<span hidden id="late">Optional<i></i></span>',
  };
  for (const [position, content, inspected, reason] of [
    ["nested", '" *" / " required"', "required", "mismatch"],
    ["nested", '" (required field)"', "required", "mismatch"],
    ["nested", '" Do not use AI."', "question", "advert"],
    ["nested", '" *" / " Maximum 50 words."', "question", "advert"],
    ["adjacent", '" *"', "required", "mismatch"],
    ["adjacent", '" Do not use AI."', "question", "advert"],
    ["named", '" *"', "required", "mismatch"],
    ["named", '" Do not use AI."', "question", "mismatch"],
    ["help", '" Do not use AI."', "question", "mismatch"],
  ] as const) {
    const run = await visit(page, advert, variants[position] + "<style>.ready #late i::after { content: " + content + " }</style>");
    const { spec } = await run("inspect");
    expect(spec?.field, position + content).toBe("optional");
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    await page.locator("input[type=email]").evaluate(email => email.addEventListener("input", () => {
      queueMicrotask(() => document.body.classList.add("ready"));
    }));
    expect(await run("fill", { cv, letter }), position + content).toEqual({ reason });
    expect(await page.locator("#letter").inputValue()).toBe("");
    expect(await page.locator("body").getAttribute("data-files")).toBeNull();
    const result = await run("inspect");
    expect(result.reason || result.spec?.field, position + content).toBe(inspected);
  }
});

test("NIJobFinder stops before sharing documents when an opt-in becomes compulsory", async ({ page }) => {
  for (const [name, attr, value] of [
    ["cvDatabaseOptIn", "required", ""], ["cvDatabaseOptIn", "aria-required", "true"],
    ["jobAlerts", "required", ""], ["_up_SiteMarketing", "aria-required", "TRUE"],
    ["_up_ThirdPartyMarketing", "type", "radio"], ["firstName", "aria-required", "false"],
    ["cvDatabaseOptIn", "aria-required", "false"],
  ]) {
    const run = await visit(page, url(0), guest(0));
    const { spec } = await run("inspect");
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    await page.evaluate(([name, attr, value]) => {
      const email = document.querySelector("#email")!;
      email.addEventListener("input", () => queueMicrotask(() => {
        document.querySelector('[name="' + name + '"]')!.setAttribute(attr, value);
      }));
      email.addEventListener("change", () => { document.body.dataset.changed = "true"; });
      for (const event of ["input", "change"]) document.querySelector("#coverLetter")!.addEventListener(event, () => {
        document.body.dataset.letter = (document.body.dataset.letter || "") + event + " ";
      });
    }, [name, attr, value]);
    const allowed = name === "cvDatabaseOptIn" && value === "false";
    const body = page.locator("body");
    expect(await run("fill", { cv, letter }), name + " " + attr).toEqual(allowed ? { filled: true } : { reason: "question" });
    await expect(page.locator("#email")).toHaveValue(contact.email);
    expect(await body.getAttribute("data-changed")).toBe(allowed ? "true" : null);
    expect(await body.getAttribute("data-letter")).toBe(allowed ? "input change " : null);
    expect(await body.getAttribute("data-files")).toBe(allowed ? "input:Tailored.pdf change:Tailored.pdf " : null);
    await expect(page.locator("#coverLetter")).toHaveValue(allowed ? letter : "");
    await expect(page.locator("input:checked")).toHaveCount(0);
    if (allowed) {
      expect(await run("validate")).toEqual({ valid: true });
      expect(await run("submit")).toEqual({ clicked: true });
    } else await expect(page.locator("#cv")).toHaveValue("");
  }
});

test("NIJobs checks changing controls and verified text before sharing the CV", async ({ page }) => {
  for (const source of ["label", "description", "disabled"]) {
    const run = await visit(page, advert, native);
    const { spec } = await run("inspect");
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    await page.evaluate(source => {
      document.querySelector("input[type=email]")!.addEventListener("input", () => {
        if (source === "label") document.querySelector('label[for="letter"]')!.setAttribute("aria-label", "Covering letter required");
        else if (source === "description") document.querySelector("[data-at]")!.append(" No AI.");
        else document.querySelector("input[type=file]")!.setAttribute("aria-disabled", "True");
      });
    }, source);
    expect((await run("fill", { cv, letter: null })).reason).toBe(source === "description" ? "advert" : "mismatch");
    expect(await page.locator("body").getAttribute("data-files")).toBeNull();
    await expect(page.locator("input[type=file]")).toHaveValue("");
  }
});

test("NIJobs refreshes the account and vacancy after the page handles each input", async ({ page }) => {
  for (const [change, reason] of [
    ["account", "mismatch"], ["new-account", "mismatch"], ["header", "mismatch"], ["profile", "mismatch"],
    ["company", "mismatch"], ["heading", "mismatch"], ["replacement", "mismatch"],
    ["description", "advert"], ["canonical", "advert"], ["metadata", "advert"], ["job", "mismatch"],
    ["closed", "closed"], ["login", "login"], ["disabled", "form"], ["compulsory", "form"], ["unchanged", ""],
    ["standalone-description", "advert"], ["standalone-unchanged", ""],
  ]) {
    const standalone = change.startsWith("standalone");
    const status = change === "account" || change === "unchanged" ? "Signed in as " + contact.email : "";
    const fields = '<p id="account">' + status + '</p><input type="hidden" name="jobId" value="' + listing + '">' +
      '<label>Phone<input name="phone" type="tel"></label>';
    const html = native.replace("<label>Upload", fields + "<label>Upload")
      .replace("/apply/" + listing + "/submit", "/apply/submit");
    const run = standalone ? await visit(page, "https://www.nijobs.com/apply/" + listing + "/form",
      html.replace(/<script[\s\S]*?<form/, "<main><form")) : await visit(page, advert, html);
    const { spec } = await run(standalone ? "form" : "inspect");
    expect(spec).toBeDefined();
    expect((await run("edit", { spec, contact: { name: contact.name, email: contact.email } })).spec).toEqual(spec);
    await page.locator("input[type=email]").evaluate((email, change) => {
      email.addEventListener("change", () => { document.body.dataset.changed = "true"; });
      email.addEventListener("input", () => queueMicrotask(() => {
        const status = document.getElementById("account")!;
        if (change.endsWith("account")) status.textContent = "Signed in as other@example.org";
        const aside = document.querySelector("aside")!;
        if (change === "header") aside.textContent = "Signed in as other@example.org";
        if (change === "profile") aside.innerHTML = '<div data-testid="menu-item-profile">other@example.org</div>';
        if (change === "company") aside.innerHTML = '<span data-testid="company-name">Another employer</span>';
        if (change === "heading") aside.innerHTML = "<h1>Another job</h1>";
        if (change === "replacement") {
          const title = document.querySelector("h1")!;
          title.replaceWith(title.cloneNode(true));
        }
        if (change.endsWith("description")) aside.innerHTML = '<div data-at="job-ad-description">Different description</div>';
        if (change === "canonical") document.head.insertAdjacentHTML("beforeend", '<link rel="canonical" href="/job/900099999">');
        if (change === "metadata") document.querySelector("script")!.textContent = '{"@type":"JobPosting","title":"Another job"}';
        if (change === "job") document.querySelector<HTMLInputElement>("[name=jobId]")!.name = "record";
        if (change === "closed") aside.innerHTML = "<h2>This job has closed</h2>";
        if (change === "login") aside.innerHTML = '<div role="dialog">Sign in</div>';
        if (change === "disabled") document.querySelector("button")!.disabled = true;
        if (change === "compulsory") document.querySelector("[name=phone]")!.setAttribute("aria-required", "true");
      }));
    }, change);
    expect(await run("fill", { cv, letter }), change).toEqual(reason ? { reason } : { filled: true });
    expect(await page.locator("body").getAttribute("data-changed")).toBe(reason ? null : "true");
    expect(await page.locator("#letter").inputValue()).toBe(reason ? "" : letter);
    expect(await page.locator("body").getAttribute("data-files")).toBe(reason ? null : "input:Tailored.pdf change:Tailored.pdf ");
    if (!reason) expect(await run("validate")).toEqual({ valid: true });
  }
});

test("completed fields must stay valid before another handoff, even when a widget hides the picker", async ({ page }) => {
  for (const [target, html] of forms) {
    for (const change of ["input", "change", "invalid", "prefilled", "unavailable", "letter", "file", "selected"]) {
      const run = await visit(page, target, html);
      const { spec } = await run("inspect");
      expect((await run("edit", { spec, contact })).spec).toEqual(spec);
      await page.evaluate(change => {
        const email = document.querySelector<HTMLInputElement>("input[type=email]")!;
        const file = document.querySelector<HTMLInputElement>("input[type=file]")!;
        if (change === "prefilled") {
          email.value = "alex@example.com";
          email.pattern = ".+@example[.]org";
        }
        const field = change === "file" ? file : change === "letter" ? document.querySelector("textarea")! : email;
        field.addEventListener(change === "change" ? "change" : "input", () => queueMicrotask(() => {
          if (change === "input" || change === "change") email.pattern = ".+@example[.]org";
          if (change === "invalid" || change === "file") field.setAttribute("aria-invalid", "true");
          if (change === "letter") field.setCustomValidity("Message too short");
          if (change === "unavailable") file.setCustomValidity("Uploads disabled");
        }));
      }, change);
      const result = await run("fill", { cv, letter });
      const body = page.locator("body");
      if (change === "selected") {
        expect(result).toEqual({ filled: true });
        expect(await run("validate")).toEqual({ valid: true });
        const input = page.locator("input[type=file]");
        if (target === url(0)) await expect(input).toBeHidden();
        await input.evaluate(el => el.setAttribute("aria-invalid", "TRUE"));
        expect(await run("validate")).toEqual({ reason: "form" });
        expect(await run("submit")).toEqual({ reason: "form" });
        expect(await body.getAttribute("data-clicked")).toBeNull();
        continue;
      }
      const reason = change === "prefilled" && target === advert ? "contact" : "form";
      expect(result, target + " " + change).toEqual({ reason });
      expect(await body.getAttribute("data-files")).toBe(change === "file" ? "input:Tailored.pdf " : null);
      expect(await page.locator("textarea").first().inputValue()).toBe(["letter", "file"].includes(change) ? letter : "");
    }
  }
});

test("text limits and file formats still apply after a contact edit, validation or grant", async ({ page }) => {
  for (const [target, html] of forms) {
    for (const change of ["maximum", "minimum", "format", "erased", "boundary"]) {
      const run = await visit(page, target, html);
      const { spec } = await run("inspect");
      expect((await run("edit", { spec, contact })).spec).toEqual(spec);
      await page.evaluate(({ change, length }) => {
        const textarea = document.querySelector("textarea")!;
        const file = document.querySelector<HTMLInputElement>("input[type=file]")!;
        document.querySelector("input[type=email]")!.addEventListener("change", () => {
          if (change === "maximum") textarea.maxLength = length - 1;
          if (change === "minimum") textarea.minLength = length + 1;
          if (change === "boundary") textarea.maxLength = length;
        });
        textarea.addEventListener("change", () => {
          if (change === "format") file.accept = ".docx";
          if (change === "erased") textarea.value = "";
        });
      }, { change, length: letter.length });
      const filled = await run("fill", { cv, letter });
      const textarea = page.locator("textarea").first();
      if (change !== "boundary") {
        expect(filled.reason, change).toBeTruthy();
        expect(await textarea.inputValue()).toBe(change === "format" ? letter : "");
        expect(await page.locator("body").getAttribute("data-files")).toBeNull();
        continue;
      }
      expect(filled).toEqual({ filled: true });
      await textarea.evaluate(el => el.setAttribute("maxlength", "8"));
      expect((await run("validate")).reason).toBe("attachment");
      await textarea.evaluate(el => el.removeAttribute("maxlength"));
      expect(await run("validate")).toEqual({ valid: true });
      await textarea.evaluate(el => el.setAttribute("minlength", "1000"));
      expect((await run("submit")).reason).toBe("attachment");
      expect(await page.locator("body").getAttribute("data-clicked")).toBeNull();
    }
  }
});

test("queued restrictions and unexpected files stop change or submission on every board", async ({ page }) => {
  for (const [target, html] of [...forms, [application, smart]] as const) {
    for (const change of ["notice", "extra", "format", "action", "validate", "submit"]) {
      const run = await visit(page, target, html);
      const { spec } = await run(target === application ? "form" : "inspect");
      expect((await run("edit", { spec, contact })).spec).toEqual(spec);
      await page.evaluate(({ change, submit }) => {
        const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
        input.addEventListener("input", () => queueMicrotask(() => {
          if (change === "notice") document.querySelector("aside")!.textContent = "No AI.";
          if (change === "format") input.accept = ".docx";
          if (change === "action") {
            document.querySelector("aside")!.innerHTML = '<span id="other" hidden>Create account</span>';
            document.querySelector(submit)!.setAttribute("aria-labelledby", "other");
          }
          if (change === "extra") {
            const transfer = new DataTransfer();
            transfer.items.add(input.files![0]);
            transfer.items.add(new File(["other"], "Unreviewed.pdf"));
            input.files = transfer.files;
          }
        }));
      }, { change, submit });
      const filled = await run("fill", { cv, letter, needsLetter: false });
      if (change !== "validate" && change !== "submit") {
        expect(filled.reason, target + " " + change).toBe(change === "notice" ? "advert" :
          change === "action" ? (target === application ? "destination" : "mismatch") :
          change === "format" && target === advert ? "mismatch" : "attachment");
        expect(await page.locator("body").getAttribute("data-files")).toBe("input:Tailored.pdf ");
        continue;
      }
      expect(filled).toEqual({ filled: true });
      if (change === "submit") expect(await run("validate")).toEqual({ valid: true });
      // Even a second reference to the exact same File must not pass.
      await page.locator("input[type=file]").evaluate(el => {
        const input = el as HTMLInputElement;
        const transfer = new DataTransfer();
        transfer.items.add(input.files![0]);
        transfer.items.add(input.files![0]);
        input.files = transfer.files;
      });
      expect((await run(change)).reason).toBe("attachment");
      expect(await page.locator("body").getAttribute("data-clicked")).toBeNull();
    }
  }
});

test("all three submit controls must still name just the application after validation", async ({ page }) => {
  for (const [target, html] of [...forms, [application, smart]] as const) {
    const run = await visit(page, target, html);
    const button = page.locator(submit);
    await page.locator("aside").evaluate(el => {
      el.innerHTML = '<span id="verb" hidden>Send</span><span id="object" hidden>application</span>';
    });
    await button.evaluate(el => el.setAttribute("aria-labelledby", "verb object"));
    const { spec } = await run(target === application ? "form" : "inspect");
    expect(spec).toBeDefined();
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    expect(await run("fill", { cv, letter, needsLetter: false })).toEqual({ filled: true });
    expect(await run("validate")).toEqual({ valid: true });
    await page.locator("#object").evaluate(el => { el.textContent = "and subscribe to marketing emails"; });
    await expect(button).toHaveAccessibleName("Send and subscribe to marketing emails");
    expect(await run("validate")).toEqual({ reason: "destination" });
    expect(await run("submit")).toEqual({ reason: "destination" });
    await page.locator("#object").evaluate(el => { el.textContent = "application"; });
    expect(await run("validate")).toEqual({ valid: true });
    for (const [attr, value] of [
      ["aria-label", "Create account"], ["title", "Withdraw application"], ["aria-labelledby", "verb object missing"],
    ]) {
      await button.evaluate((el, [attr, value]) => el.setAttribute(attr, value), [attr, value]);
      expect(await run("submit"), target + " " + attr).toEqual({ reason: "destination" });
      await button.evaluate((el, key) => el.removeAttribute(key), attr);
    }
    await button.evaluate(el => {
      el.innerHTML += '<svg width="12" height="12"><title>and subscribe</title></svg>';
    });
    await expect(button).toHaveAccessibleName(/and subscribe/);
    expect(await run("submit")).toEqual({ reason: "destination" });
    await button.locator("svg").evaluate(el => el.remove());
    await page.addStyleTag({ content: 'button::after { content: " and subscribe" }' });
    await expect(button).toHaveAccessibleName(/and subscribe/);
    expect(await run("submit")).toEqual({ reason: "destination" });
    expect(await page.locator("body").getAttribute("data-clicked")).toBeNull();
  }
});

test("switching to the background tab and back during a queued edit cancels the handoff", async ({ page, context }) => {
  const foreground = context.pages().find(p => p !== page)!;
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  const run = await visit(page, advert, native);
  const { spec } = await run("inspect");
  expect((await run("edit", { spec, contact })).spec).toEqual(spec);
  await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
  const fill = run("fill", { cv, letter });
  await expect.poll(() => page.locator("input[type=email]").inputValue()).toBe(contact.email);
  await page.bringToFront();
  expect(await page.evaluate(() => document.hasFocus())).toBe(true);
  await foreground.bringToFront();
  expect(await page.evaluate(() => document.hasFocus())).toBe(false);
  await page.clock.runFor(5);
  expect(await fill).toEqual({ reason: "interrupted" });
  expect(await page.locator("textarea").inputValue()).toBe("");
  expect(await page.locator("body").getAttribute("data-files")).toBeNull();
});

test("CV removal respects warnings on the menu, trigger and surrounding group", async ({ page }) => {
  const withCv = native.replace(/<label>Upload.*<\/label>/, `
    <div id="cv" aria-label="CV"><span>Default CV.pdf</span><input type="hidden" name="cvId" value="original">
      <button type="button" id="menu" aria-label="CV options" aria-haspopup="menu" aria-controls="panel">…</button>
      <div id="panel"><div id="actions" role="menu" hidden><button type="button" role="menuitem">Remove file</button></div></div>
    </div>`);
  const signed = signedInApplication(advert, company(0)).split("<script>")[0];
  for (const [target, html] of [[advert, withCv], [application, signed]]) {
    // Only inert controls and a click recorder. No deletion or submission handler.
    const run = await visit(page, target, html, true);
    await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>("#actions")!;
      document.querySelector<HTMLButtonElement>("#menu")!.onclick = () => { menu.hidden = false; };
      menu.querySelector("button")!.onclick = () => { menu.dataset.chosen = "yes"; };
      document.querySelector("aside")!.innerHTML =
        '<span hidden id="warning">Removing a file here permanently deletes it from your profile.</span>';
    });
    const { spec } = await run(target === application ? "form" : "inspect");
    expect(spec).toBeDefined();
    expect(await run("edit", { contact, spec })).toEqual({ menu: true });
    const menu = page.locator("#actions");
    for (const [selector, attr, value] of [
      ["#actions", "aria-describedby", "warning"], ["#menu", "aria-describedby", "warning"], ["#cv", "aria-describedby", "warning"],
      ["#actions", "aria-label", "Manage CVs in your profile"], ["#menu", "title", "Remove files from your account"],
      ["#actions", "aria-description", "Also deletes your saved CV from your account."],
    ]) {
      await page.locator(selector).evaluate((el, [attr, value]) => el.setAttribute(attr, value), [attr, value]);
      expect((await run("remove")).reason, target + " " + selector + " " + attr).toBeTruthy();
      expect(await menu.getAttribute("data-chosen")).toBeNull();
      await page.locator(selector).evaluate((el, attr) => el.removeAttribute(attr), attr);
    }
    await menu.evaluate(el => el.setAttribute("aria-label", "CV actions"));
    expect(await run("remove")).toEqual(target === application ? { confirm: true } : { removed: true });
    expect(await menu.getAttribute("data-chosen")).toBe("yes");
    if (target === application) {
      await menu.evaluate(el => {
        el.setAttribute("hidden", "");
        el.setAttribute("aria-describedby", "warning");
        document.querySelector("#confirm")!.removeAttribute("hidden");
      });
      expect(await run("confirmDelete")).toEqual({ reason: "saved" });
      await menu.evaluate(el => el.removeAttribute("aria-describedby"));
      await page.locator("#confirm button").first().evaluate(el => el.setAttribute("aria-labelledby", "warning"));
      expect(await run("confirmDelete")).toEqual({ reason: "saved" });
    }
  }
});

test("Smart Apply resolves the CV chooser name before and after its click", async ({ page }) => {
  for (const when of ["initial", "duplicate", "late", "help", "unchanged"]) {
    const run = await visit(page, application, smart);
    await page.evaluate(when => {
      const picker = document.querySelector("#picker")!;
      const aside = document.querySelector("aside")!;
      aside.innerHTML = '<span hidden id="upload">Upload your <strong>CV</strong></span><span hidden id="other">Covering letter</span>';
      if (when === "duplicate") aside.insertAdjacentHTML("beforeend", '<span hidden id="upload">Covering letter</span>');
      picker.setAttribute("aria-labelledby", when === "initial" ? "other" : "upload");
      picker.setAttribute("title", "Upload your CV");
      picker.addEventListener("click", () => queueMicrotask(() => {
        if (when === "late") document.querySelector("#upload")!.textContent = "Covering letter";
        if (when === "help") picker.setAttribute("aria-describedby", "other");
      }));
    }, when);
    const inspected = await run("form");
    if (when === "initial" || when === "duplicate") {
      expect(inspected.reason, when).toBe("question");
      continue;
    }
    const { spec } = inspected;
    expect(spec).toBeDefined();
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    const result = await run("fill", { cv, needsLetter: false });
    if (when === "unchanged") {
      expect(result).toEqual({ filled: true });
      expect(await run("validate")).toEqual({ valid: true });
    } else {
      expect(result.reason, when).toBe(when === "help" ? "advert" : "question");
      expect(await page.locator("body").getAttribute("data-files")).toBeNull();
    }
  }
});

test("Smart Apply rechecks the picker and surrounding instructions after each chooser click", async ({ page }) => {
  for (const trigger of ["help", "notice", "caption", "hidden", "letter", "unchanged"]) {
    const run = await visit(page, application, smart);
    const { spec } = await run("form");
    expect((await run("edit", { spec, contact })).spec).toEqual(spec);
    await page.evaluate(trigger => {
      const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
      const picker = document.querySelector<HTMLButtonElement>("#picker")!;
      const notice = document.querySelector("aside")!;
      picker.onclick = () => {
        if (trigger === "notice") queueMicrotask(() => { notice.textContent = "No AI."; });
        if (trigger === "hidden") input.title = "No AI.";
        if (trigger === "help") picker.setAttribute("aria-description", "Do not use AI.");
        if (trigger === "caption") picker.textContent = "Do not use AI.";
        input.click();
      };
      document.querySelector<HTMLButtonElement>("#add")!.onclick = () => {
        if (trigger === "letter") notice.textContent = "No AI.";
        input.click();
      };
      input.onchange = () => {
        const slot = document.querySelector(picker.isConnected ? "#cv" : "#support")!;
        slot.innerHTML = '<article><span></span><div>Uploaded today</div><button type="button" aria-haspopup="menu">…</button></article>';
        slot.querySelector("span")!.textContent = input.files![0].name;
        input.value = "";
      };
    }, trigger);
    const filled = await run("fill", { cv, needsLetter: true });
    if (trigger !== "letter" && trigger !== "unchanged") {
      expect(filled.reason, trigger).toBe(trigger === "hidden" ? "attachment" : "advert");
      expect(await page.locator("body").getAttribute("data-files")).toBeNull();
      await expect(page.locator("input[type=file]")).toHaveValue("");
      continue;
    }
    expect(filled).toEqual({ filled: true });
    expect((await run("validate")).needsLetter).toBe(true);
    const result = await run("letter", { letter: { ...cv, name: "Letter.pdf" } });
    expect(result).toEqual(trigger === "letter" ? { reason: "advert" } : { filled: true });
    expect(await page.locator("body").getAttribute("data-files")).toBe(trigger === "letter" ?
      "input:Tailored.pdf change:Tailored.pdf " : "input:Tailored.pdf change:Tailored.pdf input:Letter.pdf change:Letter.pdf ");
    if (trigger === "unchanged") expect(await run("validate")).toEqual({ valid: true });
  }
});
