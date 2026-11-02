import { ApiError, call, loadConnection } from "./api.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["loading", "connect", "error", "existing", "form", "saved"];

let connection = null;
let capture = null;

function show(view) {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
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

async function targetTab() {
  // ?tab=<id> lets the automated tests point the popup at a tab; normally it's the active tab.
  const id = Number(new URLSearchParams(location.search).get("tab"));
  if (id) return chrome.tabs.get(id);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function readPage(tab) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["capture.js"] });
    return res?.result ?? null;
  } catch {
    return null;
  }
}

async function start() {
  show("loading");
  $("loading-text").textContent = "Reading this page…";
  connection = await loadConnection();
  if (!connection) return show("connect");

  const tab = await targetTab();
  capture = tab ? await readPage(tab) : null;
  if (!capture || !/^https?:/.test(capture.url)) return showError("Open a job advert first. Extensions can't read browser pages like this one.");

  let status;
  try {
    status = await call(connection, `/api/extension/status?url=${encodeURIComponent(capture.url)}`);
  } catch (err) {
    return showError(err.message, { settings: err instanceof ApiError && (err.status === 401 || err.status === 0 || err.status === 403) });
  }

  if (status.existing) {
    const e = status.existing;
    $("existing-title").textContent = e.title;
    $("existing-company").textContent = e.company ?? "";
    $("existing-meta").replaceChildren(
      ...(e.status ? [Object.assign(document.createElement("span"), { className: "badge accent", textContent: e.status })] : []),
    );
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
  show("form");
  $("f-title").focus();
}

$("view-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fields = { title: $("f-title").value.trim(), company: $("f-company").value.trim(), location: $("f-location").value.trim() };
  show("loading");
  $("loading-text").textContent = capture.source === "structured" ? "Saving…" : "Reading the advert and saving…";
  try {
    const { jsonLd, pageTitle, selection, text, url } = capture;
    const job = await call(connection, "/api/extension/capture", {
      method: "POST",
      body: JSON.stringify({ url, pageTitle, jsonLd, selection, text, fields }),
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

$("settings").onclick = openSettings;
$("open-settings").onclick = openSettings;
$("error-settings").onclick = openSettings;
$("retry").onclick = start;
start();
