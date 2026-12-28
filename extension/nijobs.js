// Injected only into the top frame of the extension's own tab, in Chrome's
// isolated world. executeScript serialises the function, so keep helpers local.
// This code never receives a Jobs token, runs page scripts or visits My Account.
export async function niJobsStep(task, step, data) {
  const origin = "https://www.nijobs.com";
  const fail = reason => ({ reason });
  const text = value => String(value || "").replace(/\s+/g, " ").trim();
  const normal = value => text(value).toLowerCase();
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const find = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
  const labelOf = el => normal(el.innerText || el.value || el.getAttribute("aria-label") || el.title);
  const jobKey = /^(?:(?:job|listing|vacancy)[_-]?id|job)$/i;
  const applyLabel = /^(?:send (?:my |your )?application|submit (?:my |your )?application|apply(?: now| for this job)?)$/;
  const fileName = /\.(?:pdf|docx?|rtf|odt|txt)\b/i;
  const examining = step === "inspect" || step === "form";
  const validating = step === "validate" || step === "submit";

  function address(raw) {
    if (typeof raw !== "string") return null;
    let url;
    try { url = new URL(raw, location.href); } catch { return null; }
    if (url.origin !== origin || url.username || url.password) return null;
    const path = url.pathname.toLowerCase().replace(/\/$/, "");
    const advert = path.match(/^\/job\/(?:[a-z0-9-]+\/[a-z0-9-]+-job)?([1-9]\d{5,11})(\/apply)?$/);
    const application = path.match(/^\/(?:candidate\/)?(?:apply|application-form|applications?)(?:\/(\d+))?(?:\/(?:form|apply|submit|confirmation|success))?$/);
    if (!advert && !application) return null;
    const ids = [advert?.[1], application?.[1]].filter(Boolean);
    for (const [k, v] of url.searchParams) {
      if (jobKey.test(k)) ids.push(v);
      else if (/url|redirect|return|destination|target/i.test(k) || /https?:|\/\//i.test(v)) return null;
    }
    if (ids.some(id => id !== task.listing)) return null;
    return { advert: !!advert && !advert[2], form: /\/application-form(?:\/\d+)?$|\/form$/.test(path), bound: !!ids.length, url: url.href };
  }

  if (window.top !== window || location.origin !== origin) return fail("external");
  const here = address(location.href);
  if (!here || !here.bound) return fail(/login|sign-?in|register/i.test(location.pathname) ? "login" : "mismatch");
  const success = find('h1,h2,h3,p,[role=status],[role=alert],[aria-live],[data-testid="application-success"]')
    .some(el => {
      const message = normal(el.innerText).replace(/[.!]$/, "");
      if (/^thank you for (?:your application|applying)$/.test(message)) return true;
      const sent = /^(?:your |the )?application (?:has been |was )?(?:successfully )?(?:sent|submitted|received)(?: successfully)?(?: to (.+))?$/.exec(message);
      return sent && (!sent[1] || sent[1] === normal(task.company));
    });
  if (step === "receipt") {
    // A fresh message on the original page or a confirmation page for this listing.
    return { confirmed: success && (globalThis.__jobsNIReceipt === task.id || !find("form").some(f => f.querySelector('input[type="file"]'))) };
  }
  if (success || find("button,h1,h2,[role=alert]").some(el => /^(?:already applied|applied|you(?:'ve| have) already applied.*|(?:this )?(?:job|vacancy|listing) (?:has )?(?:expired|closed|is no longer available).*)$/i.test(text(el.innerText)))) return fail("closed");
  if (find('input[type=password],iframe[title*="challenge" i],iframe[title*="captcha" i]').length ||
      /challenge validation|verify you are human|sign in to apply/i.test(document.title)) return fail("login");
  if ((step === "inspect" || step === "continue") && !here.advert) return fail("mismatch");

  // The first document must be the actual advert. Match the employer, title
  // and normalised text of the assessed vacancy, even on a reused listing URL.
  let direct = false;
  let visibleText = [];
  const employers = () => find('[data-at="metadata-company-name"],[data-testid=company-name],[itemprop=hiringOrganization]');
  if (here.advert) {
    const postings = [];
    function collect(value) {
      if (Array.isArray(value)) value.forEach(collect);
      else if (value && typeof value === "object") {
        if ([value["@type"]].flat().includes("JobPosting")) postings.push(value);
        if (value["@graph"]) collect(value["@graph"]);
      }
    }
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { collect(JSON.parse(script.textContent)); } catch { /* unrelated structured data */ }
    }
    // executeScript serialises this function without imports. Mirror the
    // importer's str() then htmlToText() on JSON-LD, including its limited
    // entity set. Do not parse untrusted markup into the live document.
    const entities = {
      amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", ndash: "–", mdash: "—",
      hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", middot: "·", copy: "©", reg: "®", trade: "™",
    };
    function decode(value) {
      return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
        const key = entity.toLowerCase();
        if (key[0] !== "#") return Object.hasOwn(entities, key) ? entities[key] : match;
        const code = key[1] === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
      });
    }
    function plain(html) {
      if (typeof html !== "string") return "";
      let s = decode(html.trim());
      if (/&lt;\/?[a-z]/i.test(s) && !/<\/?[a-z]/i.test(s)) s = decode(s);
      // Both comparisons collapse whitespace, and the hash ignores bullets.
      return decode(s.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<li[^>]*>/gi, "\n• ").replace(/<\/li>/gi, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/?(p|div|section|article|h[1-6]|ul|ol|tr|table|header|footer|blockquote)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")).trim();
    }
    const post = postings[0];
    const title = post?.title ? plain(post.title) : find("h1")[0]?.innerText;
    const org = post?.hiringOrganization;
    const company = typeof org?.name === "string" ? decode(org.name) :
      typeof org === "string" ? org : employers()[0]?.innerText;
    if (postings.length > 1 || normal(title) !== normal(task.title) || normal(company) !== normal(task.company)) return fail("mismatch");
    if (post?.directApply === false || post?.directApply === "false") return fail("external");
    direct = post?.directApply === true;
    // A numeric partner URL can remain in the address bar while the advert
    // names its longer canonical URL. Both must identify this vacancy.
    for (const url of [post?.url, document.querySelector('link[rel="canonical"]')?.href]) {
      if (url && !address(url)?.advert) return fail("mismatch");
    }
    if (post?.validThrough) {
      const expiry = post.validThrough;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
      if (!Number.isFinite(Date.parse(expiry)) || (/^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry < today : Date.parse(expiry) < Date.now())) return fail("closed");
    }
    // Structured data can omit the application instructions at the end of the advert.
    const rendered = () => find('[itemprop=description],[data-at=job-ad-description],[data-testid=job-description],#job-description,#jobDescriptionText');
    const words = s => normal(s.replace(/•/g, " "));
    const value = words(post?.description ? plain(post.description) : rendered()[0]?.innerText ?? "");
    if (!value) return fail("advert");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
    visibleText = rendered();
    if (Array.from(hash, c => c.toString(16).padStart(2, "0")).join("") !== task.descriptionHash || location.href !== here.url ||
        !visibleText.length || visibleText.some(el => words(el.innerText) !== value)) return fail("advert");
  }
  // A stale structured listing must not overrule a different visible vacancy.
  const titles = [normal(task.title), "apply for " + normal(task.title)];
  const headings = find('h1,[role=heading][aria-level="1"]');
  const companies = employers();
  if (headings.some(el => !titles.includes(normal(el.innerText))) ||
      companies.some(el => normal(el.innerText) !== normal(task.company))) return fail("mismatch");
  // Losing either visible identifier after inspection is itself a change.
  const identity = [task.id, headings.length, companies.length].join(":");
  if (examining) globalThis.__jobsNIIdentity = identity;
  else if (identity !== globalThis.__jobsNIIdentity) return fail("mismatch");
  if (globalThis.__jobsExtraInstructions(visibleText)) return fail("advert");

  // Only the signed-in, direct advert's specific navigation control is safe
  // to continue. Some adverts render the same control in three places.
  const profile = find('[data-testid="menu-item-profile"]').length;
  const register = find('[data-testid="menu-item-register"]').length;
  if (register && !profile) return fail("login");
  const controls = find('button,a[href],[role=button],input[type=submit]');
  const resume = controls.filter(el => /^(?:continue|resume) (?:your )?application$/.test(labelOf(el)));
  const buttons = find('[data-testid="harmonised-apply-button"]');
  if (step === "continue" || (here.advert && (resume.length || buttons.length))) {
    const expected = resume.length ? "continue application" : "apply";
    if (!direct || !buttons.length || !profile || register ||
        document.querySelector('input[type=file]') || find('[role=dialog]').length ||
        controls.some(el => (applyLabel.test(labelOf(el)) || resume.includes(el)) && !buttons.includes(el)) ||
        !buttons.every(el => el.matches('button[type=button]') && !el.form && !el.closest("a,form") &&
          !el.matches(':disabled,[aria-disabled=true],[aria-haspopup],[formaction],[form],[onclick],[data-url],[data-href]') &&
          normal(el.innerText) === expected && (expected !== "apply" || el.querySelector("svg")) &&
          (!el.hasAttribute("aria-label") || normal(el.getAttribute("aria-label")) === expected))) return fail(resume.length ? "resume" : "open");
    if (step === "inspect") {
      globalThis.__jobsNIContinue = { id: task.id, url: here.url, button: buttons[0], expected };
      return { resume: true };
    }
    const saved = globalThis.__jobsNIContinue;
    if (step !== "continue" || task.mode !== "send" || document.hasFocus() || saved?.id !== task.id ||
        saved.url !== here.url || saved.button !== buttons[0] || saved.expected !== expected || globalThis.__jobsNIContinued) return fail("interrupted");
    delete globalThis.__jobsNIContinue;
    globalThis.__jobsNIContinued = true;
    buttons[0].click();
    return { continued: true };
  }
  const forms = [...document.forms].filter(f => visible(f) &&
    (f.querySelector('input[type="file"]') || find("button,input[type=submit]", f).some(b => applyLabel.test(labelOf(b)))));
  if (!forms.length && step === "inspect") {
    // Unrecognised Apply buttons can immediately send the saved CV.
    const actions = controls.filter(el => applyLabel.test(labelOf(el)) || /^(?:open )?application form$/.test(labelOf(el)));
    const links = actions.filter(el => el.tagName === "A" && !el.getAttribute("href").startsWith("#")).map(el => address(el.href));
    if (links.some(link => !link)) return fail("external");
    if (links.length && links.every(link => link.bound && link.form && link.url === links[0].url)) return { navigate: links[0].url };
    if (actions.length) return fail("open");
  }
  if (!forms.length) return examining ? { waiting: true } : fail("form");
  if (forms.length !== 1) return fail("form");
  const form = forms[0];
  const submits = find('button,input[type=submit]', form).filter(el => el.type === "submit");
  const submit = submits[0];
  if (submits.length !== 1 || submit.form !== form || !applyLabel.test(labelOf(submit))) return fail("destination");
  const destination = address(submit.hasAttribute("formaction") ? submit.formAction : form.action);
  const method = submit.hasAttribute("formmethod") ? submit.formMethod : form.method;
  const target = submit.getAttribute("formtarget") || form.target || document.querySelector("base")?.target || "_self";
  if (!destination || method !== "post" || target !== "_self") return fail("external");
  if (find('[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=listbox],[contenteditable=true]', form).length ||
      /\b(?:I (?:agree|confirm|declare|certify|consent)|by (?:clicking|pressing|submitting) .{0,90}\b(?:agree|accept|confirm|consent|declare))\b/i.test(text(form.innerText))) return fail("question");

  // Recognise a default attachment only inside this specific application.
  // A profile manager or an unrelated ellipsis elsewhere is never a target.
  function attachmentMenu() {
    const buttons = find('button[type=button]', form).filter(el =>
      el.getAttribute("aria-haspopup") === "menu" || /^(?:(?:(?:more|cv|file|attachment|open) )?(?:options|actions|menu)|more|…|\.\.\.)$/.test(labelOf(el)));
    const matches = [];
    for (const button of buttons) {
      for (let group = button.parentElement; group && group !== form; group = group.parentElement) {
        const label = [group.innerText, group.getAttribute("aria-label"), group.getAttribute("data-at"), button.getAttribute("aria-label")].join(" ");
        if (!fileName.test(group.innerText) || !/\b(?:cv|resume|curriculum vitae)\b/i.test(label)) continue;
        if (/\b(?:cover(?:ing)? letter|manage (?:my )?cvs?|delete|profile|account)\b/i.test(label) || group.contains(submit)) break;
        matches.push({ button, group });
        break;
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  const fields = new Map();
  const names = new Map();
  const fieldKey = value => normal(value).replace(/[*:()_-]|\b(?:optional|required|mandatory|your)\b/g, " ").replace(/\s+/g, " ").trim();
  const letterKey = /^(?:(?:upload|attach|add|write) (?:a )?)?cover(?:ing)? ?letter$/;
  const cvKey = /^(?:(?:upload|attach|add|choose) (?:a )?(?:new )?)?(?:cv|resume|curriculum vitae)$/;
  const references = (el, attr) => el.hasAttribute(attr)
    ? text(el.getAttribute(attr)).split(" ").map(id => text(document.getElementById(id)?.innerText)) : [];
  let bound = destination.bound;
  let required = false;
  let attachmentId = null;
  for (const el of form.elements) {
    if (el === submit || el.type === "button" || el.type === "fieldset") continue;
    if (el.type === "hidden") {
      if (jobKey.test(el.name)) {
        if (el.value !== task.listing) return fail("mismatch");
        bound = true;
      } else if (el.value && /^(?:(?:selected|default|uploaded)?(?:cv|resume|document|attachment)(?:id|key|fileid)?)$/i.test(el.name.replace(/[-_]/g, ""))) {
        if (attachmentId) return fail("saved");
        attachmentId = el.value;
      } else if (el.value && /cv|resume|cover.?letter|attachment|consent|declaration/i.test(el.name)) return fail("saved");
      continue;
    }
    const titles = references(el, "aria-labelledby");
    if (titles.includes("")) return fail("question");
    const labelled = titles.join(" ");
    const labels = text([...(el.labels || [])].map(l => l.innerText).join(" "));
    const label = normal(el.getAttribute("aria-label") || text(labelled) || labels || el.placeholder || el.name || el.id);
    const key = fieldKey(label);
    let kind;
    if (el.type === "file") {
      if (el.multiple) return fail("attachment");
      if (cvKey.test(key)) kind = "cv";
      else if (letterKey.test(key)) kind = "letter";
    } else if (el.type === "textarea" && letterKey.test(key)) kind = "letter";
    else if (["text", "email", "tel"].includes(el.type)) {
      if (/^(?:first ?name|given ?name|forename)$/.test(key)) kind = "first";
      if (/^(?:last ?name|surname|family ?name)$/.test(key)) kind = "last";
      if (/^(?:full ?name|name)$/.test(key)) kind = "name";
      if (/^e ?mail(?: ?address)?$/.test(key)) kind = "email";
      if (/^(?:phone|telephone|mobile|contact)(?: ?number)?$/.test(key)) kind = "phone";
    }
    if (!kind || fields.has(kind) || el.matches(":disabled,[aria-disabled=true]") || el.form !== form || !form.contains(el)) return fail("question");
    if (kind === "cv" || kind === "letter") {
      const pattern = kind === "cv" ? cvKey : letterKey;
      if ([labelled, labels, el.placeholder, el.title].some(s => text(s) && !pattern.test(fieldKey(s)))) return fail("question");
      const help = references(el, "aria-describedby");
      if (el.hasAttribute("aria-description")) help.push(el.getAttribute("aria-description"));
      // Only simple requirement markers are understood. A limit, prohibition
      // or an additional task in the field's accessible help needs review.
      for (const hint of help) {
        const marker = /^(?:(?:(?:a|the|your) )?(.+?) (?:is )?)?(optional|required|mandatory)[.!]?$/.exec(normal(hint));
        if (!marker || (marker[1] && !pattern.test(marker[1]))) return fail("question");
      }
      if (kind === "letter") {
        const instructions = normal([label, labelled, labels, ...help].join(" "));
        required = el.required || el.getAttribute("aria-required") === "true" || /\*|\b(?:required|mandatory)\b/.test(instructions);
        if (required && /\boptional\b/.test(instructions)) return fail("question");
      }
    }
    names.set(el, el.name);
    fields.set(kind, el);
  }
  if (!bound) return fail("mismatch");
  const cv = fields.get("cv");
  const letter = fields.get("letter");
  const menu = attachmentMenu();
  const selected = !!menu || !!attachmentId;
  // Signed-in forms can show the account email as text instead of an input.
  const shownEmails = [...new Set(normal(form.innerText).match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/g) || [])];
  if (shownEmails.length > 1 || (!fields.has("email") && !shownEmails.length)) return fail("contact");
  const savedNames = find("*", form).filter(el => !el.childElementCount && /[\w)\]]\.(?:pdf|docx?|rtf|odt|txt)\b/i.test(el.innerText));
  if (savedNames.some(el => !menu?.group.contains(el))) return fail("saved");
  if (validating && find('[aria-busy=true],progress,[role=progressbar]', form).length) return { waiting: true };
  if (step === "upload" && (!cv || selected)) return { waiting: true };
  if (!cv && !selected) return fail("open");
  if (!validating && ((selected && !menu) || cv?.files.length || (letter?.type === "file" ? letter.files.length : letter?.value))) return fail("saved");
  function format(el) {
    if (!el) return null;
    if (el.type === "textarea") return "text";
    const accepts = el.accept.toLowerCase().split(",").map(s => s.trim());
    if (!el.accept || accepts.some(s => ["application/pdf", ".pdf", "*/*"].includes(s))) return "pdf";
    return accepts.some(s => [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(s)) ? "docx" : null;
  }
  const spec = { cv: format(cv), letter: format(letter), field: !letter ? "absent" : required ? "required" : "optional", replaceCv: selected };
  if ((cv && !spec.cv) || (letter && !spec.letter)) return fail("attachment");
  for (const field of [cv, letter]) {
    if (field?.name && [...form.elements].some(el => el !== field && el.name === field.name)) return fail("attachment");
  }
  if (examining) {
    globalThis.__jobsNIControls = names;
    return { spec };
  }
  if (task.mode !== "send" || document.hasFocus()) return fail("interrupted");

  function contactValues(contact) {
    const { name, email, phone } = contact;
    if (shownEmails.length && normal(shownEmails[0]) !== normal(email)) return null;
    const parts = text(name).split(" ");
    const values = { name, first: parts[0], last: parts.slice(1).join(" "), email, phone };
    const entries = new Map();
    for (const [kind, el] of fields) {
      if (kind === "cv" || kind === "letter") continue;
      const value = values[kind];
      if (el.value && normal(el.value) !== normal(value)) return null;
      if ((!value && el.required) || (!el.value && el.readOnly && value) || (el.maxLength >= 0 && value.length > el.maxLength)) return null;
      entries.set(el, el.value || value);
    }
    return entries;
  }

  if (step === "edit") {
    const original = globalThis.__jobsNIControls;
    if (original?.size !== names.size || [...names].some(([el, name]) => original.get(el) !== name)) return fail("mismatch");
    // Chrome omits null properties from the arguments to executeScript.
    if (spec.replaceCv !== data.spec.replaceCv || spec.field !== data.spec.field ||
        spec.letter !== (data.spec.letter ?? null) || spec.cv !== (data.spec.cv ?? null)) return fail("mismatch");
    if (!contactValues(data.contact)) return fail("contact");
    const stage = { id: task.id, url: location.href, form, submit, destination: destination.url, menu, attachmentId, fields,
      email: shownEmails[0], contact: data.contact, field: spec.field, letter: spec.letter, cv: spec.cv, names };
    globalThis.__jobsNIForm = stage;
    if (!menu) return { spec };
    if (menu.button.form !== form || menu.button.disabled || menu.button.closest("a") ||
        menu.button.getAttribute("aria-expanded") === "true") return fail("saved");
    stage.before = new Set(find('[role=menu],button,[role=menuitem]'));
    menu.button.click();
    return { menu: true };
  }

  const stage = globalThis.__jobsNIForm;
  if (!stage || stage.id !== task.id || stage.url !== location.href || stage.email !== shownEmails[0] || stage.form !== form || stage.submit !== submit ||
      stage.destination !== destination.url || stage.field !== spec.field || stage.letter !== spec.letter) return fail("mismatch");
  for (const key of ["name", "first", "last", "email", "phone", "letter"]) {
    if (stage.fields.get(key) !== fields.get(key)) return fail("mismatch");
  }
  for (const [el, name] of stage.names) {
    if (el.name !== name) return fail("mismatch");
  }
  if (step === "remove") {
    if (!menu || stage.menu?.button !== menu.button || stage.attachmentId !== attachmentId || stage.removed) return fail("saved");
    if (!contactValues(stage.contact)) return fail("contact");
    const panelId = menu.button.getAttribute("aria-controls");
    const panel = panelId ? document.getElementById(panelId) : menu.group;
    if (!panel) return { waiting: true };
    if (!form.contains(panel) || panel.contains(submit)) return fail("saved");
    const options = find('button[type=button],[role=menuitem]', panel).filter(el => !stage.before.has(el) && !el.closest("a"));
    if (!options.length) return { waiting: true };
    const remove = options.filter(el => /^(?:remove|remove (?:this )?(?:cv|file|attachment)|remove (?:cv )?from (?:this )?application)$/.test(labelOf(el)));
    if (remove.length !== 1 || remove[0].disabled || remove[0].getAttribute("aria-disabled") === "true" ||
        (remove[0].form && remove[0].form !== form) || remove[0].type === "submit" ||
        remove[0].matches("[href],[formaction],[data-url],[data-href]") ||
        /\b(?:delete|account|profile|permanent(?:ly)?|everywhere)\b/i.test(panel.innerText)) return fail("saved");
    stage.removed = true;
    remove[0].click();
    return { removed: true };
  }
  if (step === "upload") {
    if (!stage.removed || !cv || selected) return fail("saved");
    stage.fields = fields;
    stage.names = names;
    stage.cv = spec.cv;
    return { spec };
  }

  if (cv && spec.cv !== stage.cv) return fail("attachment");
  if (step === "fill") {
    if (selected || !cv || stage.fields.get("cv") !== cv || (stage.menu && !stage.removed)) return fail("saved");
    if (!data.cv.name.endsWith("." + spec.cv) || (required && !data.letter) ||
        (data.letter && (!letter || (spec.letter === "text" ? typeof data.letter !== "string" : !data.letter.name?.endsWith("." + spec.letter))))) return fail("attachment");
    const expected = contactValues(stage.contact);
    if (!expected) return fail("contact");
    for (const [el, input] of [[letter, data.letter], [cv, data.cv]]) {
      if (!el) continue;
      if (el.type === "file") {
        const file = input && new File([Uint8Array.from(atob(input.data), c => c.charCodeAt(0))], input.name, { type: input.type });
        expected.set(el, file || null);
      } else {
        if (input && (el.readOnly || (el.maxLength >= 0 && input.length > el.maxLength))) return fail("attachment");
        expected.set(el, input || "");
      }
    }
    stage.expected = expected;
    const controls = [...form.elements];
    for (const [el, value] of expected) {
      if (!value || el.value === value) continue;
      if (!el.isConnected || el.form !== form || el.matches(":disabled,[aria-disabled=true]") || location.href !== stage.url || !submit.isConnected ||
          controls.length !== form.elements.length || controls.some((field, index) => form.elements[index] !== field ||
            (names.has(field) && field.name !== names.get(field)) ||
            (field.type === "hidden" && jobKey.test(field.name) && field.value !== task.listing)) ||
          (submit.hasAttribute("formaction") ? submit.formAction : form.action) !== stage.destination) return fail("mismatch");
      if (el.type === "file") {
        const dt = new DataTransfer();
        dt.items.add(value);
        el.files = dt.files;
      } else {
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      }
      for (const event of ["input", "change"]) el.dispatchEvent(new Event(event, { bubbles: true }));
    }
    return { filled: true };
  }

  // Re-parse after change handlers, and again after the single submit grant.
  // Accept either the same File object, or a completed site upload with both
  // a new attachment ID and the exact generated file name in the CV control.
  if (!validating || !stage.expected) return fail("mismatch");
  for (const [el, value] of stage.expected) {
    if (el === stage.fields.get("cv") && selected) {
      if (!menu || !attachmentId || attachmentId === stage.attachmentId || !find("*", menu.group).some(node => text(node.innerText) === value.name) ||
          (cv?.files.length && cv.files[0] !== value)) return fail("attachment");
    } else if (el.type === "file" ? (el.files[0] || null) !== value || !el.isConnected : el.value !== value) return fail("attachment");
  }
  if (!selected && cv !== stage.fields.get("cv")) return fail("attachment");
  const encoding = submit.hasAttribute("formenctype") ? submit.formEnctype : form.enctype;
  // A native URL-encoded form would submit only the filename. An asynchronous
  // upload must already have a fresh verified attachment ID instead.
  if ((!selected && (!cv.name || encoding !== "multipart/form-data")) ||
      (letter && stage.expected.get(letter) && (!letter.name || (letter.type === "file" && encoding !== "multipart/form-data")))) return fail("attachment");
  if (!form.checkValidity() || submit.matches(":disabled,[aria-disabled=true]") ||
      find('[aria-invalid="true"],[role=alert]', form).length) return fail("form");
  if (step === "submit") {
    if (!stage.valid || stage.verifiedId !== attachmentId) return fail("attachment");
    delete globalThis.__jobsNIForm;
    globalThis.__jobsNIReceipt = task.id;
    submit.click();
    return { clicked: true };
  }
  stage.valid = true;
  stage.verifiedId = attachmentId;
  return { valid: true };
}
