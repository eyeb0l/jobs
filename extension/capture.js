// Injected into the page you're viewing when you click the extension (activeTab), never otherwise.
// Reads the advert: structured JobPosting data, your text selection, or the advert's container,
// plus a best guess at title / employer / location for you to check. The script's last value is its result.
(() => {
  const MAX_TEXT = 150_000;
  const clean = (s) =>
    (s || "")
      .replace(/ /g, " ")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const decode = (s) => clean(new DOMParser().parseFromString(String(s ?? ""), "text/html").documentElement.textContent);
  const selection = window.getSelection?.();
  const selected = clean(String(selection ?? ""));
  const useSelection = selected.length >= 80;
  const fullySelected = (el) => {
    // A mouse selection may include every character without including the element's
    // opening/closing boundary. Compare its non-whitespace text bounds instead.
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let firstText = null;
    let lastText = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      firstText ??= node;
      lastText = node;
    }
    if (!firstText) return false;
    const contents = document.createRange();
    contents.setStart(firstText, firstText.textContent.search(/\S/));
    contents.setEnd(lastText, lastText.textContent.trimEnd().length);
    for (let i = 0; i < selection.rangeCount; i++) {
      const range = selection.getRangeAt(i);
      if (range.compareBoundaryPoints(Range.START_TO_START, contents) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, contents) >= 0) return true;
    }
    return false;
  };
  const visible = (el) => !!el && el.getClientRects().length > 0 && clean(el.innerText).length > 0;
  const first = (selectors, selectedOnly = false) => {
    for (const s of selectors) {
      try {
        for (const el of document.querySelectorAll(s)) {
          if (visible(el) && (!selectedOnly || fullySelected(el))) return el;
        }
      } catch {
        // invalid selector in this browser: skip
      }
    }
    return null;
  };
  const line = (selectors) => clean(first(selectors, useSelection)?.innerText).split("\n")[0].slice(0, 300);

  // Site-specific selectors first (they change, so everything falls back to generic ones).
  const SELECTORS = {
    title: [
      ".job-details-jobs-unified-top-card__job-title",
      ".jobs-unified-top-card__job-title",
      ".top-card-layout__title",
      '[data-testid="jobsearch-JobInfoHeader-title"]',
      ".jobsearch-JobInfoHeader-title",
      '[data-automation="job-detail-title"]',
      '[data-testid="job-title"]',
      "main h1",
      "h1",
    ],
    company: [
      ".job-details-jobs-unified-top-card__company-name",
      ".jobs-unified-top-card__company-name",
      ".topcard__org-name-link",
      '[data-testid="inlineHeader-companyName"]',
      '[data-company-name="true"]',
      '[data-automation="advertiser-name"]',
      '[data-testid="company-name"]',
      '[itemprop="hiringOrganization"]',
      '[class*="company-name" i]',
      '[class*="companyName"]',
    ],
    location: [
      ".job-details-jobs-unified-top-card__primary-description-container .tvm__text",
      ".job-details-jobs-unified-top-card__bullet",
      ".topcard__flavor--bullet",
      '[data-testid="inlineHeader-companyLocation"]',
      '[data-testid="job-location"]',
      '[data-automation="job-detail-location"]',
      '[itemprop="jobLocation"]',
      '[class*="job-location" i]',
      '[class*="jobLocation"]',
    ],
    body: [
      ".jobs-search__job-details--container",
      ".jobs-details",
      ".job-view-layout",
      ".description__text",
      "#jobDescriptionText",
      ".jobsearch-JobComponent",
      '[data-automation="jobAdDetails"]',
      '[data-testid="job-description"]',
      '[class*="job-description" i]',
      '[id*="job-description" i]',
      '[class*="jobDescription"]',
      '[id*="jobDescription"]',
      '[itemprop="description"]',
      "main article",
      "article",
      '[role="main"]',
      "main",
    ],
  };

  // 1. Structured data (schema.org JobPosting), sent raw so the app parses it.
  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((s) => s.textContent || "")
    .filter((t) => /JobPosting/i.test(t))
    .slice(0, 10)
    .map((t) => t.slice(0, 500_000));
  let posting = null;
  const find = (node) => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const f = find(n);
        if (f) return f;
      }
      return null;
    }
    const type = node["@type"];
    if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) return node;
    return node["@graph"] ? find(node["@graph"]) : null;
  };
  // A selection may describe a different vacancy. Only use its own fully selected
  // headings/labels for identity; never the page's JSON-LD or document title.
  for (const block of useSelection ? [] : jsonLd) {
    try {
      posting = find(JSON.parse(block));
    } catch {
      posting = null;
    }
    if (posting) break;
  }
  const org = posting?.hiringOrganization;
  const place = [].concat(posting?.jobLocation ?? [])[0]?.address;
  const ldLocation =
    typeof place === "string" ? place : place ? [place.addressLocality, place.addressRegion].filter((x) => typeof x === "string" && x.trim()).join(", ") : "";

  // 2. The advert text: what you selected, or the advert's container.
  // Compare just the advert on supported boards, even for short listings.
  // The generic fallback may include site navigation and application forms.
  const board = /^(?:www\.)?nijobfinder\.co\.uk$/.test(location.hostname) ? "#job-description .mds-prose"
    : /^(?:www\.)?nijobs\.com$/.test(location.hostname)
      ? "[itemprop=description],[data-at=job-ad-description],[data-testid=job-description],#job-description,#jobDescriptionText" : "";
  const descriptions = board ? [...document.querySelectorAll(board)].filter(visible) : [];
  let bodyText = clean(descriptions[0]?.innerText || first(SELECTORS.body)?.innerText);
  if (!descriptions.length && bodyText.length < 300) bodyText = clean(document.body?.innerText);
  const sourceText = useSelection ? selected : bodyText;
  const text = sourceText.slice(0, MAX_TEXT);
  const incomplete = text.length < sourceText.length || Boolean(board && !useSelection && (
    !descriptions.length || descriptions.some(el => clean(el.innerText) !== bodyText) ||
    [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]")].some(el =>
      visible(el) && /^(?:how to apply|application instructions):?$/i.test(clean(el.innerText)) && !el.closest(board))
  ));

  const fields = {
    title: decode(posting?.title) || line(SELECTORS.title) || (useSelection ? "" : clean(document.title).split(/\s+[|–—-]\s+/)[0]) || "",
    company: decode(typeof org === "string" ? org : org?.name) || line(SELECTORS.company),
    location: decode(ldLocation) || line(SELECTORS.location),
  };
  for (const k of Object.keys(fields)) fields[k] = fields[k].slice(0, 300);

  return {
    url: location.href,
    pageTitle: clean(document.title).slice(0, 1000),
    jsonLd,
    text,
    selection: useSelection,
    incomplete,
    fields,
    source: useSelection ? "selection" : posting ? "structured" : "page",
    words: text ? text.split(/\s+/).length : 0,
  };
})();
