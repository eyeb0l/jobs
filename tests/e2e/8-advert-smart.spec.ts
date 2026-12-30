import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { advertNotices } from "../../extension/advert.js";
import { useTabFocus } from "./fixtures/extension";
import { signedInApplication } from "./fixtures/nijobs";
import { expect, test } from "./helpers";

test.use({ channel: "chromium", launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND"] } });

const task = { id: "smart", mode: "send", listing: "900001102", title: "BI Analyst", company: "Harbour Systems",
  allowCvDeletion: true, applicationId: "51a497da-637a-49f6-9630-000000000001" };
const advert = "https://www.nijobs.com/job/" + task.listing;
const application = "https://www.nijobs.com/job/" + task.applicationId + "/application/smart-apply?locale=en_IE";
const contact = { name: "Alex Example", email: "alex@example.com", phone: "07700900123" };
const cv = { name: "Tailored.pdf", type: "application/pdf", data: "JVBERi0=" };
const source = readFileSync(new URL("../../extension/nijobs-application.js", import.meta.url), "utf8").replace(/^export /gm, "");

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", route => {
    const url = route.request().url();
    if (url === application) return route.fulfill({ contentType: "text/html", body: signedInApplication(advert, task.company, 2) });
    if (/^https:\/\/www\.nijobs\.com\/(?:favicon\.ico|observed\/(?:cv|support))$/.test(url)) return route.fulfill({ status: 204 });
    return route.abort();
  });
  await (await context.newPage()).bringToFront();
  await useTabFocus(page);
});

async function open(page: Page) {
  await page.goto(application, { referer: advert });
  await useTabFocus(page);
  await page.evaluate(advertNotices);
  await page.locator("input[type=file]").evaluate(el => { el.id = "documents"; });
  const run = (step: string, data?: unknown) => page.evaluate<{ spec?: unknown; reason?: string }>(`(() => {
    ${source}
    return niJobsApplication(...${JSON.stringify([task, step, data ?? null])});
  })()`);
  const { spec } = await run("form");
  expect(spec).toMatchObject({ field: "optional", replaceCv: true });
  expect(await run("answers", { answers: { ukWork: true, sponsorship: false } })).toEqual({ verified: true });
  return { run, spec };
}

test("Smart Apply checks alternate question captions before answering", async ({ page }) => {
  for (const variant of ["group", "named", "image", "generated", "second"]) {
    const { run } = await open(page);
    await page.evaluate(variant => {
      const prompt = document.querySelector("#questions p")!;
      const group = prompt.parentElement!;
      group.setAttribute("role", "group");
      if (variant === "group") group.setAttribute("aria-label", "Will you require visa sponsorship?");
      if (variant === "named") {
        document.body.insertAdjacentHTML("beforeend", '<span hidden id="other">Will you require visa sponsorship?</span>');
        group.setAttribute("aria-labelledby", "other");
      }
      if (variant === "image") prompt.innerHTML = '1. Are you <img alt="not"> eligible to work in the United Kingdom? *';
      if (variant === "generated") {
        prompt.innerHTML = '1. Are you <span>eligible</span> to work in the United Kingdom? *';
        document.head.insertAdjacentHTML("beforeend", '<style>#questions p span::before { content: "not " }</style>');
      }
      if (variant === "second") document.querySelector("legend")!.setAttribute("title", "Are you eligible to work in the United Kingdom?");
    }, variant);
    expect(await run("answer", { contact }), variant).toEqual({ reason: "question" });
    expect(await page.evaluate("historyLog")).toEqual([]);
  }
});

async function confirmation(page: Page) {
  const { run, spec } = await open(page);
  await page.locator("#questions p").evaluate(el => {
    el.id = "prompt";
    el.parentElement!.setAttribute("aria-labelledby", el.id);
  });
  for (let i = 0; i < 2; i++) expect(await run("answer", { contact })).toEqual({ waiting: true });
  expect(await run("answer", { contact })).toEqual({ answered: true });
  expect(await run("edit", { contact, spec })).toEqual({ menu: true });
  expect(await run("remove")).toEqual({ confirm: true });
  return run;
}

test("Smart Apply checks the entire deletion confirmation before accepting", async ({ page }) => {
  const run = await confirmation(page);
  const heading = page.locator("#confirm h2");
  await heading.evaluate(el => el.setAttribute("aria-label", "Are you sure you want to delete your account?"));
  expect(await run("confirmDelete")).toEqual({ reason: "saved" });
  await heading.evaluate(el => el.removeAttribute("aria-label"));
  await page.addStyleTag({ content: '#confirm h2::after { content: " Your account will also be closed." }' });
  expect(await run("confirmDelete")).toEqual({ reason: "saved" });
  expect(await page.evaluate("historyLog")).toEqual(["answer-Yes", "answer-n", "open-menu", "delete"]);
});

test("Smart Apply checks both destinations before accepting separate file pickers", async ({ page }) => {
  const { run } = await open(page);
  await page.locator("#documents").evaluate(el => {
    document.querySelector("#cv")!.before(el);
    document.querySelector("#support")!.insertAdjacentHTML("afterend",
      '<input hidden type="file" id="extra" name="coverLetter" accept=".pdf">');
  });
  expect((await run("form")).spec).toMatchObject({ field: "optional" });
  for (const [selector, attr, value] of [
    ["#extra", "name", "cvFile"], ["#support + input", "id", "originalCV"], ["#support + input", "id", "documents"],
    ["#documents", "name", "letter"], ["#cv", "aria-label", "Covering letter"], ["#support", "aria-label", "CV"],
  ]) {
    const field = page.locator(selector);
    const prior = await field.getAttribute(attr);
    await field.evaluate((el, [key, value]) => el.setAttribute(key, value), [attr, value]);
    expect((await run("form")).reason, value).toBe("attachment");
    await field.evaluate((el, { attr, prior }) => prior === null ? el.removeAttribute(attr) : el.setAttribute(attr, prior), { attr, prior });
  }
  expect(await page.evaluate("historyLog")).toEqual([]);
});

test("Smart Apply stops a redirected file picker before the next file event", async ({ page }) => {
  for (const variant of ["id", "name", "label", "move", "support", "input", "letter", "unchanged"]) {
    const run = await confirmation(page);
    expect(await run("confirmDelete")).toEqual({ removed: true });
    expect(await run("upload")).toHaveProperty("spec");
    await page.evaluate(variant => {
      const field = document.querySelector<HTMLInputElement>("input[type=file]")!;
      field.addEventListener("click", () => queueMicrotask(() => {
        if (variant === "id") field.id = "coverLetter";
        if (variant === "name") field.name = "letter";
        if (variant === "label") field.insertAdjacentHTML("afterend", '<label hidden for="documents" aria-label="Covering letter"></label>');
        if (variant === "move") document.querySelector("#cv")!.append(field);
        if (variant === "support") document.head.insertAdjacentHTML("beforeend",
          '<style>#support::before { content: "A supporting statement is required" }</style>');
        if (variant === "letter" && document.querySelector("#cv article")) field.id = "candidateCV";
      }));
      for (const type of ["input", "change"]) field.addEventListener(type, () => {
        document.body.dataset.events = (document.body.dataset.events || "") + type + ":" + field.files![0].name + " ";
        if (variant === "input") queueMicrotask(() => { field.id = "coverLetter"; });
      });
    }, variant);
    const result = await run("fill", { cv, needsLetter: true });
    const events = () => page.locator("body").getAttribute("data-events");
    if (variant !== "letter" && variant !== "unchanged") {
      expect(result.reason, variant).toBe(variant === "support" ? "question" : "attachment");
      expect(await events(), variant).toBe(variant === "input" ? "input:Tailored.pdf " : null);
      continue;
    }
    expect(result).toEqual({ filled: true });
    await expect(page.locator("#cv article span")).toHaveText(cv.name);
    expect(await run("validate")).toMatchObject({ needsLetter: true });
    const sent = await run("letter", { letter: { ...cv, name: "Letter.pdf" } });
    expect(sent).toEqual(variant === "letter" ? { reason: "attachment" } : { filled: true });
    expect(await events()).toBe("input:Tailored.pdf change:Tailored.pdf " +
      (variant === "letter" ? "" : "input:Letter.pdf change:Letter.pdf "));
    if (variant === "unchanged") {
      await expect(page.locator("#support article span")).toHaveText("Letter.pdf");
      expect(await run("validate")).toEqual({ valid: true });
      await page.locator("#documents").evaluate(el => el.setAttribute("name", "file"));
      expect(await run("submit")).toEqual({ reason: "attachment" });
      expect(await page.evaluate("historyLog")).not.toContain("send");
    }
  }
});
