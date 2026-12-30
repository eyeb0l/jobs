import { ADVERT_CHECKS, advertNotices } from "./advert.js";
import { ApiError, call, loadConnection } from "./api.js";
import { fillForm, scanForm } from "./autofill.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["loading", "connect", "error", "existing", "form", "saved", "fill", "review"];

let connection = null;
let capture = null;
let tab = null;
/** Form fields found on the page (keys are "<frameId>:<key>"), and embedded forms we couldn't read. */
let scan = { fields: [], frames: [] };
/** Prepared answers for this page, kept in session storage so closing the popup doesn't lose them. */
let prepared = null;

function show(view) {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  window.scrollTo(0, 0);
}

function showError(message, { settings = false } = {}) {
  $("error-text").textContent = message;
  $("error-settings").hidden = !settings;
  show("error");
}

const openSettings = () => chrome.runtime.openOptionsPage();
const openInJobs = (path) => {
  chrome.tabs.create({ url: connection.baseUrl + path });
  window.close();
};
const jobLine = (company, location) => [company, location].filter(Boolean).join(" · ");
const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes("-") || k === "style") node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const settingsError = (err) => err instanceof ApiError && (err.status === 401 || err.status === 0 || (err.status === 403 && !/form filling/i.test(err.message)));

async function targetTab() {
  // ?tab=<id> lets the automated tests point the popup at a tab; normally it's the active tab.
  const id = Number(new URLSearchParams(location.search).get("tab"));
  if (id) return chrome.tabs.get(id);
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

async function readPage(t) {
  try {
    const [page] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: advertNotices });
    if (!page?.documentId || page.frameId !== 0) return null;
    const target = { tabId: t.id, documentIds: [page.documentId] };
    const [res] = await chrome.scripting.executeScript({ target, files: ["capture.js"] });
    return res?.result ?? null;
  } catch {
    return null;
  }
}

/** Scans every frame we can read for form fields. Frames from other sites may be off limits. */
async function scanPage(t) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: scanForm });
    const fields = [];
    const frames = [];
    for (const r of results) {
      if (!r?.result) continue;
      for (const f of r.result.fields) fields.push({ ...f, key: `${r.frameId}:${f.key}`, frameId: r.frameId, localKey: f.key });
      if (r.result.top) frames.push(...r.result.frames);
    }
    return { fields, frames };
  } catch {
    return { fields: [], frames: [] };
  }
}

const storeKey = () => `fill:${tab.id}`;
/** What a field is, so prepared answers are reused only for the same fields (keys are per page load). */
const fingerprint = (f) => JSON.stringify([f.kind, f.label, f.hints, f.options.map((o) => o.value)]);
async function loadPrepared() {
  try {
    const { [storeKey()]: saved } = await chrome.storage.session.get(storeKey());
    // Only reuse answers for this page whose fields are still there.
    const same = (p) => scan.fields.some((f) => f.key === p.key && fingerprint(f) === p.fingerprint);
    if (saved && saved.url === capture.url && saved.fields.every(same)) return saved;
  } catch {
    // session storage unavailable: just prepare again
  }
  return null;
}
const savePrepared = () => chrome.storage.session.set({ [storeKey()]: prepared }).catch(() => {});
const clearPrepared = () => chrome.storage.session.remove(storeKey()).catch(() => {});

function fillSlot(status) {
  for (const slot of document.querySelectorAll(".fill-slot")) {
    slot.replaceChildren();
    if (!scan.fields.length) {
      // The whole form is embedded from another site, which the extension can't read from here.
      if (status.autofill && scan.frames.length)
        slot.append(
          el("div", { className: "notice" }, [
            `The form on this page comes from ${new URL(scan.frames[0]).hostname}. Open it on its own page, then use the extension there to fill it.`,
            el("div", {}, [el("button", { className: "link small", type: "button", textContent: "Open the form on its own page", onclick: () => chrome.tabs.create({ url: scan.frames[0] }) })]),
          ]),
        );
      continue;
    }
    if (!status.autofill) {
      slot.append($("fill-off").content.cloneNode(true));
      continue;
    }
    const card = $("fill-card").content.cloneNode(true);
    card.querySelector(".fill-count").textContent = prepared
      ? "Answers are ready for you to check."
      : `${plural(scan.fields.length, "field")} found. You check every answer before anything is filled.`;
    const btn = card.querySelector(".fill-open");
    if (prepared) btn.textContent = "Check and fill answers";
    btn.onclick = () => (prepared ? showReview() : openFill());
    slot.append(card);
  }
}

async function start() {
  show("loading");
  $("loading-text").textContent = "Reading this page…";
  connection = await loadConnection();
  if (!connection) return show("connect");

  tab = await targetTab();
  capture = tab ? await readPage(tab) : null;
  if (!capture || !/^https?:/.test(capture.url)) return showError("Open a job advert first. Extensions can't read browser pages like this one.");

  let status;
  try {
    status = await call(connection, `/api/extension/status?url=${encodeURIComponent(capture.url)}`);
  } catch (err) {
    return showError(err.message, { settings: settingsError(err) });
  }
  scan = await scanPage(tab);
  prepared = status.autofill ? await loadPrepared() : null;
  fillSlot(status);

  if (status.existing) {
    const e = status.existing;
    $("existing-title").textContent = e.title;
    $("existing-company").textContent = e.company ?? "";
    $("existing-meta").replaceChildren(...(e.status ? [el("span", { className: "badge accent", textContent: e.status })] : []));
    $("existing-open").onclick = () => openInJobs(e.path);
    return show("existing");
  }

  $("f-title").value = capture.fields.title;
  $("f-company").value = capture.fields.company;
  $("f-location").value = capture.fields.location;
  const words = capture.words.toLocaleString("en-GB");
  const source = {
    structured: ["Job data found", "accent", "The page publishes structured job details."],
    selection: ["Your selection", "good", `${words} words you highlighted.`],
    page: ["Page text", "", `${words} words from the page.`],
  }[capture.source];
  $("source-badge").textContent = source[0];
  $("source-badge").className = `badge ${source[1]}`;
  $("source-text").textContent = source[2];
  $("tip").hidden = capture.source !== "page";
  $("no-ai").hidden = status.aiExtraction || capture.source === "structured";
  $("auto-apply").hidden = !status.autoApplyOnSave;
  if (status.autoApplyOnSave) {
    $("auto-apply").textContent = (status.site || "NIJobs") + " auto-apply is on. Saving this job lets Jobs apply for you without another prompt if it qualifies.";
  }
  show("form");
  $("f-title").focus();
}

$("view-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fields = { title: $("f-title").value.trim(), company: $("f-company").value.trim(), location: $("f-location").value.trim() };
  show("loading");
  $("loading-text").textContent = capture.source === "structured" ? "Saving…" : "Reading the advert and saving…";
  try {
    const { jsonLd, pageTitle, selection, text, url, incomplete } = capture;
    const job = await call(connection, "/api/extension/capture", {
      method: "POST",
      body: JSON.stringify({ url, pageTitle, jsonLd, selection, text, fields, incomplete, advertChecks: ADVERT_CHECKS }),
    });
    $("saved-text").textContent = job.duplicate ? "This job was already in Jobs." : "Saved to Jobs.";
    $("saved-title").textContent = job.title;
    $("saved-company").textContent = jobLine(job.company, job.location);
    $("saved-open").onclick = () => openInJobs(job.path);
    show("saved");
  } catch (err) {
    showError(err.message, { settings: err instanceof ApiError && (err.status === 401 || err.status === 0) });
  }
});

// ---------- Filling an application form ----------

async function openFill() {
  show("loading");
  $("loading-text").textContent = "Looking for the job…";
  let ctx;
  try {
    ctx = await call(connection, `/api/extension/autofill?url=${encodeURIComponent(capture.url)}`);
  } catch (err) {
    return showError(err.message, { settings: settingsError(err) });
  }
  const select = $("fill-job");
  select.replaceChildren(
    el("option", { value: "", textContent: "No particular job (general answers)" }),
    ...ctx.jobs.map((j) => el("option", { value: j.id, textContent: `${j.title}${j.company ? ` — ${j.company}` : ""}${ctx.job?.id === j.id ? " (this page)" : ""}` })),
  );
  select.value = ctx.job?.id ?? "";

  const textFields = scan.fields.length;
  // The closed native select truncates long titles. Let the value wrap while keeping the native picker.
  select.onchange = () => {
    $("fill-choice").textContent = select.selectedOptions[0].textContent;
    $("fill-summary").textContent = `${plural(textFields, "field")} found on this page.${select.value ? "" : " Pick a job to tailor answers to that advert."}`;
  };
  select.onchange();
  const warnings = [];
  if (!ctx.profileReady) warnings.push(["warn", "Your profile has no name yet. Add your details in Jobs → Profile first."]);
  if (!ctx.cvReady) warnings.push(["warn", "Add your CV in Jobs to have open questions answered. Until then only profile fields are filled."]);
  else if (!ctx.ai) warnings.push(["warn", "No API key for the form-answer model, so only profile fields will be filled. Add one in Jobs → Settings."]);
  if (scan.frames.length)
    warnings.push(["", `Part of this page is a form from ${new URL(scan.frames[0]).hostname}. If its fields are missing below, open it on its own page and use the extension there.`, scan.frames[0]]);
  $("fill-warnings").replaceChildren(
    ...warnings.map(([tone, text, frame]) =>
      el("div", { className: `notice ${tone}` }, [
        text,
        frame ? el("div", {}, [el("button", { className: "link small", type: "button", textContent: "Open the form on its own page", onclick: () => chrome.tabs.create({ url: frame }) })]) : null,
      ]),
    ),
  );
  $("fill-prepare").disabled = !textFields;
  show("fill");
}

$("fill-prepare").onclick = async () => {
  show("loading");
  $("loading-text").textContent = "Preparing answers… Keep this open: written answers can take a minute.";
  const jobId = $("fill-job").value || null;
  const fields = scan.fields.map(({ key, kind, label, hints, section, autocomplete, placeholder, required, maxLength, options }) => ({ key, kind, label, hints, section, autocomplete, placeholder, required, maxLength, options }));
  let res;
  try {
    res = await call(connection, "/api/extension/autofill", { method: "POST", body: JSON.stringify({ url: capture.url, jobId, fields }) });
  } catch (err) {
    return showError(err.message, { settings: settingsError(err) });
  }
  const answers = new Map(res.fields.map((a) => [a.key, a]));
  prepared = {
    url: capture.url,
    job: res.job,
    aiError: res.aiError,
    fields: scan.fields.map((f) => {
      const a = answers.get(f.key) ?? { value: "", source: "none", note: "", flags: [], basis: [] };
      const errors = a.flags.some((x) => x.severity === "error");
      return { key: f.key, fingerprint: fingerprint(f), ...a, use: !!a.value && !errors && !f.current };
    }),
  };
  await savePrepared();
  showReview();
};

const BADGES = { profile: ["Profile", "good"], cv: ["From your CV", "good"], cover_letter: ["Cover letter", "accent"], ai: ["Written from your CV", "accent"], none: ["Left for you", ""] };

function valueInput(f, a, onChange) {
  if (f.kind === "select" || f.kind === "radio" || (f.kind === "checkbox" && f.options.length > 1)) {
    const s = el("select", { "aria-label": f.label || "Answer" }, [el("option", { value: "", textContent: "— Leave as it is —" }), ...f.options.map((o) => el("option", { value: o.value, textContent: o.label || o.value }))]);
    s.value = a.value;
    s.onchange = () => onChange(s.value);
    return s;
  }
  if (f.kind === "checkbox") {
    const s = el("select", { "aria-label": f.label || "Answer" }, [el("option", { value: "", textContent: "— Leave as it is —" }), el("option", { value: "true", textContent: "Tick it" }), el("option", { value: "false", textContent: "Untick it" })]);
    s.value = a.value;
    s.onchange = () => onChange(s.value);
    return s;
  }
  const long = f.kind === "textarea" || a.value.length > 80;
  const input = el(long ? "textarea" : "input", { value: a.value, "aria-label": f.label || "Answer", placeholder: a.source === "none" ? "Type an answer to fill it in" : "" });
  if (!long) input.type = f.kind === "email" || f.kind === "tel" || f.kind === "url" || f.kind === "number" ? f.kind : "text";
  const counter = f.maxLength ? el("div", { className: "count" }) : null;
  const count = () => {
    if (!counter) return;
    counter.textContent = `${input.value.length} / ${f.maxLength}`;
    const over = input.value.length > f.maxLength;
    counter.classList.toggle("over", over);
    input.setAttribute("aria-invalid", String(over));
    if (over) counter.textContent += " · Too long for this field";
  };
  count();
  input.oninput = () => {
    count();
    onChange(input.value);
  };
  return counter ? el("div", { className: "stack", style: "gap: 3px" }, [input, counter]) : input;
}

function reviewItem(f, a) {
  const tick = el("input", { type: "checkbox", checked: a.use });
  const item = el("div", { className: `item${a.use ? "" : " off"}` });
  const setUse = (on) => {
    a.use = on;
    tick.checked = on;
    item.classList.toggle("off", !on);
    updateFillButton();
    savePrepared();
  };
  tick.onchange = () => setUse(tick.checked);
  const [badge, tone] = BADGES[a.source] ?? BADGES.none;
  const parts = [
    el("label", { className: "item-head" }, [tick, el("span", { className: "q", textContent: f.label || f.placeholder || "Unlabelled field" }), el("span", { className: `badge ${tone}`, textContent: badge })]),
    valueInput(f, a, (v) => {
      a.value = v;
      a.edited = true;
      setUse(!!v);
    }),
    f.current ? el("p", { className: "note", textContent: `Already on the page: “${f.current}”. Tick to replace it.` }) : null,
    a.note ? el("p", { className: "note", textContent: a.note }) : null,
    ...a.flags.map((x) => el("p", { className: `flag ${x.severity}`, textContent: x.message })),
    a.basis.length ? el("details", {}, [el("summary", { textContent: "Based on" }), el("ul", {}, a.basis.map((b) => el("li", { textContent: b })))]) : null,
  ];
  item.append(...parts.filter(Boolean));
  return item;
}

function updateFillButton() {
  const selected = prepared.fields.filter((a) => a.use && a.value !== "");
  const limits = new Map(scan.fields.map((f) => [f.key, f.maxLength]));
  const tooLong = selected.some((a) => limits.get(a.key) && a.value.length > limits.get(a.key));
  if (tooLong) {
    $("fill-go").textContent = "Shorten or untick long answers";
    $("fill-go").disabled = true;
    return;
  }
  const n = selected.length;
  $("fill-go").textContent = n ? `Fill ${plural(n, "field")}` : "Nothing ticked to fill";
  $("fill-go").disabled = !n;
}

function showReview() {
  const byKey = new Map(scan.fields.map((f) => [f.key, f]));
  const ready = prepared.fields.filter((a) => a.value !== "" || a.edited);
  const left = prepared.fields.filter((a) => !(a.value !== "" || a.edited));
  $("review-list").replaceChildren(...ready.map((a) => reviewItem(byKey.get(a.key), a)));
  $("left-list").replaceChildren(...left.map((a) => reviewItem(byKey.get(a.key), a)));
  $("left-wrap").hidden = !left.length;
  $("left-summary").textContent = `Left for you (${left.length})`;
  const written = ready.filter((a) => a.source === "ai").length;
  $("review-summary").textContent = [
    `${plural(ready.length, "answer")} ready`,
    written ? `${written} written from your CV` : null,
    left.length ? `${left.length} left for you` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  $("review-job").textContent = prepared.job ? `For ${jobLine(prepared.job.title, prepared.job.company)}` : "";
  const notice = $("review-notice");
  notice.hidden = !prepared.aiError;
  notice.className = "notice warn";
  notice.textContent = prepared.aiError ? `Written answers weren't possible: ${prepared.aiError}` : "";
  updateFillButton();
  show("review");
}

$("fill-go").onclick = async () => {
  $("view-review").inert = true;
  $("fill-go").textContent = "Filling…";
  const byKey = new Map(scan.fields.map((f) => [f.key, f]));
  const chosen = prepared.fields.filter((a) => a.use && a.value !== "" && byKey.has(a.key));
  const perFrame = new Map();
  for (const a of chosen) {
    const f = byKey.get(a.key);
    if (!perFrame.has(f.frameId)) perFrame.set(f.frameId, []);
    perFrame.get(f.frameId).push({ key: f.localKey, kind: f.kind, value: a.value });
  }
  let filled = 0;
  let missing = 0;
  for (const [frameId, items] of perFrame) {
    try {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, func: fillForm, args: [items] });
      filled += r?.result?.filled ?? 0;
      missing += r?.result?.missing?.length ?? items.length;
    } catch {
      missing += items.length;
    }
  }
  const notice = $("review-notice");
  notice.hidden = false;
  notice.className = `notice ${missing ? "warn" : "good"}`;
  notice.textContent = missing
    ? `Filled ${plural(filled, "field")}. ${plural(missing, "field")} couldn't be found again; the page may have changed. Press Start again to rescan.`
    : `Filled ${plural(filled, "field")}. Check the form, attach your CV, then submit it yourself.`;
  $("view-review").inert = false;
  updateFillButton();
  notice.scrollIntoView({ block: "nearest" });
};

$("fill-back").onclick = start;
$("review-restart").onclick = async () => {
  prepared = null;
  await clearPrepared();
  scan = await scanPage(tab);
  openFill();
};

$("settings").onclick = openSettings;
$("open-settings").onclick = openSettings;
$("error-settings").onclick = openSettings;
$("retry").onclick = start;
start();
