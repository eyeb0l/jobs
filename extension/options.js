import { access, activeBoards, boards, call, clearConnection, loadConnection, parseCode, runKeys, saveConnection } from "./api.js";

const $ = (id) => document.getElementById(id);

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
    const active = await activeBoards();
    const enabled = active.length > 0;
    $("ni-state").textContent = enabled ? "Running · " + active.map(b => b.site).join(" and ") : "Stopped";
    $("ni-state").classList.toggle("accent", enabled);
    $("ni-starts").hidden = active.length === boards.length;
    for (const board of boards) {
      $(board.start).hidden = active.some(b => b.site === board.site);
      $(board.start).classList.toggle("primary", !enabled);
    }
    $("ni-actions").hidden = $("ni-stop").hidden = $("ni-now").hidden = !enabled;
    const { niJobsLast } = await chrome.storage.session.get("niJobsLast");
    $("ni-message").textContent = enabled && niJobsLast ? new Date(niJobsLast.at).toLocaleTimeString("en-GB") + " · " + niJobsLast.message : "";
    $("connected-url").textContent = c.baseUrl;
    $("connected-text").textContent = c.name ? `Connected as “${c.name}”.` : "Connected.";
  }
}

async function checkNow(site) {
  $("ni-now").disabled = true;
  $("ni-message").textContent = "Checking Jobs…";
  try {
    const message = await chrome.runtime.sendMessage({ action: "check", site });
    if (!$("ni-now").hidden) $("ni-message").textContent = message;
  } catch {
    $("ni-message").textContent = "Check recent activity in Jobs before trying again.";
  } finally {
    $("ni-now").disabled = false;
  }
}

for (const board of boards) {
  $(board.start).onclick = async () => {
    if (!await chrome.permissions.request(access(board)).catch(() => false)) {
      $("ni-message").textContent = "Access to " + board.origin + " is needed to check its forms.";
      return;
    }
    await chrome.storage.local.set({ [board.run]: crypto.randomUUID() });
    await render();
    await checkNow(board.site);
  };
}
async function dropAccess() {
  for (const board of boards) await chrome.permissions.remove(access(board)).catch(() => {});
}
$("ni-now").onclick = () => checkNow();
$("ni-stop").onclick = async () => {
  await chrome.storage.local.remove(runKeys);
  await dropAccess();
  await render();
};
chrome.storage.session.onChanged.addListener(changes => {
  if (changes.niJobsLast) render();
});
chrome.storage.local.onChanged.addListener(changes => {
  if (runKeys.some(key => changes[key])) render();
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
  await dropAccess();
  await chrome.storage.session.clear().catch(() => {});
  if (c) await chrome.permissions.remove({ origins: [`${c.baseUrl}/*`] }).catch(() => {});
  message("Disconnected. To stop the code working everywhere, also remove it in Jobs → Settings → Browser extension.");
  await render();
};

render();
