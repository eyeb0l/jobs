import "server-only";
import { load, type CheerioAPI } from "cheerio/slim";
import { getMeta, setMeta } from "../settings";
import { htmlToText, normaliseSpace, ukDate, validDateInput } from "../text";
import type { NormalisedJob } from "../types";
import { inferRemote, USER_AGENT } from "./http";

const JOB_APPLY = "https://www.jobapplyni.com";
const NICS = "https://irecruit-ext.hrconnect.nigov.net";
const HSC = "https://jobs.hscni.net";
// JobApplyNI has returned HTTP 403 after 12 requests, including search pages.
const JOB_APPLY_REQUEST_LIMIT = 12;
const NICS_DETAIL_LIMIT = 12;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// These are public HTML listings. Never follow redirects, application links or
// arbitrary URLs from the page. Limit both the response and the whole polling run.
async function page(url: string, deadline: AbortSignal): Promise<CheerioAPI> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
    signal: AbortSignal.any([deadline, AbortSignal.timeout(10_000)]),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw new Error("Vacancy page too large.");
    chunks.push(chunk);
  }
  const $ = load(Buffer.concat(chunks));
  $("script, style, noscript, template").remove();
  return $;
}

// Calendar days as displayed in the UK. Never let Date.parse swap day and month.
function day(text: string): string | null {
  const numeric = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const written = text.match(/\b(\d{1,2}) ([A-Za-z]+) (\d{4})\b/);
  const parts = numeric ?? written;
  if (!parts) return null;
  const month = numeric ? numeric[2] : String(1 + MONTHS.indexOf(parts[2].slice(0, 3)));
  const iso = `${parts[3]}-${month.padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  return validDateInput(iso) ? iso : null;
}

function stillOpen(jobs: NormalisedJob[]) {
  const today = ukDate();
  return jobs.filter((job) => job.closingDate && job.closingDate >= today);
}

function labelledFields(lines: string[]) {
  const fields = new Map<string, string>();
  for (const line of lines) {
    const [key, ...value] = normaliseSpace(line).split(":");
    fields.set(key, value.join(":").trim());
  }
  return fields;
}

function competitionRef(ref?: string) {
  return ref && /^IRC\d+$/i.test(ref) ? ref.toUpperCase() : null;
}

function jobApplyUrl(id: string) {
  return `${JOB_APPLY}/Vacancy/VacancyDetail?Id=${id}`;
}

function jobApplyIds($: CheerioAPI, references: Map<string, string>) {
  const ids: string[] = [];
  for (const a of $("h2.card-title a")) {
    const id = /^\/Vacancy\/VacancyDetail\?Id=(\d+)(?:&|$)/i.exec($(a).attr("href") ?? "")?.[1];
    if (!id) continue;
    ids.push(id);
    const card = $(a).closest(".card");
    if (normaliseSpace(card.find("p.h5").text()) === "NICS") {
      const ref = card.find("dt").filter((_, el) => normaliseSpace($(el).text()) === "Job ref.").next("dd");
      const reference = competitionRef(normaliseSpace(ref.text()));
      if (reference) references.set(id, reference);
    }
  }
  if (!ids.length && !/^0 jobs in\b/i.test(normaliseSpace($("h1.mb-3").text()))) {
    throw new Error("Could not read JobApplyNI search results.");
  }
  return ids;
}

function jobApplyDetail($: CheerioAPI, id: string, url: string): NormalisedJob {
  const card = $(".card-header h1").first().closest(".card");
  const fields = new Map<string, string>();
  for (const label of card.find("dt")) {
    fields.set(normaliseSpace($(label).text()), normaliseSpace($(label).next("dd").text()));
  }
  const title = normaliseSpace(card.find("h1").text());
  const body = card.find(".col-md-8");
  const description = htmlToText($.html(body.children("h3").first().nextAll()));
  const closingDate = day(fields.get("Closing date") ?? "");
  if (fields.get("Vacancy ID") !== id || !title || !description || !closingDate) {
    throw new Error("Could not verify JobApplyNI vacancy details.");
  }
  const company = normaliseSpace(body.find(".card-title").text()) || null;
  const reference = company === "NICS" ? competitionRef(fields.get("Job ref.")) : null;
  const area = fields.get("Area");
  const location = [fields.get("Location"), area?.replace(/^Co /, "County ")].filter(Boolean);
  return {
    source: "jobapplyni", externalId: reference ?? id, url, title, company,
    location: [...new Set(location)].join(", ") || null,
    remote: inferRemote(title, ...location, description),
    salaryText: fields.get("Salary"), contractType: fields.get("Contract Type"),
    description, postedAt: day(fields.get("Published date") ?? ""), closingDate,
  };
}

// Give deferred detail requests priority over new arrivals and previously
// rejected adverts. Only visit IDs that are still on the current pages.
async function fetchDetails(queueKey: string, pending: Set<string>, deadline: AbortSignal, limit: number, visit: (id: string) => Promise<void>) {
  const deferred = (getMeta(queueKey) ?? "").split(",").filter((id) => pending.has(id));
  const queue = [...new Set([...deferred, ...pending])];
  let attempts = 0;
  for (const id of queue) {
    if (attempts >= limit || deadline.aborted) break;
    attempts++;
    await visit(id);
  }
  const remaining = queue.slice(attempts);
  setMeta(queueKey, remaining.join(","));
  return remaining;
}

/** One results page per keyword. Interleave the pages so the first term cannot use up the detail budget. */
export async function fetchJobApplyNI(keywords: string[], known: (id: string, url: string, reference?: string) => boolean, broad = false, allowTerm?: (term: string) => boolean) {
  const deadline = AbortSignal.timeout(45_000);
  const pages: (string[] | null)[] = [];
  const references = new Map<string, string>();
  let failure: unknown;
  // In all-sector mode read consecutive pages up to the detail allowance.
  // Resume at a partly processed page, giving its deferred IDs priority.
  const cursor = "jobapplyni_broad_page";
  const firstPage = broad ? Number(getMeta(cursor)) || 1 : 1;
  // Rejected adverts never become known. Remember attempts on a partly
  // read page so those adverts cannot consume every subsequent allowance.
  const attemptedKey = "jobapplyni_broad_attempted";
  const attempted = new Set(broad ? (getMeta(attemptedKey) ?? "").split(",").filter(Boolean) : []);
  let current = firstPage;
  let nextPage = current;
  for (let i = 0; i < 6 && (broad || i < keywords.length); i++) {
    try {
      if (!broad && allowTerm && !allowTerm(keywords[i])) continue;
      const query = new URLSearchParams(broad
        ? { CurrentPage: String(current), DoSearch: "true" }
        : { keyword: keywords[i], DoSearch: "true" });
      const $ = await page(`${JOB_APPLY}/?${query}`, deadline);
      const pageIds = jobApplyIds($, references);
      pages.push(broad ? pageIds.filter(id => !attempted.has(id)) : pageIds);
      if (broad) {
        const more = $(".paginationBar .page-link").toArray().some(a => normaliseSpace($(a).text()) === "Next");
        nextPage = more ? current + 1 : 1;
        const unread = pages.flat().filter(id => id && !known(id, jobApplyUrl(id), references.get(id)));
        if (!more || unread.length >= JOB_APPLY_REQUEST_LIMIT - pages.length) break;
        current++;
      }
    } catch (err) {
      failure = err;
      pages.push(null);
      if (broad || deadline.aborted) break;
    }
  }
  // A partial set of pages must not overwrite progress on the full set.
  // Track positions that contributed IDs (at most six), never the terms.
  const queueKey = broad ? "jobapplyni_broad_deferred" : "jobapplyni_deferred:" + pages.map((p) => p?.length ? "1" : "0").join("");
  const ids = new Set<string>();
  if (broad) {
    for (const id of pages.flat()) if (id) ids.add(id);
  } else {
    for (let i = 0; pages.some(p => p && i < p.length); i++) {
      for (const p of pages) if (p?.[i]) ids.add(p[i]);
    }
  }
  const jobs: NormalisedJob[] = [];
  const pending = new Set([...ids].filter((id) => !known(id, jobApplyUrl(id), references.get(id))));
  const duplicates = ids.size - pending.size;
  const deferred = await fetchDetails(queueKey, pending, deadline, JOB_APPLY_REQUEST_LIMIT - pages.length, async (id) => {
    const url = jobApplyUrl(id);
    try {
      jobs.push(jobApplyDetail(await page(url, deadline), id, url));
    } catch (err) {
      failure = err;
    }
  });
  if (broad) {
    const partial = pages.findIndex(p => p?.includes(deferred[0]));
    const resume = partial >= 0 ? firstPage + partial : nextPage;
    if (partial !== 0) attempted.clear();
    if (partial >= 0) {
      const remaining = new Set(deferred);
      for (const id of pages[partial]!) if (pending.has(id) && !remaining.has(id)) attempted.add(id);
    }
    setMeta(attemptedKey, [...attempted].join(","));
    setMeta(cursor, String(!pages[0] ? 1 : resume));
  }
  if (!jobs.length && failure) throw failure;
  return {
    jobs: stillOpen(jobs),
    duplicates,
    warning: failure ? "Some searches or adverts could not be read." : undefined,
  };
}

export async function fetchNics(known: (id: string) => boolean): Promise<NormalisedJob[]> {
  const deadline = AbortSignal.timeout(45_000);
  const $ = await page(`${NICS}/jobs/vacancies.aspx`, deadline);
  const jobs: NormalisedJob[] = [];
  for (const item of $(".jobs-story")) {
    const card = $(item);
    const link = card.find("h2 a");
    const href = link.attr("href") ?? "";
    const path = href.startsWith(NICS + "/") ? href.slice(NICS.length) : href;
    const match = /^\/jobs\/vacancies-details\.aspx\?ID=([\da-f-]{36})$/i.exec(path);
    const closingDate = day(normaliseSpace(card.find(".jobs-date").text()));
    const title = normaliseSpace(link.text()).replace(/^IRC\d+\s*-\s*/i, "");
    if (!match || !title || !closingDate) continue;
    const id = match[1].toLowerCase();
    const url = `${NICS}/jobs/vacancies-details.aspx?ID=${id}`;
    const fields = labelledFields(card.find("p").toArray().map((p) => $(p).text()));
    const externalId = competitionRef(fields.get("REF")) ?? id;
    const location = fields.get("LOCATION") || null;
    const description = htmlToText(card.html());
    jobs.push({
      source: "nics", externalId, url, title, company: fields.get("DEPARTMENT") || null,
      location, salaryText: fields.get("SALARY"), remote: inferRemote(title, location, description),
      closingDate, description, descriptionTruncated: true,
    });
  }
  if (!jobs.length && !/no (?:current )?(?:job )?vacancies/i.test($("#Col1").text())) {
    throw new Error("Could not read NI Civil Service vacancies.");
  }
  const open = stillOpen(jobs);
  const pending = new Map(open.filter((job) => !known(job.externalId!)).map((job) => [job.externalId!, job]));
  await fetchDetails("nics_deferred", new Set(pending.keys()), deadline, NICS_DETAIL_LIMIT, async (id) => {
    const job = pending.get(id)!;
    try {
      const detail = await page(job.url!, deadline);
      const blurb = htmlToText(detail(".jobs-blurb").html());
      if (blurb) {
        job.description += "\n\n" + blurb;
        job.remote = inferRemote(job.title, job.location, job.description);
      }
    } catch {
      // Keep the listing summary if the detail page is unavailable.
    }
  });
  return open;
}

/** The public search lists all trusts together. Full job packs require a separate application step. */
export async function fetchHscni(): Promise<NormalisedJob[]> {
  const $ = await page(`${HSC}/Search`, AbortSignal.timeout(15_000));
  const employers = new Map<string, string>();
  for (const option of $("#SearchOrgID option")) {
    employers.set($(option).attr("value") ?? "", normaliseSpace($(option).text()));
  }
  const jobs: NormalisedJob[] = [];
  for (const item of $("article.job-result")) {
    const card = $(item);
    const link = card.find("h2 a").first();
    const path = link.attr("href") ?? "";
    const id = /^\/Job\/(\d+)\/[a-z0-9-]+$/i.exec(path)?.[1];
    const title = normaliseSpace(link.text());
    const closing = normaliseSpace(card.find(".job-closing").text());
    const closingDate = day(closing);
    if (!id || id !== card.attr("data-id") || !title || !closingDate) continue;
    const org = card.find('a[href^="/Organisation/Detail/"]').attr("href")?.match(/Detail\/(\d+)/)?.[1];
    const fields = labelledFields(card.find(".job-overview li").toArray().map((li) => $(li).text()));
    // Many locations name only a hospital or a trust, with no town or postcode.
    const place = fields.get("Location");
    const location = place && !/northern ireland/i.test(place) ? place + ", Northern Ireland" : place || "Northern Ireland";
    const description = [title, normaliseSpace(card.find(".job-ref").text()), htmlToText(card.find(".job-overview").html()), closing].filter(Boolean).join("\n");
    jobs.push({
      source: "hscni", externalId: id, url: HSC + path, title, company: employers.get(org ?? "") || null,
      location, remote: inferRemote(title, location), salaryText: fields.get("Salary"),
      contractType: fields.get("Contract Type"), closingDate, description, descriptionTruncated: true,
    });
  }
  if (!jobs.length && !/no jobs found/i.test($(".jobs").text())) throw new Error("Could not read HSCNI vacancies.");
  return stillOpen(jobs);
}
