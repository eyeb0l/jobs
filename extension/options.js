import { call, clearConnection, loadConnection, parseCode, saveConnection } from "./api.js";

const $ = (id) => document.getElementById(id);

function message(text, tone = "") {
  $("message").textContent = text;
  $("message").className = `notice ${tone}`;
  $("message").hidden = !text;
}

async function render() {
  const c = await loadConnection();
  $("connected").hidden = !c;
  $("connect-heading").textContent = c ? "Connect with a new code" : "Connect to your Jobs app";
  if (c) {
    $("connected-url").textContent = c.baseUrl;
    $("connected-text").textContent = c.name ? `Connected as “${c.name}”.` : "Connected.";
  }
}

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
  await chrome.storage.session.clear().catch(() => {});
  if (c) await chrome.permissions.remove({ origins: [`${c.baseUrl}/*`] }).catch(() => {});
  message("Disconnected. To stop the code working everywhere, also remove it in Jobs → Settings → Browser extension.");
  await render();
};

render();
