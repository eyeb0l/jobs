import { ADVERT_CHECKS, advertNotices } from "./advert.js";
import { access, activeBoards, boards, call, loadConnection, runKeys } from "./api.js";
import { niJobFinderStep } from "./nijobfinder.js";
import { niJobsStep } from "./nijobs.js";
import { niJobsApplication, smartApplyFileIssue } from "./nijobs-application.js";

const alarm = "nijobs";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function schedule() {
  if ((await activeBoards()).length) {
    if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 2 });
  } else {
    await chrome.alarms.clear(alarm);
  }
}

async function processOne(requestedSite) {
  const connection = await loadConnection();
  const active = await activeBoards();
  if (!active.length || !connection) return "Stopped.";
  const request = body => call(connection, "/api/extension/auto-apply", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25000), body: JSON.stringify({ ...body, advertChecks: ADVERT_CHECKS }),
  });
  const { autoApply, autoApplySites = ["NIJobs"], advertChecks } = await call(connection, "/api/extension/status", { redirect: "error", signal: AbortSignal.timeout(25000) });
  if (autoApply !== "check" && autoApply !== "send") return "Paused. Choose this browser in Jobs → Settings → Auto-apply.";
  // An older app may ignore the version on our request. Check both directions.
  if (advertChecks !== ADVERT_CHECKS) return "Paused. Update the Jobs app before checking adverts.";
  const running = async board => {
    if (!board) return false;
    const current = await chrome.storage.local.get([board.run, "connection"]);
    return current[board.run] === board.key && current.connection?.token === connection.token &&
      current.connection?.baseUrl === connection.baseUrl && await chrome.permissions.contains(access(board));
  };
  const sites = [];
  for (const b of active) {
    if (autoApplySites.includes(b.site) && await running(b)) sites.push(b.site);
  }
  if (!sites.length || (requestedSite && !sites.includes(requestedSite))) return "Paused. Select the same site here and in Jobs → Settings → Auto-apply.";
  const { task, message } = await request({ op: "next", sites, requestedSite });
  if (!task) return message;
  const { id } = task;
  const board = active.find(b => b.site === (task.site ?? "NIJobs") && sites.includes(b.site) && (!requestedSite || b.site === requestedSite));
  const finder = board?.site === "NIJobFinder";
  const enabled = () => running(board);
  let replacingCv = false;
  const stop = async reason => {
    await request({ op: "stop", id, reason: replacingCv ? "replacement" : reason });
    return "Check the result in Jobs → Settings → Auto-apply.";
  };
  let tabId;
  let takenOver = false;
  const activated = info => { if (info.tabId === tabId) takenOver = true; };
  chrome.tabs.onActivated.addListener(activated);
  try {
    // Restrict navigation even if the app returned a malformed URL.
    const match = finder
      ? /^https:\/\/www\.nijobfinder\.co\.uk\/job\/([1-9]\d{5,11})(?:\/[a-z0-9-]+)?\/?$/i.exec(task.url)
      : /^https:\/\/www\.nijobs\.com\/job\/(?:[a-z0-9-]+\/[a-z0-9-]+-job)?([1-9]\d{5,11})\/?$/i.exec(task.url);
    if (!match || (finder ? "nijobfinder:" : "") + match[1] !== task.listing || task.mode !== autoApply || !await enabled()) return await stop("mismatch");
    const deadline = Date.now() + 18_000;
    let tab = await chrome.tabs.create({ url: "about:blank", active: false });
    tabId = tab.id;
    const stillOurs = async () => !takenOver && await enabled() && !(await chrome.tabs.get(tabId)).active && !takenOver;
    // A second navigation while the blank tab is loading can leave it unloaded.
    while (tab.status === "loading" && !tab.active && !takenOver && Date.now() < deadline) {
      await delay(50);
      tab = await chrome.tabs.get(tabId);
    }
    if (tab.status !== "complete" || tab.active || !await stillOurs() || Date.now() >= deadline) return await stop("interrupted");
    await chrome.tabs.update(tabId, { url: task.url });
    let continued = false;
    async function execute(step, documentId, files = null) {
      if (!documentId && step !== "receipt") {
        // Pin the step and all subsequent rechecks to this isolated world.
        const [page] = await chrome.scripting.executeScript({ target: { tabId }, func: advertNotices });
        if (page?.frameId !== 0 || !page.documentId) throw new Error("Advert not available.");
        documentId = page.documentId;
      }
      const target = documentId ? { tabId, documentIds: [documentId] } : { tabId };
      const func = finder ? niJobFinderStep : continued ? niJobsApplication : niJobsStep;
      const [frame] = await chrome.scripting.executeScript({ target, func, args: [task, step, files] });
      if (!frame || frame.frameId !== 0 || !frame.result) throw new Error("Form not available.");
      return { ...frame.result, documentId: frame.documentId };
    }

    // Follow one explicit form link or the verified signed-in advert control.
    // Only send mode can open the latter because NIJobs can save a draft.
    let inspected;
    let opened = false;
    do {
      await delay(350);
      const current = await chrome.tabs.get(tabId);
      if (takenOver || current.active || !await enabled()) return await stop("interrupted");
      if (current.status !== "complete") continue;
      if (!current.url?.startsWith(board.origin + "/")) return await stop("external");
      if (continued && current.url === task.url) continue;
      const result = await execute(opened ? "form" : "inspect");
      if (result.reason) return await stop(result.reason);
      if (result.resume && !opened) {
        const decision = await request({ op: "continue", id, ready: task.ready });
        if (decision.deferred) return "NIJobs application found. Left unopened because NIJobs may save a draft.";
        if (!decision.allowed || task.mode !== "send" || !await stillOurs()) return await stop("interrupted");
        task.allowCvDeletion = decision.allowCvDeletion === true;
        const next = await execute("continue", result.documentId);
        if (!next.continued) return await stop(next.reason || "interrupted");
        continued = opened = true;
      } else if (result.navigate && !opened) {
        opened = true;
        await chrome.tabs.update(tabId, { url: result.navigate });
      } else if (result.spec) {
        if (continued) task.applicationId = result.applicationId;
        inspected = result;
        break;
      }
    } while (Date.now() < deadline);
    if (!inspected) return await stop("form");
    const { spec, documentId } = inspected;
    if (continued && inspected.questions.length) {
      const { answers } = await request({ op: "questions", id, ready: task.ready, keys: inspected.questions });
      if (!answers || !await stillOurs()) return await stop("answers");
      const checked = await execute("answers", documentId, { answers });
      if (!checked.verified) return await stop(checked.reason || "answers");
    }
    if (!task.ready) {
      const { state } = await request({ op: "inspect", id, field: spec.field, replaceCv: spec.replaceCv });
      if (state === "checked") return "Direct form found. Nothing was filled or sent.";
      if (state !== "writing") return "Check recent activity in Jobs.";
    }
    if (task.mode !== "send") return await stop("interrupted");

    // The server writes after responding. Long generations are collected on
    // the next alarm, after a fresh inspection. No documents go into storage.
    let contact;
    const until = Date.now() + 90_000;
    do {
      if (takenOver || !await enabled()) return await stop("interrupted");
      const result = await request({ op: "begin", id, field: spec.field });
      if (!result.waiting) {
        contact = result.contact;
        break;
      }
      await delay(3000);
    } while (Date.now() < until);
    if (!contact) return "Check document progress in Jobs → Settings → Auto-apply.";
    const authorised = async op => await stillOurs() && (await request({ op, id })).allowed && await stillOurs();
    const collect = async form => (await request({ op: "collect", id, ...form })).files;
    let files;
    if (continued) {
      // This page exposes the allowed formats before replacement. Export and
      // size-check the entire packet before touching a question or saved CV.
      files = await collect(spec);
      const issue = smartApplyFileIssue(files, spec, task.letterRequested);
      if (issue) return await stop(issue);
      if (inspected.questions.length) {
        const until = Date.now() + 6000;
        let result;
        do {
          if (!await authorised("stage")) return await stop("interrupted");
          result = await execute("answer", documentId, { contact });
          if (result.waiting) await delay(250);
        } while (result.waiting && Date.now() < until);
        if (!result.answered) return await stop(result.reason || "answers");
      }
    }
    if (!await stillOurs()) return await stop("interrupted");
    const edit = await execute("edit", documentId, { contact, spec });
    if (edit.reason) return await stop(edit.reason);
    let upload = edit.spec;
    if (edit.menu) {
      const steps = continued ? ["remove", "confirmDelete", "upload"] : ["remove", "upload"];
      for (const step of steps) {
        const deadline = Date.now() + 5000;
        let result;
        do {
          await delay(250);
          if (!await stillOurs()) return await stop("interrupted");
          if (step !== "upload" && !await authorised(continued ? "delete" : "replace")) return await stop("interrupted");
          if (step === "confirmDelete") replacingCv = true;
          result = await execute(step, documentId);
          if (step === "confirmDelete" && !result.removed) replacingCv = false;
          if (result.reason) return await stop(result.reason);
        } while (result.waiting && Date.now() < deadline);
        if (step === "remove" && !(continued ? result.confirm : result.removed)) return await stop("saved");
        if (step === "confirmDelete" && !result.removed) return await stop("saved");
        if (step === "upload") upload = result.spec;
      }
    }
    if (!upload?.cv || upload.replaceCv || upload.field !== spec.field) return await stop("saved");
    if (continued && (upload.cv !== spec.cv || !await authorised("stage"))) return await stop("interrupted");
    if (!continued) files = await collect(upload);
    if (!files || !await stillOurs()) return await stop("interrupted");
    const filled = await execute("fill", documentId, continued ? { cv: files.cv, needsLetter: !!files.letter } : files);
    if (!filled.filled) return await stop(filled.reason || "form");
    const checkDeadline = Date.now() + (continued ? 30_000 : 15_000);
    let checked;
    let addedLetter = false;
    do {
      await delay(800);
      if (!await stillOurs()) return await stop("interrupted");
      checked = await execute("validate", documentId);
      if (checked.valid || checked.needsLetter) replacingCv = false;
      if (continued && checked.needsLetter) {
        if (addedLetter || !files.letter || !await authorised("letter")) return await stop("interrupted");
        const letter = await execute("letter", documentId, { letter: files.letter });
        if (!letter.filled) return await stop(letter.reason || "attachment");
        addedLetter = true;
      }
    } while (checked.waiting && Date.now() < checkDeadline);
    if (!checked.valid) return await stop(checked.reason || "form");
    if (takenOver || !await enabled()) return await stop("interrupted");
    const { granted } = await request({ op: "submit", id });
    if (!granted || !await stillOurs()) return await stop("interrupted");
    // Never call submit twice, including when a navigation destroys the
    // injection context. Only a positive site receipt counts as success.
    const submitted = await execute("submit", documentId).catch(() => null);
    // On the guest flow a new document at the same URL is not evidence
    // that this attempt clicked Send. A lost acknowledgement stays uncertain.
    if (finder && !submitted?.clicked) return await stop("interrupted");
    if (submitted && !submitted.clicked) return await stop("form");
    const receiptDeadline = Date.now() + 12_000;
    do {
      await delay(400);
      if (takenOver) break;
      const receipt = await execute("receipt").catch(() => null);
      if (receipt?.confirmed) {
        const { recorded } = await request({ op: "confirmed", id });
        return recorded ? board.site + " confirmed submission. Recorded in Jobs." : "Check the application in Jobs.";
      }
    } while (Date.now() < receiptDeadline);
    return await stop("interrupted");
  } catch {
    return await stop("interrupted");
  } finally {
    chrome.tabs.onActivated.removeListener(activated);
    if (tabId && !takenOver) {
      const current = await chrome.tabs.get(tabId).catch(() => null);
      if (current && !current.active) await chrome.tabs.remove(tabId).catch(() => {});
    }
  }
}

async function run(site) {
  return navigator.locks.request(alarm, { ifAvailable: true }, async lock => {
    if (!lock) return "A check is already running.";
    const message = await processOne(site).catch(() => "Couldn’t finish the check. Check your connection and recent activity in Jobs.");
    await chrome.storage.session.set({ niJobsLast: { message, at: Date.now() } });
    return message;
  });
}

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.permissions.onRemoved.addListener(async permissions => {
  if (!permissions.origins) return;
  for (const board of boards) {
    if (!await chrome.permissions.contains(access(board))) await chrome.storage.local.remove(board.run);
  }
});
chrome.storage.local.onChanged.addListener(changes => {
  if (runKeys.some(key => changes[key])) schedule();
});
chrome.alarms.onAlarm.addListener(event => {
  if (event.name === alarm) run();
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.action !== "check" || sender.url !== chrome.runtime.getURL("options.html")) return;
  run(message.site).then(respond, () => respond("Couldn’t start the check."));
  return true;
});
