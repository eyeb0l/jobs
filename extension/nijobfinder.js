// Runs in the isolated world of the worker's own top frame. Only the guest
// form on the advert is supported. "Apply now" is an anchor, never a step.
export async function niJobFinderStep(task, step, data) {
  const fail = reason => ({ reason });
  const origin = "https://www.nijobfinder.co.uk";
  const normal = s => typeof s === "string" ? s.replace(/\s+/g, " ").trim().toLowerCase() : "";
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const find = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
  const number = /^nijobfinder:([1-9]\d{5,11})$/.exec(task.listing)?.[1];
  if (!number || task.site !== "NIJobFinder" || window.top !== window || location.origin !== origin) return fail("external");

  function sameListing(raw) {
    let u;
    try { u = new URL(raw, location.href); } catch { return false; }
    const id = /^\/job\/([1-9]\d{5,11})(?:\/[a-z0-9-]+)?\/?$/i.exec(u.pathname)?.[1];
    if (u.origin !== origin || u.username || u.password || id !== number) return false;
    for (const [key, value] of u.searchParams) {
      if (/^(?:(?:job|listing|vacancy)[_-]?id|job|id)$/i.test(key) && value !== number) return false;
      if (/url|redirect|return|destination|target/i.test(key) || /https?:|\/\//i.test(value)) return false;
    }
    return true;
  }

  if (!sameListing(location.href) || [...document.querySelectorAll('link[rel="canonical"]')].some(link => !sameListing(link.href))) return fail("mismatch");
  const headings = find("h1");
  const employers = find("dt").filter(el => normal(el.innerText) === "employer").map(el => el.nextElementSibling);
  if (headings.some(h => normal(h.innerText) !== normal(task.title)) ||
      employers.some(el => !el?.matches("dd") || normal(el.innerText) !== normal(task.company))) return fail("mismatch");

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
  // Capture decodes the structured text. Keep any embedded markup inert.
  function plain(value) {
    if (typeof value !== "string") return "";
    const template = document.createElement("template");
    template.innerHTML = value;
    template.content.querySelectorAll("script,style,noscript,template").forEach(el => el.remove());
    return template.content.textContent;
  }
  const post = postings[0];
  if (postings.length > 1 || (post && (normal(plain(post.title)) !== normal(task.title) ||
      normal(plain(post.hiringOrganization?.name)) !== normal(task.company) || (post.url && !sameListing(post.url))))) return fail("mismatch");

  // The receipt may replace the advert. Any remaining job details must
  // still match. Never trust message text in an employer's own content.
  const receipt = find(".mds-message.mds-message--success").some(el =>
    !el.closest("#job-description,#company-information,#application-form,form,aside,footer") &&
    normal(el.innerText) === "you have successfully applied for this job");
  if (step === "receipt") {
    return { confirmed: receipt && !find(".mds-message--error").length };
  }
  if (receipt || find('h2,[role=alert],[role=status],.mds-message').some(el =>
    /\b(?:already applied|successfully applied|job has expired|job is closed|no longer available)\b/i.test(el.innerText))) return fail("closed");
  if (!post || headings.length !== 1 || employers.length !== 1 || !visible(employers[0])) return fail("mismatch");
  if (post.directApply !== true) return fail("external");
  if (post.validThrough) {
    const expiry = Date.parse(post.validThrough);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
    if (!Number.isFinite(expiry) || (/^\d{4}-\d\d-\d\d$/.test(post.validThrough) ? post.validThrough < today : expiry < Date.now())) return fail("closed");
  }

  // Match the rendered advert as well as the structured one used by capture.
  const descriptions = find("#job-description .mds-prose");
  if (descriptions.length !== 1 || typeof post.description !== "string") return fail("advert");
  const compact = s => normal(s.replace(/•/g, " "));
  const text = compact(descriptions[0].innerText);
  // jobFromJsonLd decodes entities before htmlToText strips the markup.
  // Keep literal tags as text during that first pass, including mixed HTML.
  const decode = s => plain(s.replaceAll("<", "&lt;"));
  let html = decode(post.description);
  if (/&lt;\/?[a-z]/i.test(html) && !/<\/?[a-z]/i.test(html)) html = decode(html);
  // textContent otherwise joins adjacent paragraphs into a single word.
  const separated = html.replace(/<\/?(?:p|li|br|div|section|article|h[1-6]|ul|ol|tr|table|header|footer|blockquote)\b[^>]*>/gi, " ");
  if (!text || compact(plain(separated)) !== text) return fail("advert");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  if (Array.from(hash, c => c.toString(16).padStart(2, "0")).join("") !== task.descriptionHash ||
      !descriptions[0].isConnected || compact(descriptions[0].innerText) !== text || !sameListing(location.href)) return fail("advert");

  const anchors = [...document.querySelectorAll('[data-hook="apply-button"]')];
  if (!anchors.length || anchors.some(el => !el.matches('a[href="#application-form"]') ||
      normal(el.textContent) !== "apply now" || !sameListing(el.href))) return fail("external");
  const sections = find("#application-form");
  if (sections.length !== 1) return fail("form");
  const section = sections[0];
  const forms = find("form", section);
  const titles = find("h2", section);
  if (forms.length !== 1 || titles.length !== 1 || normal(titles[0].innerText) !== "apply for " + normal(task.title)) return fail("form");
  const signIn = find("a", section).filter(el => el.origin === origin && el.pathname === "/logon" && normal(el.innerText) === "sign in");
  if (signIn.length !== 1) return fail("login");
  const form = forms[0];
  const { actionMatches, generatedText } = globalThis.__jobsExtraInstructions;
  const destination = origin + "/job/" + number;
  const controls = [...form.elements];
  const submits = controls.filter(el => el.type === "submit" || el.type === "image");
  const submit = submits[0];
  function safeDestination() {
    return form.isConnected && form.action === destination && form.method === "post" && form.enctype === "multipart/form-data" &&
      (form.target || document.querySelector("base")?.target || "_self") === "_self" &&
      submits.length === 1 && submit.matches('button[data-hook="submit-application-button"]') &&
      visible(submit) && submit.form === form && form.contains(submit) && !submit.closest("a") &&
      !submit.matches(':disabled,[aria-disabled=true i],[formaction],[formmethod],[formenctype],[formtarget],[onclick],[data-url],[data-href]') &&
      normal(submit.innerText) === "send application" &&
      actionMatches(submit, /^send application$/);
  }
  if (!safeDestination()) return fail("destination");
  // Let the site's own submit handler run normally. Never solve a challenge,
  // set its response field or send the form directly.
  if (find('input[type=password],iframe[title*="challenge" i],[role=dialog]').length ||
      find("iframe", form).some(el => !el.closest(".grecaptcha-badge"))) return fail("login");
  const hasQuestions = () => find('[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=listbox],[contenteditable=true]', form).length;
  if (hasQuestions()) return fail("question");

  const fields = {
    firstName: ["text", "first name", "given-name"], lastName: ["text", "last name", "family-name"],
    email: ["email", "what is your email address?", "email"],
    cv: ["file", "your cv"], coverLetter: ["textarea", "add a cover message"],
  };
  const options = {
    cvDatabaseOptIn: "save my cv for future job applications and share with recruiters to headhunt me for new roles",
    jobAlerts: "email me similar jobs when they become available",
    _up_SiteMarketing: "yes please. i'd like to receive emails about jobs and services from nijobfinder",
    _up_ThirdPartyMarketing: "i'd like to receive emails from third parties",
  };
  const hidden = ["csrfToken", "jobTitle", "jobReference", "linkSource", "JobAlertId", "_cs_SiteMarketing", "_cs_ThirdPartyMarketing"];
  const validating = step === "validate" || step === "submit";
  // The page can make sharing or marketing compulsory without changing
  // any visible text. Check the same field rules between edits as on entry.
  function fieldIssue(el) {
    const key = el.name;
    if (el.type === "hidden" && hidden.includes(key)) return;
    const labels = [...(el.labels || [])].map(l => normal(l.innerText));
    const aria = normal(el.getAttribute("aria-required"));
    const required = el.required || aria === "true" || labels.some(l => /required|\*/.test(l));
    if (el.hasAttribute("aria-required") && (required ? aria !== "true" : aria !== "false")) return "question";
    if (Object.hasOwn(options, key)) {
      if (el.type !== "checkbox" || required || labels.length !== 1 || labels[0] !== options[key]) return "question";
      if (el.checked || el.indeterminate) return "saved";
      if (!el.validity.valid) return "form";
      return;
    }
    // Once selected, the file picker is hidden in favour of the file name.
    if (!Object.hasOwn(fields, key) || el.type !== fields[key][0] || el.readOnly || (!visible(el) && !(validating && key === "cv")) || !required ||
        !labels.some(l => l.replace(/\s*(?:required|\*)$/, "") === fields[key][1])) return "question";
  }
  const inputs = new Map();
  for (const el of controls) {
    if (el === submit || el.type === "fieldset") continue;
    if (!form.contains(el) || el.form !== form || el.matches(":disabled,[aria-disabled=true i]")) return fail("form");
    // The upload widget includes a hidden image editor even for CV files.
    if (!el.name && el.closest("mds-file-upload") &&
        (el.type === "button" || (el.type === "range" && !visible(el) && el.closest("#cv-cropper-modal")))) continue;
    if (el.name === "g-recaptcha-response" && el.type === "textarea" && !visible(el) && el.closest(".js-recaptcha-holder")) continue;
    const key = el.name;
    if (!key || inputs.has(key)) return fail("question");
    inputs.set(key, el);
    const issue = fieldIssue(el);
    if (issue) return fail(issue);
  }
  if ([...Object.keys(fields), ...Object.keys(options)].some(key => !inputs.has(key))) return fail("form");
  if (normal(inputs.get("jobTitle")?.value) !== normal(task.title) ||
      (post.identifier?.value && inputs.get("jobReference")?.value !== String(post.identifier.value))) return fail("mismatch");
  const cv = inputs.get("cv");
  const letter = inputs.get("coverLetter");
  const cvHelp = "your file must be a .doc, .pdf, .docx, or .rtf. no larger than 1mb";
  // Even hidden names and descriptions can have extra spoken CSS or image captions.
  function namedText(id) {
    if (!id) return "";
    const targets = document.querySelectorAll("#" + CSS.escape(id));
    if (targets.length !== 1 || targets[0].id !== id) return "";
    const node = targets[0];
    const children = node.querySelectorAll("*");
    if (children.length > 512 || [node, ...children].some(part =>
        part.matches("[aria-label],[aria-labelledby],img[alt]") || generatedText(part, true))) return "";
    return node.textContent.trim();
  }
  function fieldHintsMatch() {
    for (const field of inputs.values()) {
      if (field.type === "hidden") continue;
      const autocomplete = fields[field.name]?.[2];
      if (autocomplete) {
        if (!["", "on", "off", autocomplete].includes(field.autocomplete)) return false;
        for (let group = field.parentElement; group !== form; group = group.parentElement) {
          if (!group.matches("label") && !actionMatches(group, /^(?:your )?(?:contact|applicant|personal) (?:details|information)$/)) return false;
        }
      }
      const labels = [field.placeholder, field.getAttribute("aria-placeholder")];
      const owners = new Set([field, ...field.labels]);
      for (const label of field.labels) {
        if (!section.contains(label)) return false;
        for (const child of label.querySelectorAll("*")) owners.add(child);
      }
      for (const owner of owners) {
        const required = owner.getAttribute("aria-required");
        if (required !== null && normal(required) !== (field.type === "checkbox" ? "false" : "true")) return false;
        if (owner.matches("[aria-description],[aria-details]")) return false;
        const help = owner.getAttribute("aria-describedby");
        if (help !== null && (owner !== cv || help !== "cv-help-text" || normal(namedText(help)) !== cvHelp)) return false;
        labels.push(owner.ariaLabel, owner.getAttribute("title"), owner.getAttribute("alt"));
        if (owner.hasAttribute("aria-labelledby")) {
          const ids = owner.getAttribute("aria-labelledby").trim().split(/\s+/);
          if (ids.length > 32) return false;
          const parts = ids.map(namedText);
          if (parts.includes("")) return false;
          labels.push(parts.join(" "));
        }
      }
      if (field.type === "checkbox") {
        if (labels.some(s => s && normal(s) !== options[field.name])) return false;
      } else if (labels.some(s => s && normal(s).replace(/\s*(?:required|\*)$/, "") !== fields[field.name][1])) return false;
    }
    return true;
  }
  function cvFormat() {
    const formats = cv.accept.toLowerCase().split(",").map(s => s.trim());
    return formats.includes(".pdf") ? "pdf" : formats.includes(".docx") ? "docx" : null;
  }
  const format = cvFormat();
  if (cv.multiple || !format || !/no larger than 1\s*mb\b/i.test(form.querySelector("#cv-help-text")?.innerText || "")) return fail("attachment");
  const spec = { cv: format, field: "required", letter: "text", replaceCv: false };
  const widget = cv.closest("mds-file-upload");
  if (!widget) return fail("attachment");
  const names = find(".mds-file-upload__file-name", widget);
  if (!validating && (cv.files.length || letter.value || names.some(el => el.innerText.trim()))) return fail("saved");
  // The guest form includes its terms in the submission itself. Only the
  // observed wording is authorised. Extra text can grant consent without
  // adding a checkbox, including next to the form in the same section.
  const picker = validating ? "selected file: " + normal(names[0]?.innerText) + " remove file" : "choose a file";
  const expectedText = [
    "apply for " + normal(task.title), "already uploaded your cv? sign in to apply instantly",
    "fields marked with an asterisk (*) are required",
    ...["firstName", "lastName", "email", "cv"].map(key => fields[key][1] + " required"),
    cvHelp, picker,
    options.cvDatabaseOptIn, fields.coverLetter[1] + " required", options.jobAlerts,
    "your communication preferences", options._up_SiteMarketing, options._up_ThirdPartyMarketing,
    "when you apply for a job we will send your application to the named employer, who may contact you.",
    "by applying for a job listed on nijobfinder you agree to our terms and conditions and privacy policy.",
    "you should never be required to provide bank account details. if you are, please contact us.",
    "all emails will contain a link in the footer to enable you to unsubscribe at any time.",
    "send application",
  ].join(" ");
  const agreement = [["terms and conditions", "/terms-and-conditions"], ["privacy policy", "/privacy-policy"], ["contact us", "/contact-us"]];
  function sectionMatches() {
    // innerText omits generated instructions, including a spoken alternative
    // to an asterisk. Only repeat markers on already required fields.
    const nodes = section.querySelectorAll("*");
    if (nodes.length > 1024 || !fieldHintsMatch()) return false;
    for (const node of [section, ...nodes]) {
      const text = generatedText(node).normalize("NFKC");
      if (!/[\p{L}\p{N}*∗✱]/u.test(text)) continue;
      const control = node.closest("label")?.control;
      if (!Object.hasOwn(fields, control?.name) || !/^(?:\*|(?:\*\s*)?\(?required\)?)$/i.test(text)) return false;
    }
    const links = find("a", form);
    return section.isConnected && section.contains(form) &&
      normal(section.innerText).replace("drag and drop choose a file", "choose a file") === expectedText &&
      links.length === agreement.length && agreement.every(([label, path], i) =>
        normal(links[i].innerText) === label && links[i].href === origin + path);
  }
  if (!sectionMatches()) return fail("question");
  if (globalThis.__jobsExtraInstructions([...descriptions, section])) return fail("advert");
  if (step === "inspect") return { spec };
  if (task.mode !== "send" || document.hasFocus() || globalThis.__jobsFinderSent) return fail("interrupted");

  // checkValidity() need not enforce length constraints on scripted edits.
  const fits = (el, value) => value.length >= el.minLength && (el.maxLength < 0 || value.length <= el.maxLength);
  const matchesValue = (el, value) => el === cv ?
    cv.files.length === (value ? 1 : 0) && (!value || cv.files[0] === value) : el.value === value;
  // The widget hides its file input after selection. It can still carry
  // an explicit error, even when the displayed file name matches.
  const invalid = (el, complete) => (complete && !el.validity.valid) || el.validity.customError ||
    el.matches('[aria-invalid]:not([aria-invalid=false i],[aria-invalid=""])');
  const hasErrors = () => find('[aria-invalid=true i],[role=alert],.mds-form-message--error', form).length;
  if (step === "edit") {
    const [firstName, ...rest] = data.contact.name.trim().split(/\s+/);
    const contact = { firstName, lastName: rest.join(" "), email: data.contact.email };
    if (data.spec.cv !== format || data.spec.field !== spec.field || data.spec.letter !== spec.letter) return fail("mismatch");
    for (const [key, value] of Object.entries(contact)) {
      const el = inputs.get(key);
      if (!value || (el.value && el.value !== value) || !fits(el, value)) return fail("contact");
    }
    globalThis.__jobsFinderForm = { id: task.id, url: location.href, form, submit, inputs, contact, format };
    return { spec };
  }

  const state = globalThis.__jobsFinderForm;
  if (state?.id !== task.id || state.url !== location.href || state.form !== form || state.submit !== submit ||
      state.format !== format || inputs.size !== state.inputs.size || [...inputs].some(([key, el]) => state.inputs.get(key) !== el)) return fail("mismatch");

  if (step === "fill") {
    if (state.started || !data.cv?.name.endsWith("." + format) || typeof data.letter !== "string" || !data.letter.trim() ||
        !fits(letter, data.letter)) return fail("attachment");
    const file = new File([Uint8Array.from(atob(data.cv.data), c => c.charCodeAt(0))], data.cv.name, { type: data.cv.type });
    if (!file.size || file.size > 1_000_000) return fail("size");
    state.started = true;
    const expected = { ...state.contact, coverLetter: data.letter, cv: file };
    const current = new Map(Object.keys(expected).map(key => [key, key === "cv" ? null : inputs.get(key).value]));
    function changed() {
      if (document.hasFocus()) return "interrupted";
      if (!safeDestination() || location.href !== state.url || controls.length !== form.elements.length ||
          controls.some((c, i) => form.elements[i] !== c || c.matches(":disabled,[aria-disabled=true i]")) ||
          !headings[0].isConnected || normal(headings[0].innerText) !== normal(task.title) ||
          !employers[0].isConnected || normal(employers[0].innerText) !== normal(task.company) ||
          normal(inputs.get("jobTitle")?.value) !== normal(task.title) ||
          (post.identifier?.value && inputs.get("jobReference")?.value !== String(post.identifier.value))) return "mismatch";
      for (const [name, input] of inputs) {
        if (input.name !== name || !form.contains(input)) return "mismatch";
        const issue = fieldIssue(input);
        if (issue) return issue;
      }
      if (hasQuestions() || !sectionMatches()) return "question";
      if (cv.multiple || cvFormat() !== format) return "attachment";
      for (const [key, value] of current) {
        const el = inputs.get(key);
        if (!matchesValue(el, value) || (el !== cv && !fits(el, expected[key]))) return "attachment";
        if (invalid(el, value === expected[key])) return "form";
      }
      if (hasErrors()) return "form";
      if (!descriptions[0].isConnected || compact(descriptions[0].innerText) !== text ||
          globalThis.__jobsExtraInstructions([...descriptions, section])) return "advert";
    }
    let dispatched = false;
    for (const [key, value] of Object.entries(expected)) {
      const el = inputs.get(key);
      if (el.value === value) continue;
      if (dispatched && !await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
      if (el.value || (el !== cv && !fits(el, value))) return fail("mismatch");
      // Re-read both excluded regions and surrounding instructions after
      // the site's handlers, before exposing another field or the file.
      const issue = changed();
      if (issue) return fail(issue);
      if (el === cv) {
        const dt = new DataTransfer();
        dt.items.add(file);
        el.files = dt.files;
      } else {
        const proto = el === letter ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      }
      current.set(key, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (!await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
      const afterInput = changed();
      if (afterInput) return fail(afterInput);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      dispatched = true;
    }
    state.expected = expected;
    return { filled: true };
  }

  // Recheck after all site handlers, then once more after the one-use grant.
  if (!validating || !state.expected) return fail("form");
  if (names.length !== 1 || names[0].innerText.trim() !== state.expected.cv.name) return fail("attachment");
  for (const [key, value] of Object.entries(state.expected)) {
    const el = inputs.get(key);
    if (!matchesValue(el, value) || (el !== cv && !fits(el, value))) return fail("attachment");
    if (invalid(el, true)) return fail("form");
  }
  if (!form.checkValidity() || hasErrors()) return fail("form");
  if (step === "validate") {
    state.valid = true;
    return { valid: true };
  }
  if (!state.valid) return fail("form");
  delete globalThis.__jobsFinderForm;
  globalThis.__jobsFinderSent = task.id;
  submit.click();
  return { clicked: true };
}
