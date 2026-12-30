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
  const sameItems = (before, after) => before.length === after.length && before.every((value, i) => after[i] === value);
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
  const success = () => find('h1,h2,h3,p,[role=status],[role=alert],[aria-live],[data-testid="application-success"]')
    .some(el => {
      const message = normal(el.innerText).replace(/[.!]$/, "");
      if (/^thank you for (?:your application|applying)$/.test(message)) return true;
      const sent = /^(?:your |the )?application (?:has been |was )?(?:successfully )?(?:sent|submitted|received)(?: successfully)?(?: to (.+))?$/.exec(message);
      return sent && (!sent[1] || sent[1] === normal(task.company));
    });
  if (step === "receipt") {
    // A fresh message on the original page or a confirmation page for this listing.
    return { confirmed: success() && (globalThis.__jobsNIReceipt === task.id || !find("form").some(f => f.querySelector('input[type="file"]'))) };
  }
  function unavailable() {
    if (success() || find("button,h1,h2,[role=alert]").some(el => /^(?:already applied|applied|you(?:'ve| have) already applied.*|(?:this )?(?:job|vacancy|listing) (?:has )?(?:expired|closed|is no longer available).*)$/i.test(text(el.innerText)))) return "closed";
    if (find('input[type=password],iframe[title*="challenge" i],iframe[title*="captcha" i]').length ||
        find("dialog,[role=dialog]").some(el => /\b(?:sign|log)[ -]?in\b/i.test(el.innerText)) ||
        /challenge validation|verify you are human|sign in to apply/i.test(document.title)) return "login";
  }
  const stopped = unavailable();
  if (stopped) return fail(stopped);
  if ((step === "inspect" || step === "continue") && !here.advert) return fail("mismatch");

  // A standalone application can also acquire new vacancy metadata during
  // an edit. Only the assessed advert can exempt text from the notice scan.
  const structured = () => Array.from(document.querySelectorAll('script[type="application/ld+json"]'), el => el.textContent);
  const canonical = () => Array.from(document.querySelectorAll('link[rel~="canonical" i]'), el => el.href);
  const rendered = () => find('[itemprop=description],[data-at=job-ad-description],[data-testid=job-description],#job-description,#jobDescriptionText');
  const words = s => normal(s.replace(/•/g, " "));
  const scripts = structured();
  const links = canonical();
  const descriptions = rendered();
  const wording = descriptions.map(el => words(el.innerText));
  const advertChanged = () => !sameItems(descriptions, rendered()) || !sameItems(scripts, structured()) ||
    !sameItems(links, canonical()) || descriptions.some((el, i) => words(el.innerText) !== wording[i]);
  const visibleText = here.advert ? descriptions : [];
  const employers = () => find('[data-at="metadata-company-name"],[data-testid=company-name],[itemprop=hiringOrganization]');
  // The first document must be the actual advert. Match the employer, title
  // and normalised text of the assessed vacancy, even on a reused listing URL.
  let direct = false;
  if (here.advert) {
    const postings = [];
    function collect(value) {
      if (Array.isArray(value)) value.forEach(collect);
      else if (value && typeof value === "object") {
        if ([value["@type"]].flat().includes("JobPosting")) postings.push(value);
        if (value["@graph"]) collect(value["@graph"]);
      }
    }
    for (const script of scripts) {
      try { collect(JSON.parse(script)); } catch { /* unrelated structured data */ }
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
    for (const url of [post?.url, ...links]) {
      if (url && !address(url)?.advert) return fail("mismatch");
    }
    if (post?.validThrough) {
      const expiry = post.validThrough;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
      if (!Number.isFinite(Date.parse(expiry)) || (/^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry < today : Date.parse(expiry) < Date.now())) return fail("closed");
    }
    // Structured data can omit the application instructions at the end of the advert.
    const value = post?.description ? words(plain(post.description)) : wording[0];
    if (!value || !wording.length || wording.some(s => s !== value)) return fail("advert");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
    const interrupted = unavailable();
    if (interrupted) return fail(interrupted);
    if (Array.from(hash, c => c.toString(16).padStart(2, "0")).join("") !== task.descriptionHash || location.href !== here.url ||
        advertChanged()) return fail("advert");
  }
  // A stale structured listing must not overrule a different visible vacancy.
  const jobTitles = [normal(task.title), "apply for " + normal(task.title)];
  const pageHeadings = () => find('h1,[role=heading][aria-level="1"]');
  const headings = pageHeadings();
  const companies = employers();
  const matchesListing = () => headings.every(el => jobTitles.includes(normal(el.innerText))) &&
    companies.every(el => normal(el.innerText) === normal(task.company));
  if (!matchesListing()) return fail("mismatch");
  const profileMenu = () => find('[data-testid="menu-item-profile"]');
  const registration = () => find('[data-testid="menu-item-register"]');
  const profile = profileMenu().length;
  const register = registration().length;
  const identity = [task.id, headings.length, companies.length, profile, register];
  if (!here.advert) identity.push(JSON.stringify([scripts, links, wording]));
  if (examining) globalThis.__jobsNIIdentity = identity;
  else if (!sameItems(globalThis.__jobsNIIdentity || [], identity)) return fail("mismatch");
  // On removal only, wait until the new menu option has been verified.
  const extraInstructions = step !== "remove" && globalThis.__jobsExtraInstructions(visibleText);
  const { actionMatches, generatedText } = globalThis.__jobsExtraInstructions;

  // Only the signed-in, direct advert's specific navigation control is safe
  // to continue. Some adverts render the same control in three places.
  if (register && !profile) return fail("login");
  const controls = find('button,a[href],[role=button],input[type=submit]');
  const resume = controls.filter(el => /^(?:continue|resume) (?:your )?application$/.test(labelOf(el)));
  const buttons = find('[data-testid="harmonised-apply-button"]');
  if (step === "continue" || (here.advert && (resume.length || buttons.length))) {
    if (extraInstructions) return fail("advert");
    const expected = resume.length ? "continue application" : "apply";
    if (!direct || !buttons.length || !profile || register ||
        document.querySelector('input[type=file]') || find('[role=dialog]').length ||
        controls.some(el => (applyLabel.test(labelOf(el)) || resume.includes(el)) && !buttons.includes(el)) ||
        !buttons.every(el => el.matches('button[type=button]') && !el.form && !el.closest("a,form") &&
          !el.matches(':disabled,[aria-disabled=true i],[aria-haspopup],[formaction],[form],[onclick],[data-url],[data-href]') &&
          normal(el.innerText) === expected && (expected !== "apply" || el.querySelector("svg")) &&
          actionMatches(el, resume.length ? /^continue application$/ : /^apply$/))) return fail(resume.length ? "resume" : "open");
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
  if (!forms.length) {
    // Unrecognised Apply buttons can immediately send the saved CV.
    const actions = step === "inspect" ? controls.filter(el =>
      applyLabel.test(labelOf(el)) || /^(?:open )?application form$/.test(labelOf(el))) : [];
    const links = actions.filter(el => el.tagName === "A" && !el.getAttribute("href").startsWith("#")).map(el => address(el.href));
    if (links.some(link => !link)) return fail("external");
    if (extraInstructions) return fail("advert");
    if (links.length && links.every(link => link.bound && link.form && link.url === links[0].url)) return { navigate: links[0].url };
    if (actions.length) return fail("open");
    return examining ? { waiting: true } : fail("form");
  }
  if (forms.length !== 1) return fail("form");
  const form = forms[0];
  const submits = find('button,input[type=submit]', form).filter(el => el.type === "submit");
  const submit = submits[0];
  const submitDisabled = () => submit.matches(":disabled,[aria-disabled=true i]");
  const safeSubmit = () => submit.form === form && form.contains(submit) && visible(submit) &&
    applyLabel.test(labelOf(submit)) && actionMatches(submit, applyLabel);
  if (submits.length !== 1 || !safeSubmit()) return fail("destination");
  const action = () => submit.hasAttribute("formaction") ? submit.formAction : form.action;
  const destination = address(action());
  const safeDestination = () => (submit.hasAttribute("formmethod") ? submit.formMethod : form.method) === "post" &&
    (submit.getAttribute("formtarget") || form.target || document.querySelector("base")?.target || "_self") === "_self";
  if (!destination || !safeDestination()) return fail("external");
  const hasQuestions = () => find('[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=listbox],[contenteditable=true]', form).length ||
    /\b(?:I (?:agree|confirm|declare|certify|consent)|by (?:clicking|pressing|submitting) .{0,90}\b(?:agree|accept|confirm|consent|declare))\b/i.test(text(form.innerText));
  if (hasQuestions()) return fail("question");

  // Recognise a default attachment only inside this specific application.
  // A profile manager or an unrelated ellipsis elsewhere is never a target.
  const menuLabel = /^(?:(?:(?:more|cv|file|attachment|open) )?(?:options|actions|menu)|more|[⋮⋯…]|\.\.\.)$/;
  const menuHint = /^(?:(?:(?:more|cv|file|attachment|open) )?(?:options|actions|menu)|more|cv|resume|curriculum vitae|file|attachment|[⋮⋯…]|\.\.\.)$/;
  function menuContext(node) {
    for (let el = node; el && el !== form && !el.contains(submit); el = el.parentElement) {
      if (!actionMatches(el, menuHint)) return false;
    }
    return true;
  }
  function attachmentMenu() {
    // An icon-only trigger can take its entire name from aria-label.
    const buttons = find('button[type=button]', form).filter(el => menuLabel.test(labelOf(el)) ||
      (el.getAttribute("aria-haspopup") === "menu" && !/\p{L}{2}/u.test(el.innerText) && menuLabel.test(normal(el.ariaLabel))));
    const matches = [];
    for (const button of buttons) {
      for (let group = button.parentElement; group && group !== form; group = group.parentElement) {
        const label = [group.innerText, group.getAttribute("aria-label"), group.getAttribute("data-at"), button.getAttribute("aria-label")].join(" ");
        if (!fileName.test(group.innerText) || !/\b(?:cv|resume|curriculum vitae)\b/i.test(label)) continue;
        if (/\b(?:cover(?:ing)? letter|manage (?:my )?cvs?|delete|profile|account)\b/i.test(label) ||
            group.contains(submit) || !menuContext(button)) break;
        matches.push({ button, group });
        break;
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  const fields = new Map();
  const bindings = new Map();
  const fieldKey = value => normal(value).replace(/[*:()_-]|\b(?:optional|required|mandatory|your)\b/g, " ").replace(/\s+/g, " ").trim();
  const letterKey = /^(?:(?:upload|attach|add|write) (?:a )?)?cover(?:ing)? ?letter$/;
  const cvKey = /^(?:(?:upload|attach|add|choose) (?:a )?(?:new )?)?(?:cv|resume|curriculum vitae)$/;
  const contactKeys = {
    first: /^(?:first ?name|given ?name|forename)$/,
    last: /^(?:last ?name|surname|family ?name)$/,
    name: /^(?:full ?name|name)$/,
    email: /^e ?mail(?: ?address)?$/,
    phone: /^(?:phone|tel(?:ephone)?|mobile(?: ?phone)?|contact)(?: ?number)?$/,
  };
  const identifier = value => value.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, " ")
    .toLowerCase().replace(/[^a-z]+/g, " ").trim();
  // Opaque identifiers add no evidence. Explicit submission keys and IDs
  // must not contradict a label, even on a newly encountered form.
  function slotMatches(el, kind) {
    if (kind !== "cv" && kind !== "letter") return true;
    const names = identifier(el.name + " " + el.id);
    return kind === "cv" ? !/\b(?:letter|cover(?:ing)? ?(?:letter|message))\b/.test(names) :
      !/\b(?:cv|resume|curriculum ?vitae)\b/.test(names);
  }
  function references(el, attr) {
    if (!el.hasAttribute(attr)) return [];
    const ids = text(el.getAttribute(attr)).split(" ");
    if (ids.length > 32) return [null];
    return ids.map(id => {
      if (!id) return null;
      const targets = el.getRootNode().querySelectorAll("#" + CSS.escape(id));
      return targets.length === 1 && targets[0].id === id ? targets[0] : null;
    });
  }
  const caption = el => text(el?.innerText || el?.getAttribute("aria-label") || el?.getAttribute("alt"));
  const marker = /^(?:\*|(?:\*\s*)?\(?(?:optional|required|mandatory)(?: field)?\)?[.!]?(?:\s*\*)?)$/;
  function captionNodes(roots) {
    const nodes = new Set(roots);
    // Set iteration also visits newly added children, once per node.
    for (const node of nodes) {
      if (nodes.size > 512 || node.childElementCount > 512) return null;
      for (const child of node.children) nodes.add(child);
    }
    return nodes;
  }
  function generatedCaption(node, named) {
    const value = generatedText(node, named);
    return /[\p{L}\p{N}*]/u.test(value) ? value : "";
  }

  // Read the label and each independent source of help, including hidden
  // named targets. CSS text and image alternatives can change the question
  // while leaving innerText unchanged.
  function fieldCaptions(el) {
    const labels = [...el.labels];
    const sources = captionNodes([el, ...labels]);
    if (!sources) return null;
    const titles = labels.map(label => label.innerText);
    const help = [];
    const states = [];
    const targets = new Set();
    for (const owner of sources) {
      const named = references(owner, "aria-labelledby");
      if (named.some(node => !caption(node))) return null;
      titles.push(named.map(caption).join(" "));
      for (const node of named) targets.add(node);
      for (const attr of ["aria-describedby", "aria-details"]) {
        for (const node of references(owner, attr)) {
          if (!caption(node)) return null;
          help.push(caption(node));
          targets.add(node);
        }
      }
    }
    const related = captionNodes(targets);
    if (!related) return null;
    for (const node of new Set([...sources, ...related])) {
      if (node.hasAttribute("aria-required")) states.push(normal(node.getAttribute("aria-required")));
      if (node.hasAttribute("aria-description")) help.push(node.getAttribute("aria-description"));
      if (node.matches("svg title") && !node.closest("[aria-hidden=true i]")) titles.push(node.textContent);
      titles.push(node.getAttribute("aria-label"), node.getAttribute("title"), node.getAttribute("alt"), generatedCaption(node, related.has(node)));
    }
    if (states.some(value => !["true", "false"].includes(value))) return null;
    return { titles, help, states };
  }

  // A generic "Name" or "Email" can belong to a referee or employer.
  // Require independent field and group captions to agree on whose details these are.
  function contactMatches(el, kind) {
    if (!visible(el) || (el.type === "email" && kind !== "email") || (el.type === "tel" && kind !== "phone")) return false;
    const thirdParty = /\b(?:referees?|references?|employers?|company|organi[sz]ation|business|emergency|manager|supervisor|next of kin)\b/;
    const autocomplete = text(el.getAttribute("autocomplete"));
    if (autocomplete && !/^(?:on|off)$/i.test(autocomplete)) {
      const field = { first: "given-name", last: "family-name", name: "name", email: "email", phone: "tel" };
      const key = normal(autocomplete).replace(/^section-\S+ /, "").replace(/^(?:mobile|home) (?=email$|tel$)/, "");
      if (thirdParty.test(identifier(autocomplete)) || key !== field[kind]) return false;
    }
    const pattern = contactKeys[kind];
    for (const value of [el.name, el.id]) {
      const key = identifier(value).replace(/^(?:(?:application|applicant|candidate|personal|contact(?! number$)|user|input) )+/, "");
      if (key && !/^(?:[a-z]|field|input)$/.test(key) && key !== kind && !pattern.test(key)) return false;
    }
    const captions = fieldCaptions(el);
    if (!captions || thirdParty.test(normal(captions.help.join(" ")))) return false;
    const hints = captions.titles;
    // A numeric example or mask can illustrate the expected phone format.
    const phoneExample = /^(?:e\.?g\.? *)?\+?(?:[ ()-]*[\dx]){7,15}$/i;
    for (const placeholder of [el.placeholder, el.getAttribute("aria-placeholder")]) {
      if (kind !== "phone" || !phoneExample.test(text(placeholder))) hints.push(placeholder);
    }
    if (hints.some(hint => text(hint) && !marker.test(normal(hint)) && !pattern.test(fieldKey(hint).replace(/^(?:please )?enter /, "")))) return false;
    const personal = /^(?:about you|applicant|candidate|(?:your )?(?:(?:applicant|candidate|personal|contact) )*(?:details|information|name|contact|application(?: form)?))$/;
    const heading = "h1,h2,h3,h4,h5,h6,[role~=heading i]";
    for (let child = el; child !== form; child = child.parentElement) {
      const group = child.parentElement;
      if (!group) return false;
      const owner = { test: value => personal.test(value) || pattern.test(fieldKey(value)) || (group === form && jobTitles.includes(value)) };
      if (thirdParty.test(identifier([group.id, group.getAttribute("name")].join(" ")))) return false;
      if (!group.matches("label") && !actionMatches(group, owner)) return false;
      // A "Contact details" subheading under "Referee" still asks for
      // the referee's details. Walk back up the visible heading hierarchy.
      const names = [...group.querySelectorAll(":scope > legend")];
      let level = Infinity;
      for (let part = child.previousElementSibling; part && level > 1; part = part.previousElementSibling) {
        if (part.querySelector("input,textarea,select")) continue;
        const headings = part.matches(heading) ? [part] : [...part.querySelectorAll(heading)];
        for (const title of headings.reverse()) {
          const rank = Number(title.getAttribute("aria-level") || title.localName[1]) || 2;
          if (!visible(title) || rank >= level) continue;
          names.push(title);
          level = rank;
        }
      }
      const nodes = captionNodes(names);
      if (!nodes || names.some(title => text(title.innerText) && !owner.test(normal(title.innerText))) ||
          [...nodes].some(node => !actionMatches(node, owner))) return false;
    }
    return true;
  }

  function contactRequired(el) {
    if (el.required) return true;
    const captions = fieldCaptions(el);
    return !captions || captions.states.includes("true") ||
      /\*|\b(?:required|mandatory)\b/i.test([...captions.titles, ...captions.help].join(" "));
  }

  function documentRule(el, pattern) {
    if (!el.labels) return null;
    const captions = fieldCaptions(el);
    if (!captions) return null;
    const { titles, help, states } = captions;
    titles.push(el.placeholder);
    const generated = new Set();
    // A marker may be plain text or a separate element next to the field,
    // including inside a wrapper around just its label.
    function adjacent(node, direction) {
      for (let part = node[direction]; part; part = part[direction]) {
        if (part.nodeType === Node.COMMENT_NODE) continue;
        if (part.nodeType === Node.TEXT_NODE) {
          if (!text(part.data)) continue;
          if (!visible(part.parentElement) || !marker.test(normal(part.data))) break;
          titles.push(part.data);
        } else {
          if ((!visible(part) && getComputedStyle(part).display !== "contents") || part.matches("br")) continue;
          const controls = "label,button,input,textarea,select";
          if (part.matches(controls) || part.querySelector(controls)) break;
          generated.add(part);
          if (!marker.test(normal(caption(part)))) break;
          titles.push(caption(part), part.getAttribute("aria-label"), part.title);
        }
      }
    }
    // A separate marker can sit beside a wrapper around just this
    // control. Stop at a shared row so it cannot label the whole form.
    for (let node = el; node && node !== form; node = node.parentElement) {
      if (node !== el && node.querySelectorAll("button,input,textarea,select").length !== 1) break;
      if (node !== el) generated.add(node);
      adjacent(node, "previousSibling");
      adjacent(node, "nextSibling");
    }
    for (const label of el.labels) {
      if (label.parentElement !== el.parentElement) adjacent(label, "nextSibling");
    }
    // CSS can supply the only visible or spoken instruction. Apply the
    // same allow-list to those words as to an ordinary field caption.
    const surrounding = captionNodes(generated);
    if (!surrounding) return null;
    for (const node of surrounding) titles.push(generatedCaption(node));
    if (titles.some(s => text(s) && !pattern.test(fieldKey(s)) && !marker.test(normal(s)))) return null;
    // A limit, prohibition or additional task in the help needs review.
    for (const hint of help) {
      if (marker.test(normal(hint))) continue;
      const match = /^(?:(?:(?:a|the|your) )?(.+?) (?:is )?)?(optional|required|mandatory)[.!]?$/.exec(normal(hint));
      if (!match || (match[1] && !pattern.test(match[1]))) return null;
    }
    const instructions = normal([...titles, ...help].join(" "));
    const required = el.required || states.includes("true") || /\*|\b(?:required|mandatory)\b/.test(instructions);
    if (required && (states.includes("false") || /\boptional\b/.test(instructions))) return null;
    return required ? "required" : "optional";
  }
  function kindOf(el) {
    const titles = references(el, "aria-labelledby").map(caption);
    if (titles.includes("")) return null;
    const labels = [...(el.labels || [])].map(l => caption(l) || references(l, "aria-labelledby").map(caption).join(" "));
    const key = fieldKey(el.getAttribute("aria-label") || titles.join(" ") || text(labels.join(" ")) || el.placeholder || el.name || el.id);
    let kind;
    if (el.type === "file") {
      if (cvKey.test(key)) kind = "cv";
      else if (letterKey.test(key)) kind = "letter";
    } else if (el.type === "textarea" && letterKey.test(key)) kind = "letter";
    else if (["text", "email", "tel"].includes(el.type)) {
      kind = Object.keys(contactKeys).find(name => contactKeys[name].test(key));
      if (!kind || !contactMatches(el, kind)) return null;
    }
    return kind;
  }
  let bound = destination.bound;
  let required = false;
  let attachmentId = null;
  const sensitive = /cv|resume|cover.?letter|attachment|consent|declaration/i;
  for (const el of form.elements) {
    if (el === submit || el.type === "button" || el.type === "fieldset") continue;
    if (el.type === "hidden") {
      if (jobKey.test(el.name)) {
        if (el.value !== task.listing) return fail("mismatch");
        bound = true;
      } else if (el.value && /^(?:(?:selected|default|uploaded)?(?:cv|resume|document|attachment)(?:id|key|fileid)?)$/i.test(el.name.replace(/[-_]/g, ""))) {
        if (attachmentId) return fail("saved");
        attachmentId = el.value;
      } else if (el.value && sensitive.test(el.name)) return fail("saved");
      continue;
    }
    if (el.type === "file" && el.multiple) return fail("attachment");
    const kind = kindOf(el);
    if (!kind || fields.has(kind) || el.matches(":disabled,[aria-disabled=true i]") || el.form !== form || !form.contains(el)) return fail("question");
    if (!slotMatches(el, kind)) return fail("attachment");
    if (kind === "cv" || kind === "letter") {
      const rule = documentRule(el, kind === "cv" ? cvKey : letterKey);
      if (!rule) return fail("question");
      if (kind === "letter") required = rule === "required";
    }
    bindings.set(el, { name: el.name, kind, shown: visible(el) });
    fields.set(kind, el);
  }
  // A field's own guidance can give a more specific question failure.
  // Additional instructions still block every step before any interaction.
  if (extraInstructions) return fail("advert");
  if (!bound) return fail("mismatch");
  const cv = fields.get("cv");
  const letter = fields.get("letter");
  const menu = attachmentMenu();
  const selected = !!menu || !!attachmentId;
  // A signed-in form can show an address instead of an email input. A
  // profile or sign-in notice outside it can contradict that identity.
  function accountEmail() {
    const email = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/g;
    const addresses = normal(form.innerText).match(email) || [];
    if (!fields.has("email") && !addresses.length) return null;
    const menus = profileMenu();
    if (menus.length !== profile || registration().length !== register) return null;
    for (const menu of menus) addresses.push(...(normal([menu.innerText, menu.ariaLabel].join(" ")).match(email) || []));
    for (const match of normal(document.body.innerText).matchAll(/\b(?:signed|logged) in as:? ([\w.+-]+@[\w.-]+\.[a-z]{2,})/g)) {
      addresses.push(match[1]);
    }
    return new Set(addresses).size > 1 ? null : addresses[0];
  }
  const shownEmail = accountEmail();
  if (shownEmail === null) return fail("contact");
  const savedNames = find("*", form).filter(el => !el.childElementCount && /[\w)\]]\.(?:pdf|docx?|rtf|odt|txt)\b/i.test(el.innerText));
  if (savedNames.some(el => !menu?.group.contains(el))) return fail("saved");
  if (validating && find('[aria-busy=true i],progress,[role=progressbar]', form).length) return { waiting: true };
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
    globalThis.__jobsNIControls = { bindings, email: shownEmail };
    return { spec };
  }
  if (task.mode !== "send" || document.hasFocus()) return fail("interrupted");

  // Programmatic edits can leave validity.tooShort and tooLong false.
  const fits = (el, value) => !value || (value.length >= el.minLength && (el.maxLength < 0 || value.length <= el.maxLength));
  const invalid = (el, complete) => (complete && (!el.validity.valid ||
    (!el.value && el.matches("input:not([type=file])") && contactRequired(el)))) || el.validity.customError ||
    el.matches('[aria-invalid]:not([aria-invalid=false i],[aria-invalid=""])');
  const hasErrors = () => find('[aria-invalid=true i],[role=alert]', form).length;
  function contactValues(contact) {
    const { name, email, phone } = contact;
    if (shownEmail && shownEmail !== normal(email)) return null;
    const parts = text(name).split(" ");
    const values = { name, first: parts[0], last: parts.slice(1).join(" "), email, phone };
    const entries = new Map();
    for (const [kind, el] of fields) {
      if (kind === "cv" || kind === "letter") continue;
      const value = values[kind];
      if (el.value && (normal(el.value) !== normal(value) || invalid(el, true))) return null;
      if ((!value && contactRequired(el)) || (!el.value && el.readOnly && value) || !fits(el, el.value || value)) return null;
      entries.set(el, el.value || value || "");
    }
    return entries;
  }

  if (step === "edit") {
    const original = globalThis.__jobsNIControls;
    if (original?.bindings.size !== bindings.size || original.email !== shownEmail || [...original.bindings].some(([el, { name, kind, shown }]) =>
      fields.get(kind) !== el || el.name !== name || (shown && !visible(el)))) return fail("mismatch");
    // Chrome omits null properties from the arguments to executeScript.
    if (spec.replaceCv !== data.spec.replaceCv || spec.field !== data.spec.field ||
        spec.letter !== (data.spec.letter ?? null) || spec.cv !== (data.spec.cv ?? null)) return fail("mismatch");
    if (!contactValues(data.contact)) return fail("contact");
    const stage = { id: task.id, url: location.href, form, submit, destination: destination.url, menu, attachmentId, fields,
      email: shownEmail, contact: data.contact, field: spec.field, letter: spec.letter, cv: spec.cv, bindings };
    globalThis.__jobsNIForm = stage;
    if (!menu) return { spec };
    if (menu.button.form !== form || menu.button.disabled || menu.button.closest("a") ||
        normal(menu.button.getAttribute("aria-expanded")) === "true") return fail("saved");
    stage.before = new Set(find('[role=menu],button,[role=menuitem]'));
    menu.button.click();
    return { menu: true };
  }

  const stage = globalThis.__jobsNIForm;
  if (!stage || stage.id !== task.id || stage.url !== location.href || stage.email !== shownEmail || stage.form !== form || stage.submit !== submit ||
      stage.destination !== destination.url || stage.field !== spec.field || stage.letter !== spec.letter) return fail("mismatch");
  for (const key of ["name", "first", "last", "email", "phone", "letter"]) {
    if (stage.fields.get(key) !== fields.get(key)) return fail("mismatch");
  }
  for (const [el, { name, kind, shown }] of stage.bindings) {
    const replacedCv = kind === "cv" && (step === "upload" || (selected && validating));
    if (el.name !== name || (shown && !visible(el) && !replacedCv)) return fail("mismatch");
  }
  if (step === "remove") {
    if (!menu || stage.menu?.button !== menu.button || stage.menu.group !== menu.group ||
        stage.attachmentId !== attachmentId || stage.removed) return fail("saved");
    if (!contactValues(stage.contact)) return fail("contact");
    const panelId = menu.button.getAttribute("aria-controls");
    const panel = panelId ? document.getElementById(panelId) : menu.group;
    if (!panel) return { waiting: true };
    if (!form.contains(panel) || panel.contains(submit) ||
        (panelId && references(menu.button, "aria-controls")[0] !== panel)) return fail("saved");
    const options = find('button[type=button],[role=menuitem]', panel).filter(el => !stage.before.has(el) && !el.closest("a"));
    if (!options.length) return { waiting: true };
    const removeLabel = /^(?:remove|remove (?:this )?(?:cv|file|attachment)|remove (?:cv )?from (?:this )?application)$/;
    const remove = options.filter(el => removeLabel.test(labelOf(el)));
    if (remove.length !== 1 || !menuContext(remove[0].parentElement) ||
        remove[0].disabled || normal(remove[0].getAttribute("aria-disabled")) === "true" ||
        (remove[0].form && remove[0].form !== form) || remove[0].type === "submit" ||
        remove[0].matches("[href],[formaction],[data-url],[data-href]") ||
        /\b(?:delete|account|profile|permanent(?:ly)?|everywhere)\b/i.test(panel.innerText)) return fail("saved");
    if (!actionMatches(remove[0], removeLabel) || globalThis.__jobsExtraInstructions(visibleText, null, remove[0])) return fail("advert");
    stage.removed = true;
    remove[0].click();
    return { removed: true };
  }
  if (step === "upload") {
    if (!stage.removed || !cv || selected) return fail("saved");
    stage.fields = fields;
    stage.bindings = bindings;
    stage.cv = spec.cv;
    return { spec };
  }

  if (cv && spec.cv !== stage.cv) return fail("attachment");
  // A FileList assigned through DataTransfer can have extra entries even
  // when the picker does not have a multiple attribute.
  const matchesValue = (el, value) => el.type === "file" ?
    el.files.length === (value ? 1 : 0) && (!value || el.files[0] === value) :
    el.value === value && fits(el, value);
  if (step === "fill") {
    if (stage.started || selected || !cv || stage.fields.get("cv") !== cv || (stage.menu && !stage.removed)) return fail("saved");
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
        if (input && (el.readOnly || !fits(el, input))) return fail("attachment");
        expected.set(el, input || "");
      }
    }
    stage.started = true;
    const current = new Map([...expected.keys()].map(el => [el, el.type === "file" ? null : el.value]));
    const wasDisabled = submitDisabled();
    const controls = [...form.elements].map(field => ({ field, name: field.name, type: field.type, shown: visible(field) }));
    function changed() {
      if (document.hasFocus()) return "interrupted";
      const stopped = unavailable();
      if (stopped) return stopped;
      // The page can add an identifier without touching any of the nodes
      // we inspected. Query the current account and listing before each event.
      if (location.href !== stage.url || !safeSubmit() || !safeDestination() || action() !== stage.destination ||
          accountEmail() !== stage.email || !matchesListing() ||
          !sameItems(headings, pageHeadings()) || !sameItems(companies, employers()) ||
          controls.length !== form.elements.length || controls.some(({ field, name, type, shown }, index) =>
            form.elements[index] !== field || field.name !== name || field.type !== type || (shown && !visible(field)) ||
            (field.type === "hidden" && (jobKey.test(field.name) ? field.value !== task.listing :
              field.value && sensitive.test(field.name))))) return "mismatch";
      for (const [el, { name, kind }] of bindings) {
        if (!form.contains(el) || el.name !== name || el.matches(":disabled,[aria-disabled=true i]") ||
            kindOf(el) !== kind || !slotMatches(el, kind)) return "mismatch";
        if (!matchesValue(el, current.get(el)) || (el.type !== "file" && !fits(el, expected.get(el)))) return "attachment";
        // An untouched required field can still be empty. A completed
        // field must be valid before the next edit or upload can start.
        if (invalid(el, current.get(el) === expected.get(el))) return "form";
      }
      if ((!wasDisabled && submitDisabled()) || hasErrors()) return "form";
      if (hasQuestions()) return "question";
      if (advertChanged() || globalThis.__jobsExtraInstructions(visibleText)) return "advert";
      if (cv.multiple || letter?.multiple || !documentRule(cv, cvKey) || format(cv) !== spec.cv ||
          (letter && (documentRule(letter, letterKey) !== spec.field || format(letter) !== spec.letter))) return "mismatch";
    }
    let dispatched = false;
    for (const [el, value] of expected) {
      if (!value || el.value === value) continue;
      if (dispatched && !await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
      if (el.value || el.readOnly) return fail("mismatch");
      // A previous change handler can reveal a new instruction. The page
      // can read each value or file as soon as we assign it.
      const issue = changed();
      if (issue) return fail(issue);
      if (el.type === "file") {
        const dt = new DataTransfer();
        dt.items.add(value);
        el.files = dt.files;
      } else {
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      }
      current.set(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (!await globalThis.__jobsExtraInstructions.waitForHandlers()) return fail("interrupted");
      const afterInput = changed();
      if (afterInput) return fail(afterInput);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      dispatched = true;
    }
    stage.expected = expected;
    return { filled: true };
  }

  // Re-parse after change handlers, and again after the single submit grant.
  // Accept either the same File object, or a completed site upload with both
  // a new attachment ID and the exact generated file name in the CV control.
  if (!validating || !stage.expected) return fail("mismatch");
  for (const [el, value] of stage.expected) {
    if (el === stage.fields.get("cv") && selected) {
      if (!menu || !attachmentId || attachmentId === stage.attachmentId || !find("*", menu.group).some(node => text(node.innerText) === value.name) ||
          (cv?.files.length && !matchesValue(cv, value))) return fail("attachment");
    } else if (!el.isConnected || !matchesValue(el, value)) return fail("attachment");
  }
  if (!selected && cv !== stage.fields.get("cv")) return fail("attachment");
  const encoding = submit.hasAttribute("formenctype") ? submit.formEnctype : form.enctype;
  // A native URL-encoded form would submit only the filename. An asynchronous
  // upload must already have a fresh verified attachment ID instead.
  if ((!selected && (!cv.name || encoding !== "multipart/form-data")) ||
      (letter && stage.expected.get(letter) && (!letter.name || (letter.type === "file" && encoding !== "multipart/form-data")))) return fail("attachment");
  if ([...fields.values()].some(el => invalid(el, true)) || !form.checkValidity() ||
      submitDisabled() || hasErrors()) return fail("form");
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
