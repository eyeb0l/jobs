// Preflight the actual exports in the worker before the first change on NIJobs.
// Use the conservative bounds of the displayed 8 KB to 6 MB range.
export function smartApplyFileIssue(files, spec, letterRequested) {
  if (!files?.cv || !!files.letter !== letterRequested || (files.letter && files.letter.name === files.cv.name)) return "attachment";
  for (const kind of ["cv", "letter"]) {
    const file = files[kind];
    if (!file) continue;
    const format = spec[kind];
    if (!["pdf", "docx"].includes(format) || !file.name?.endsWith("." + format) || !file.data) return "attachment";
    let binary;
    try { binary = atob(file.data); } catch { return "attachment"; }
    if (binary.length < 8 * 1024 || binary.length > 6_000_000) return "size";
    if (format === "pdf" ? file.type !== "application/pdf" || !binary.startsWith("%PDF-") :
        file.type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || !binary.startsWith("PK\x03\x04")) return "attachment";
  }
  return null;
}

// The signed-in NIJobs application is a JavaScript page, not a native form.
// Chrome serialises this function for the top frame of the worker's own tab.
// Keep the page identifier, references and contact values in the isolated world.
export function niJobsApplication(task, step, data) {
  const origin = "https://www.nijobs.com";
  const fail = reason => ({ reason });
  const waiting = { waiting: true };
  const text = s => String(s || "").trim().replace(/\s+/g, " ");
  const norm = s => text(s).toLowerCase();
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const find = (selector, root) => all(selector, root).filter(visible);
  const label = el => norm(el.innerText || el.getAttribute("aria-label"));
  const isButton = el => el?.matches('button[type="button"]') && !el.form && !el.closest("a,form") &&
    !el.matches("[form],[formaction],[data-url],[data-href],[onclick]");
  const disabled = el => el.matches(":disabled,[aria-disabled=true i]");
  const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  if (window !== window.top || location.origin !== origin) return fail("external");
  if (task.mode !== "send" || document.hasFocus()) return fail("interrupted");
  if (find('input[type=password],iframe[title*="captcha" i],iframe[title*="challenge" i]').length ||
      /challenge validation|verify you are human|sign in to apply/i.test(document.title) ||
      /\/(?:login|signin|register)\b/i.test(location.pathname)) return fail("login");

  // The UUID is not the advertised job number. Establish the relationship from
  // both the referring advert and the application's own job summary. Pin the
  // UUID for subsequent steps, including a receipt in a new document.
  const url = new URL(location.href);
  const path = /^\/job\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/application\/(smart-apply|confirmation\/success)\/?$/i.exec(url.pathname);
  if (!path || url.username || url.password || url.hash) return fail("mismatch");
  const applicationId = path[1];
  if (step !== "form" && task.applicationId !== applicationId) return fail("mismatch");
  function sameListing(raw) {
    if (!URL.canParse(raw)) return false;
    const u = new URL(raw);
    const match = /^\/job\/(?:[a-z0-9-]+\/[a-z0-9-]+-job)?([1-9]\d{5,11})\/?$/i.exec(u.pathname);
    return u.origin === origin && !u.username && !u.password && match?.[1] === task.listing &&
      ![...u.searchParams].some(([k, v]) => /^(?:(?:job|listing|vacancy)[_-]?id|job)$/i.test(k) && v !== task.listing);
  }
  if (step === "receipt") {
    // The confirmation page can also recommend unrelated jobs. Only the
    // Applied summary for the original job counts, never the URL alone.
    const success = path[2] === "confirmation/success" && url.searchParams.get("userFlow") === "ApplyExpress" &&
      find('h1,[role=heading]').some(el => /^application sent[!.]?$/.test(label(el)));
    const applied = success && find('main *').some(el => {
      if (label(el) !== "applied") return false;
      for (let card = el.parentElement; card && !card.matches("main,body"); card = card.parentElement) {
        const lines = card.innerText.split(/\n/).map(norm).filter(Boolean);
        if (lines.length > 6) break;
        if (lines.includes(norm(task.company)) && lines.includes(norm(task.title)) &&
            all('a[href]', card).filter(a => a.pathname.startsWith("/job/")).every(a => sameListing(a.href))) return true;
      }
      return false;
    });
    return { confirmed: !!applied };
  }
  if (path[2] !== "smart-apply" || !sameListing(document.referrer) || url.searchParams.size > 1 ||
      [...url.searchParams].some(([k, v]) => k !== "locale" || !/^en(?:[-_](?:gb|ie))?$/i.test(v))) return fail("mismatch");
  const links = all("main a[href]").filter(a => /^\/job\//i.test(a.pathname) || label(a) === norm(task.title));
  if (links.some(a => !sameListing(a.href))) return fail("mismatch");
  const submitters = find('button,[role=button],input[type=submit],a[href]').filter(el =>
    el.matches('[data-testid="submit-button"],input[type=submit]') || /^(?:apply(?: now)?|(?:send|submit) (?:your |my )?application)$/.test(label(el)));
  if (/\b(?:already applied|application (?:already |has been )?(?:sent|submitted)|this job has expired|vacancy is closed)\b/i.test(document.body.innerText)) return fail("closed");
  const [main] = find("main");
  if (step === "form" && (!main || !links.length || !submitters.length)) return globalThis.__jobsExtraInstructions() ? fail("advert") : waiting;
  if (!main || find("main").length !== 1 || !links.some(a => {
    const card = a.closest("article");
    return visible(a) && label(a) === norm(task.title) && card && !card.querySelector("input,select,button") &&
      card.innerText.split(/\n/).some(line => norm(line) === norm(task.company));
  })) return fail("mismatch");
  const { actionMatches, generatedText } = globalThis.__jobsExtraInstructions;
  // innerText misses alternative names, inline images and generated words.
  // Check each caption in its own context, including non-button descendants.
  function captionsMatch(root, expected) {
    const nodes = root.querySelectorAll("*");
    return nodes.length <= 512 && [root, ...nodes].every(el => !el.shadowRoot && actionMatches(el, expected(el)));
  }
  const submit = submitters[0];
  if (submitters.length !== 1 || !isButton(submit) || !main.contains(submit) || submit.dataset.testid !== "submit-button" ||
      label(submit) !== "send application" || !actionMatches(submit, /^send application$/)) return fail("destination");

  // The two file destinations can share a single hidden picker outside main.
  // Attribute actions by their position between the visible section headings.
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  const labels = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (text(node.data) && visible(node.parentElement)) labels.push(node);
  }
  const cvLabels = labels.filter(n => /^cv(?:\s*\*)?$/i.test(text(n.data)));
  const otherLabels = labels.filter(n => /^supporting files(?:\s*\(?optional\)?)?$/i.test(text(n.data)));
  const [cvLabel] = cvLabels;
  const [otherLabel] = otherLabels;
  const area = otherLabel?.parentElement.closest("article");
  if (cvLabels.length !== 1 || otherLabels.length !== 1 || !area ||
      !area.contains(cvLabel) || !before(cvLabel, otherLabel) || !before(area, submit)) return fail("form");
  const inCv = el => area.contains(el) && before(cvLabel, el) && before(el, otherLabel);
  const inOther = el => area.contains(el) && before(otherLabel, el);
  const otherText = labels.filter(n => n === otherLabel || inOther(n)).map(n => text(n.data)).join(" ");
  if (!/^supporting files\s*\(?optional\)?(\s|$)/i.test(otherText) || /\*|\b(?:required|mandatory)\b/i.test(otherText)) return fail("question");
  const pickerLabel = /^(?:add|attach|upload|choose|select|browse)(?: (?:a |your |new )?(?:cv|file|document))?$/;
  const cvCaption = { test: s => /^cv(?:\s*\*)?$/.test(s) || pickerLabel.test(s) };
  const supportingCaption = { test: s => /^(?:supporting files?(?:\s*\(?optional\)?)?|cover(?:ing)? letter)$/.test(s) ||
    (pickerLabel.test(s) && !/\bcv\b/.test(s)) };
  const fileKeys = el => [el.id, el.getAttribute("name")].join(" ")
    .replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, " ").toLowerCase().split(/[\s.\[\]_:\d-]+/);
  const cvKey = /^(?:cv|resume|curriculum|vitae)$/;
  const supportingKey = /^(?:extra|support(?:ing)?|cover(?:ing)?(?:letters?)?|letters?)$/;
  const conflicts = (el, supporting) => fileKeys(el).some(s =>
    /^(?:account|profile|portfolio)$/.test(s) || (supporting ? cvKey : supportingKey).test(s));
  // The shared input can live outside both slots. Check the headings and
  // groups themselves for a conflicting destination or a new requirement.
  const slotNodes = area.querySelectorAll("*");
  if (slotNodes.length > 512) return fail("question");
  for (const el of [area, ...slotNodes]) {
    const supporting = inOther(el) || el.contains(otherLabel);
    if (el.shadowRoot || (supporting ? /[\p{L}*]/u : /\p{L}/u).test(generatedText(el)) ||
        (supporting && el.matches('[aria-required]:not([aria-required=false i])'))) return fail("question");
    if (el.closest("article") !== area || (el.contains(cvLabel) && el.contains(otherLabel)) ||
        (!supporting && !inCv(el) && !el.contains(cvLabel))) continue;
    if (conflicts(el, supporting)) return fail("attachment");
    if (!el.closest("button,input,label,[role=menu],[role=button]") &&
        !actionMatches(el, supporting ? supportingCaption : cvCaption)) return fail("attachment");
  }
  const cvButtons = find("button", area).filter(el => inCv(el) && isButton(el) && pickerLabel.test(label(el)));
  const picker = cvButtons.length === 1 ? cvButtons[0] : null;
  // Only this exact picker has a known caption. Its other hints, and
  // every control outside the verified slot, still have to pass.
  if (picker && !actionMatches(picker, pickerLabel)) {
    return fail(picker.matches("[aria-description],[aria-describedby],[aria-details]") ? "advert" : "question");
  }
  const extraInstructions = globalThis.__jobsExtraInstructions([], picker);

  const dialogs = find('dialog,[role=dialog],[role=alertdialog],[aria-modal=true i]');
  if ((step !== "confirmDelete" && dialogs.length) || find('form,textarea,[role=checkbox],[role=switch],[role=combobox],[role=listbox],[contenteditable=true]').length ||
      /\b(?:I (?:agree|confirm|declare|certify|consent)|by (?:clicking|pressing|submitting) .{0,100}\b(?:agree|accept|confirm|consent|declare))\b/i.test(text(main.innerText))) return fail("question");
  if (find('[aria-busy=true i],progress,[role=progressbar]', main).length) return extraInstructions ? fail("advert") : waiting;

  // Only a closed set of complete, unambiguous Yes/No prompts is supported.
  // Require readable selection state. A colour or the section's Ready badge
  // alone cannot prove which answer the site will submit.
  const wording = prompt => prompt.replace(/^\d+\s*[.)]\s*/, "").replace(/\s*\?\s*\*?$/, "").trim();
  function questionKey(prompt) {
    const q = wording(prompt);
    if (/^(?:are you (?:legally )?(?:eligible|entitled|authorised|authorized|permitted) to work|do you (?:currently )?have (?:the )?right to work) in (?:the )?(?:uk|united kingdom|northern ireland)(?: without (?:visa )?sponsorship)?$/.test(q)) return "ukWork";
    if (/^(?:do|will|would) you (?:need|require) visa sponsorship(?: to work in (?:the )?(?:uk|united kingdom|northern ireland))?$/.test(q)) return "sponsorship";
    if (/^do you (?:have|hold) a full driving licen[cs]e$/.test(q)) return "fullLicence";
    return null;
  }
  function choice(el) {
    if (el.matches("[form],[formaction],[data-url],[data-href],[onclick]") || el.closest("a,form")) return null;
    if (el.matches("input[type=radio]")) {
      const labels = [...el.labels].filter(visible);
      if (labels.length !== 1 || !el.name || !panel.contains(labels[0])) return null;
      return { el, name: label(labels[0]), checked: el.checked };
    }
    if (!visible(el) || (!isButton(el) && !el.matches('[role=radio]'))) return null;
    const states = ["aria-checked", "aria-pressed", "aria-selected", "data-state", "data-selected"]
      .filter(key => el.hasAttribute(key)).map(key => el.getAttribute(key));
    const yes = states.length && states.every(v => ["true", "checked", "on"].includes(v));
    if (!states.length || (!yes && !states.every(v => ["false", "unchecked", "off"].includes(v)))) return null;
    return { el, name: label(el), checked: yes };
  }
  const headings = find("h2,h3,[role=heading]", main).filter(el => label(el) === "additional questions");
  const panel = headings[0]?.closest("article");
  function readQuestions() {
    if (!headings.length) return /\badditional questions\b/i.test(main.innerText) ? null : [];
    if (headings.length !== 1 || !panel || panel.contains(submit)) return null;
    const choices = all('input[type=radio],button,[role=button],[role=radio]', panel)
      .filter(el => !el.querySelector('input[type=radio]'));
    if (![2, 4].includes(choices.length)) return null;
    let rest = norm(panel.innerText).replace(/^additional questions\s*(?:ready|action required)?\s*/, "");
    const questions = [];
    for (let i = 0; i < choices.length; i += 2) {
      const [a, b] = choices.slice(i, i + 2).map(choice);
      const prompt = /^([^?]+\?\s*\*?)\s*(yes|no)\s*(yes|no)\s*/.exec(rest);
      if (!a || !b || !prompt || a.name !== prompt[2] || b.name !== prompt[3] || a.name === b.name ||
          (a.checked && b.checked) || a.el.type !== b.el.type || a.el.name !== b.el.name ||
          (a.el.name && questions.some(q => q.yes.name === a.el.name))) return null;
      const key = questionKey(prompt[1]);
      if (!key || questions.some(q => q.key === key)) return null;
      const [yes, no] = a.name === "yes" ? [a, b] : [b, a];
      questions.push({ key, prompt: text(prompt[1]), yes: yes.el, no: no.el, selected: yes.checked ? true : no.checked ? false : null });
      rest = rest.slice(prompt[0].length);
    }
    // Bind alternate captions to this pair, not to any supported question.
    // Two prompts on the same panel can require opposite answers.
    const owns = (option, el) => option.contains(el) || [...option.labels || []].some(label => label.contains(el));
    function expected(el) {
      for (const q of questions) {
        if (owns(q.yes, el)) return /^yes$/;
        if (owns(q.no, el)) return /^no$/;
      }
      if (el.contains(headings[0]) || headings[0].contains(el) ||
          questions.filter(q => el.contains(q.yes) || el.contains(q.no)).length > 1) return /^additional questions$/;
      const q = questions.find(q => before(el, q.yes) || before(el, q.no));
      return { test: value => q && wording(value) === wording(q.prompt) };
    }
    return !rest && captionsMatch(panel, expected) ? questions : null;
  }
  const questions = readQuestions();
  if (!questions) return fail("question");
  const choices = questions.flatMap(q => [q.yes, q.no]);
  if (all('[role=radio],input[type=radio]', main).some(el => !choices.includes(el))) return fail("question");
  const signature = JSON.stringify(questions.map(q => [q.key, q.prompt]));

  // Never rewrite account details, infer a country from job preferences, or
  // answer another question. Compare the displayed dialling code explicitly.
  const controls = all('input:not([type=hidden],[type=file],[type=radio]),select,textarea', main);
  function field(name, type) {
    return controls.find(el => el.type === type && visible(el) &&
      norm(el.getAttribute("aria-label") || [...el.labels].map(l => l.innerText).join(" ")).replace(/\s*\*$/, "") === name);
  }
  const first = field("first name", "text");
  const last = field("last name", "text");
  const email = field("email address", "text") || field("email address", "email");
  const country = field("country code", "select-one");
  const phone = field("phone number", "tel");
  if (controls.length !== 5) return fail("question");
  const fields = [first, last, email, country, phone];
  const fits = el => el === country || (el.value.length >= el.minLength && (el.maxLength < 0 || el.value.length <= el.maxLength));
  if (!fields.every(el => el && text(el.value) && el.validity.valid && fits(el)) || !email.disabled ||
      ![first, last, country, phone].every(el => el.required && !el.disabled)) return fail("contact");
  const code = /\+(\d{1,3})\b/.exec(country.selectedOptions[0]?.text || "")?.[1] ||
    /^\+?(\d{1,3})$/.exec(country.value)?.[1];
  function international(value) {
    if (!code || !/^[+\d\s().-]+$/.test(value)) return null;
    const number = value.replace(/[\s().-]/g, "").replace(/^00/, "+");
    if (number.startsWith("+")) return number.startsWith("+" + code) ? number : null;
    if (!/^\d{7,14}$/.test(number)) return null;
    return "+" + code + number.replace(/^0/, "");
  }
  function matches(contact) {
    const number = international(phone.value);
    return norm(first.value + " " + last.value) === norm(contact.name) && norm(email.value) === norm(contact.email) &&
      !!number && number === international(contact.phone) && (code === "44" || /^(?:\+|00)/.test(text(contact.phone)));
  }

  const stage = globalThis.__jobsNIApplication;
  const action = 'button,[role=button],[role=menuitem]';
  const buttons = find(action, main).filter(el => !choices.includes(el) &&
    !(step === "remove" && el.closest('[role=menu]')) &&
    !(step === "confirmDelete" && dialogs.some(dialog => dialog.contains(el))));
  const filePattern = /[^.\s]\.(?:pdf|docx?|rtf|odt|txt)\b/i;
  const fileLabels = labels.filter(n => filePattern.test(n.data));
  const menuHint = /^(?:(?:(?:more|cv|file|attachment|open) )?(?:options|actions|menu)|more|cv|supporting files?|file|attachment|[⋮⋯…]|\.\.\.)$/;
  function menuContext(node, root) {
    for (let el = node; el && el !== root; el = el.parentElement) {
      if (!actionMatches(el, menuHint)) return false;
    }
    return true;
  }
  function attachment(node) {
    const card = node.parentElement.closest("article");
    if (!card || card === area || !area.contains(card) || !before(cvLabel, card)) return null;
    const menus = buttons.filter(b => card.contains(b) && b.getAttribute("aria-haspopup") === "menu");
    const menu = menus[0];
    if (menus.length !== 1 || !isButton(menu)) return null;
    const name = label(menu);
    if ((name ? !menuHint.test(name) : !menu.hasAttribute("aria-labelledby")) ||
        !menuContext(menu, area) || /\b(?:profile|account|permanently)\b/i.test(card.innerText)) return null;
    const uploaded = labels.some(n => card.contains(n) && /^uploaded(?:\s|$)/i.test(text(n.data))) &&
      !/\b(?:failed|error|pending|uploading|not uploaded)\b/i.test(card.innerText);
    return { name: text(node.data), card, menu, uploaded };
  }
  const cvFiles = fileLabels.filter(inCv);
  const otherFiles = fileLabels.filter(inOther);
  const cv = cvFiles.length === 1 && attachment(cvFiles[0]);
  const other = otherFiles.length === 1 && attachment(otherFiles[0]);
  if (fileLabels.length !== Number(!!cv) + Number(!!other) || (other && !stage?.letter)) return fail("saved");
  // A failed upload on the original file is a saved-CV problem. An
  // upload that we just started may still be in progress.
  const original = step === "form" || (!stage?.cv && !stage?.removed);
  if (original && cv && !cv.uploaded) return fail("saved");
  if (extraInstructions) return fail("advert");
  const addButtons = buttons.filter(el => inOther(el) && isButton(el) && label(el) === "add");
  const add = addButtons[0];
  if (add && !actionMatches(add, /^add(?: (?:a |your )?(?:supporting file|file|document|cover(?:ing)? letter))?$/)) return fail("question");
  if (cvButtons.length > 1 || addButtons.length > 1 || (picker && (!buttons.includes(picker) || cv)) ||
      buttons.some(b => ![submit, cv?.menu, other?.menu, picker, add].includes(b))) return fail("question");
  const inputs = all("input[type=file]");
  function safeInput(el) {
    return el.type === "file" && !el.form && !el.hasAttribute("form") && !el.multiple && !disabled(el) && !el.required &&
      (!el.id || document.querySelectorAll("#" + CSS.escape(el.id)).length === 1) &&
      el.validity.valid && !el.matches('[aria-invalid]:not([aria-invalid=false i],[aria-invalid=""])') &&
      !el.matches("[aria-description],[aria-describedby],[aria-details],[aria-labelledby]") &&
      (!el.hasAttribute("aria-required") || norm(el.getAttribute("aria-required")) === "false") &&
      (main.contains(el) ? inCv(el) || inOther(el) : !visible(el));
  }
  if (!inputs.length || inputs.length > 2 || inputs.some(el => !safeInput(el))) return fail("attachment");
  const cvInputs = inputs.filter(inCv);
  const external = inputs.filter(el => !main.contains(el));
  // After deletion, some layouts mount a new input directly in the CV slot.
  // A lone external picker is usable only via the verified button for a slot.
  if (cvInputs.length > 1 || external.length > 1 || (inputs.length === 2 && cvInputs.length !== 1)) return fail("attachment");
  const input = cvInputs[0] || external[0];
  const extra = inputs.find(inOther) || external[0];
  // A shared picker must be neutral. A CV-only picker can never receive
  // a letter, even if the supporting-files button also opens it.
  function acceptsSlot(el, supporting) {
    if (!el) return false;
    const slot = supporting ? supportingKey : cvKey;
    const generic = /^(?:(?:files?|documents?|attachments?)(?:input|picker|upload)?|input|picker|upload|application|applicant|candidate)$/;
    if (fileKeys(el).some(s => s && !generic.test(s) && !slot.test(s))) return false;
    const expected = supporting ? supportingCaption : cvCaption;
    if (!actionMatches(el, expected) || [...el.labels].some(label => !captionsMatch(label, () => expected))) return false;
    for (let node = el.parentElement; node && node !== area && !node.contains(main); node = node.parentElement) {
      if (conflicts(node, supporting) || !actionMatches(node, expected)) return false;
      if (!main.contains(el) && node === el.parentElement && !node.querySelector("button,[role=menu]") &&
          text(node.innerText) && !expected.test(label(node))) return false;
      if (node.matches("fieldset") && all(":scope > legend", node).some(legend =>
        !expected.test(label(legend)) || !captionsMatch(legend, () => expected))) return false;
    }
    return true;
  }
  const supportsLetter = acceptsSlot(extra, true);
  if (!acceptsSlot(input, false) || (extra && extra !== input && !supportsLetter)) return fail("attachment");
  const slots = new Map(inputs.map(el => [el, [el.parentElement, inCv(el), inOther(el), el.id, el.name, el.ariaLabel, el.title, ...el.labels]]));
  // Only the pending input may contain the file we just assigned. A
  // single-file picker can still contain a longer scripted FileList.
  const pendingFile = (step === "fill" || step === "letter") && data.pendingFile;
  const exact = (el, file) => el.files.length === 1 && el.files[0] === file;
  const selected = inputs.filter(el => el.files.length && !(pendingFile && el === data.chosen));
  function formatOf(el) {
    if (!el) return null;
    const accepts = el.accept.toLowerCase().split(",").map(s => s.trim());
    if (accepts.some(s => [".pdf", "application/pdf"].includes(s))) return "pdf";
    return accepts.some(s => [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(s)) ? "docx" : null;
  }
  const format = formatOf(input);
  if (!format) return fail("attachment");
  if (!cv && !picker && !inCv(input)) return ["upload", "validate"].includes(step) ? waiting : fail("attachment");
  const letter = (add || other) && supportsLetter ? formatOf(extra) : null;
  const spec = { cv: format, field: letter ? "optional" : "absent", letter, replaceCv: !!cv };
  // The recorded page intentionally shows this one error while the CV
  // slot is empty. No other validation error is safe to overlook.
  if (find('[aria-invalid=true i],[role=alert]', main).some(el =>
    !(!cv && inCv(el) && /^please upload your cv file[.!]?$/.test(label(el))) &&
    (el.matches("[aria-invalid=true i]") || text(el.innerText)))) return fail("form");

  if (step === "form") {
    if (selected.length || other) return fail("saved");
    if (cv && !task.allowCvDeletion) return fail("deletion");
    if (cv && disabled(submit) && !questions.some(q => q.selected === null)) return fail("form");
    globalThis.__jobsNIApplication = { id: task.id, url: url.href, submit, fields, original: cv, spec, picker, add, slots, signature, clicked: new Set() };
    return { spec, applicationId, questions: questions.map(q => q.key) };
  }
  if (stage?.id !== task.id || stage.url !== url.href || stage.submit !== submit ||
      fields.some((el, i) => el !== stage.fields[i])) return fail("mismatch");
  if (signature !== stage.signature) return fail("question");
  if (format !== stage.spec.cv || (stage.needsLetter && letter !== stage.spec.letter)) return fail("attachment");
  // Recheck the inspected destinations across actions and queued handlers.
  // Only deletion can expose a new input directly in the empty CV slot.
  const mounting = step === "upload" && stage.removed && !cv && inCv(input);
  if (!mounting && slots.size !== stage.slots.size) return fail("attachment");
  for (const [el, identity] of slots) {
    const prior = stage.slots.get(el);
    if (mounting && el === input && !prior) continue;
    if (!prior || prior.length !== identity.length || identity.some((part, i) => part !== prior[i])) return fail("attachment");
  }
  const unchanged = (one, two) => one && two && one.card === two.card && one.menu === two.menu && one.name === two.name;
  // Export can take a while. Recheck the slots before answering questions
  // and again while the menu and confirmation are open, before losing a CV.
  if (original) {
    if (letter !== stage.spec.letter || stage.add !== add || stage.picker !== picker ||
        (task.letterRequested && (!add || disabled(add)))) return fail("attachment");
    if (selected.length || (cv ? !unchanged(stage.original, cv) : stage.original)) return fail("saved");
  }
  const answers = step === "answers" ? data.answers : stage.answers;
  if (questions.some(q => typeof answers?.[q.key] !== "boolean" ||
      (q.selected !== null && q.selected !== answers[q.key]))) return fail("answers");
  if (step === "answers") {
    stage.answers = answers;
    return { verified: true };
  }
  if (!matches(["edit", "answer"].includes(step) ? data.contact : stage.contact)) return fail("contact");
  const pending = questions.find(q => q.selected === null);
  if (step === "answer") {
    if (!pending) return disabled(submit) && cv ? waiting : { answered: true };
    if (stage.clicked.has(pending.key)) return waiting;
    const option = answers[pending.key] ? pending.yes : pending.no;
    if (disabled(option)) return fail("answers");
    stage.clicked.add(pending.key);
    option.click();
    return waiting;
  }
  if (pending || (panel && /action required/i.test(panel.innerText))) return fail("answers");

  if (step === "edit") {
    if (stage.contact || data.spec.replaceCv !== !!cv || data.spec.field !== spec.field ||
        data.spec.cv !== format || (data.spec.letter ?? null) !== letter) return fail("mismatch");
    stage.contact = data.contact;
    if (!cv) return { spec };
    if (disabled(cv.menu) || norm(cv.menu.getAttribute("aria-expanded")) === "true") return fail("saved");
    stage.prior = new Set(find(action + ',dialog,[role=dialog],[role=alertdialog],[aria-modal=true i],[role=menu]'));
    cv.menu.click();
    return { menu: true };
  }

  // On this page the exact three-item menu opens a separate confirmation.
  // A generic Delete elsewhere (particularly a profile action) is never used.
  if (step === "remove" || step === "confirmDelete") {
    if (!task.allowCvDeletion || !stage.prior || stage.removed || stage.cv || !cv || other || disabled(cv.menu)) return fail("saved");
    const deleteLabel = /^delete(?: (?:file|cv))?$/;
    if (step === "remove") {
      if (stage.deleteRequested) return fail("saved");
      const id = cv.menu.getAttribute("aria-controls");
      const menus = find('[role=menu]').filter(el => !stage.prior.has(el));
      const menu = id ? document.getElementById(id) : menus.length === 1 ? menus[0] : null;
      if (!menu || !visible(menu)) return waiting;
      if (stage.prior.has(menu) || menu.contains(submit) || !menu.matches('[role=menu]') ||
          (id && document.querySelectorAll("#" + CSS.escape(id)).length !== 1) ||
          (!id && !cv.card.contains(menu) && (!cv.menu.id || menu.getAttribute("aria-labelledby") !== cv.menu.id)) ||
          (menu.hasAttribute("aria-labelledby") && menu.getAttribute("aria-labelledby") !== cv.menu.id) ||
          norm(menu.innerText) !== "preview download delete") return fail("saved");
      const items = find(action, menu).filter(el => label(el) === "delete");
      const button = items[0];
      if (items.length !== 1 || (!isButton(button) && !button.matches('[role=menuitem]')) ||
          disabled(button) || button.closest("a,form") || button.matches("[href],[form],[formaction],[data-url],[data-href]") ||
          !menuContext(button.parentElement, menu.parentElement) || !actionMatches(button, deleteLabel)) return fail("saved");
      stage.deleteRequested = { menu, button };
      button.click();
      return { confirm: true };
    }
    if (!stage.deleteRequested) return fail("saved");
    const { menu, button } = stage.deleteRequested;
    if ((menu.isConnected && !actionMatches(menu, menuHint)) ||
        (button.isConnected && !actionMatches(button, deleteLabel))) return fail("saved");
    if (!dialogs.length) return waiting;
    const [dialog] = dialogs;
    const buttons = find("button", dialog);
    const yes = buttons.filter(el => label(el) === "yes, delete");
    const no = buttons.filter(el => label(el) === "no, keep");
    if (dialogs.length !== 1 || dialog.contains(submit) || dialog.contains(cv.card) || stage.prior.has(dialog) ||
        norm(dialog.innerText) !== "are you sure you want to delete the file? yes, delete no, keep" ||
        yes.length !== 1 || !isButton(yes[0]) || disabled(yes[0]) ||
        buttons.length !== 2 || no.length !== 1 ||
        !captionsMatch(dialog, el => yes[0].contains(el) ? /^yes, delete$/ : no[0].contains(el) ? /^no, keep$/ :
          /^are you sure you want to delete the file\?$/)) return fail("saved");
    stage.removed = true;
    yes[0].click();
    return { removed: true };
  }
  if (step === "upload") {
    if (!stage.removed || selected.length || stage.add !== add) return fail("saved");
    if (cv) return unchanged(stage.original, cv) ? waiting : fail("saved");
    stage.picker = picker;
    stage.slots = slots;
    return { spec };
  }

  // Only use a picker explicitly wired to this action. When NIJobs reuses
  // the hidden input, intercept the native file-dialog click synchronously.
  // The app's own handler still selects the matching destination.
  function choose(button, targetInput, letter) {
    if (!button) return !letter && inCv(input);
    if (disabled(button) || (letter ? inCv(targetInput) : inOther(targetInput))) return false;
    let target;
    let count = 0;
    const intercept = event => {
      if (event.target.matches('input[type=file]')) {
        event.preventDefault();
        target = event.target;
        count++;
      }
    };
    document.addEventListener("click", intercept, true);
    try { button.click(); } finally { document.removeEventListener("click", intercept, true); }
    return count === 1 && target === targetInput && targetInput.isConnected && !targetInput.disabled && !document.hasFocus() &&
      url.href === location.href && submit.isConnected && fields.every(el => el.isConnected) && matches(stage.contact);
  }
  async function attach(packet, letter) {
    const target = letter ? extra : input;
    if (!target || !packet?.name?.endsWith("." + (letter ? spec.letter : format)) || !packet.data) return fail("attachment");
    if (!data.chosen) {
      if (!choose(letter ? add : picker, target, letter)) return fail("attachment");
      if (!await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
      // Run the same checks on the live picker, slot and surrounding page
      // after both click handlers. The DOM reference stays in this world.
      return niJobsApplication(task, step, { ...data, chosen: target });
    }
    if (data.chosen !== target) return fail("attachment");
    if (pendingFile) {
      if (!exact(target, pendingFile)) return fail("attachment");
      stage[letter ? "letter" : "cv"] = { input: target, file: pendingFile };
      target.dispatchEvent(new Event("change", { bubbles: true }));
      return { filled: true };
    }
    const bytes = Uint8Array.from(atob(packet.data), c => c.charCodeAt(0));
    const file = new File([bytes], packet.name, { type: packet.type });
    const files = new DataTransfer();
    files.items.add(file);
    target.files = files.files;
    if (!exact(target, file)) return fail("attachment");
    target.dispatchEvent(new Event("input", { bubbles: true }));
    if (!await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
    // A queued input handler may have replaced the slot, appended another
    // file or revealed instructions before change starts the upload.
    return niJobsApplication(task, step, { ...data, pendingFile: file });
  }
  if (step === "fill") {
    if (data.needsLetter && (!letter || letter !== stage.spec.letter)) return fail("attachment");
    if (cv || other || selected.length || stage.cv || stage.picker !== picker || stage.add !== add ||
        (stage.original && !stage.removed) || (data.needsLetter && !add)) return fail("saved");
    stage.needsLetter = data.needsLetter;
    return attach(data.cv, false);
  }

  // A hidden input may be cleared after the site uploads its File. Require
  // a fresh, completed upload in the right card, not just a selected file.
  if (!stage.cv) return fail("attachment");
  for (const el of selected) {
    // A shared picker holds the most recently attached file.
    const supporting = el === stage.letter?.input;
    const expected = supporting ? stage.letter : stage.cv;
    if (el !== expected.input || el !== (supporting ? extra : input) || !exact(el, expected.file)) return fail("attachment");
  }
  if (cv && (cv.name !== stage.cv.file.name || cv.card === stage.original?.card)) return fail("attachment");
  if (!cv?.uploaded || disabled(submit) || !/\bready\b/i.test(area.innerText) || /action required/i.test(area.innerText)) return waiting;
  if (stage.verifiedCv && !unchanged(stage.verifiedCv, cv)) return fail("attachment");
  if (stage.needsLetter && !stage.letter) {
    if (other || !add || add !== stage.add) return fail("attachment");
    if (step === "validate") {
      stage.verifiedCv = cv;
      return { waiting: true, needsLetter: true };
    }
    if (step !== "letter" || !stage.verifiedCv || data.letter?.name === cv.name) return fail("attachment");
    return attach(data.letter, true);
  }
  if (stage.letter) {
    if (other && other.name !== stage.letter.file.name) return fail("attachment");
    if (!other?.uploaded) return waiting;
  } else if (other) return fail("saved");

  if (step === "validate") {
    stage.verifiedCv = cv;
    stage.verifiedLetter = other;
    stage.valid = true;
    return { valid: true };
  }
  if (step !== "submit" || !stage.valid || (other && !unchanged(stage.verifiedLetter, other))) return fail("attachment");
  delete globalThis.__jobsNIApplication;
  submit.click();
  return { clicked: true };
}
