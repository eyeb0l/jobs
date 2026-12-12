import { call, clearConnection, loadConnection, parseCode, saveConnection } from "./api.js";

const $ = (id) => document.getElementById(id);
const niJobsAccess = { origins: ["https://www.nijobs.com/*"] };

function message(text, tone = "") {
  $("message").textContent = text;
  $("message").className = `notice ${tone}`;
  $("message").hidden = !text;
}

async function render() {
  const c = await loadConnection();
  $("connected").hidden = !c;
  $("nijobs").hidden = !c;
  $("connect-heading").textContent = c ? "Connect with a new code" : "Connect to your Jobs app";
  if (c) {
    $("ni-settings").href = c.baseUrl + "/settings?tab=auto-apply";
    const { niJobsRun } = await chrome.storage.local.get("niJobsRun");
    const enabled = niJobsRun && await chrome.permissions.contains(niJobsAccess);
    $("ni-state").textContent = enabled ? "Running" : "Stopped";
    $("ni-state").classList.toggle("accent", !!enabled);
    $("ni-start").hidden = !!enabled;
    $("ni-stop").hidden = $("ni-now").hidden = !enabled;
    const { niJobsLast } = await chrome.storage.session.get("niJobsLast");
    $("ni-message").textContent = enabled && niJobsLast ? new Date(niJobsLast.at).toLocaleTimeString("en-GB") + " · " + niJobsLast.message : "";
    $("connected-url").textContent = c.baseUrl;
    $("connected-text").textContent = c.name ? `Connected as “${c.name}”.` : "Connected.";
  }
}

async function checkNow() {
  $("ni-now").disabled = true;
  $("ni-message").textContent = "Checking Jobs…";
  try {
    const message = await chrome.runtime.sendMessage("check-nijobs");
    if (!$("ni-now").hidden) $("ni-message").textContent = message;
  } catch {
    $("ni-message").textContent = "Check recent activity in Jobs before trying again.";
  } finally {
    $("ni-now").disabled = false;
  }
}

$("ni-start").onclick = async () => {
  if (!await chrome.permissions.request(niJobsAccess).catch(() => false)) {
    $("ni-message").textContent = "Access to www.nijobs.com is needed to check its forms.";
    return;
  }
  await chrome.storage.local.set({ niJobsRun: crypto.randomUUID() });
  await render();
  await checkNow();
};
$("ni-now").onclick = checkNow;
$("ni-stop").onclick = async () => {
  await chrome.storage.local.remove("niJobsRun");
  await chrome.permissions.remove(niJobsAccess).catch(() => {});
  await render();
};
chrome.storage.session.onChanged.addListener(changes => {
  if (changes.niJobsLast) render();
});

$("connect").addEventListener("submit", async (e) => {
  e.preventDefault();
  const parsed = parseCode($("code").value);
  if (!parsed) return message("That doesn't look like a connection code. Copy the whole code from Jobs → Settings → Browser extension.", "bad");
  // Asked for straight away (it needs the click). Lets requests reach the app directly; if you decline, they use CORS instead.
  const granted = chrome.permissions.request({ origins: [`${parsed.baseUrl}/*`] }).catch(() => false);
  $("connect-btn").disabled = true;
  message("Checking…");
  try {
    await granted;
    const status = await call(parsed, "/api/extension/status");
    await saveConnection({ ...parsed, name: status.connection });
    // Answers prepared under another connection hold that app's profile details.
    await chrome.storage.session.clear().catch(() => {});
    $("code").value = "";
    message(`Connected to Jobs as “${status.connection}”. Open a job advert and click the extension to save it.`, "good");
    await render();
  } catch (err) {
    message(err.status === 401 ? "Jobs didn't accept that code. Create a new one and try again." : err.message, "bad");
  } finally {
    $("connect-btn").disabled = false;
  }
});

$("test").onclick = async () => {
  const c = await loadConnection();
  if (!c) return render();
  message("Checking…");
  try {
    const status = await call(c, "/api/extension/status");
    message(`Working: connected as “${status.connection}”.`, "good");
  } catch (err) {
    message(err.message, "bad");
  }
};

$("disconnect").onclick = async () => {
  const c = await loadConnection();
  await clearConnection();
  await chrome.permissions.remove(niJobsAccess).catch(() => {});
  await chrome.storage.session.clear().catch(() => {});
  if (c) await chrome.permissions.remove({ origins: [`${c.baseUrl}/*`] }).catch(() => {});
  message("Disconnected. To stop the code working everywhere, also remove it in Jobs → Settings → Browser extension.");
  await render();
};

render();
