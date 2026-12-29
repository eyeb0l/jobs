/** Match the extension's comparison without joining adjacent words. */
export function advertWords(text: string) {
  return text.toLowerCase().replace(/[\s•]+/g, " ").trim();
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", ndash: "–", mdash: "—",
  hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", middot: "·", copy: "©", reg: "®", trade: "™",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Convert HTML to readable plain text, keeping paragraphs and list structure. */
export function htmlToText(html: string | null | undefined, inlineSeparator: "" | " " = ""): string {
  if (!html) return "";
  let s = html;
  // Some APIs (Greenhouse) return entity-escaped HTML.
  if (/&lt;\/?[a-z]/i.test(s) && !/<\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<li[^>]*>/gi, "\n• ").replace(/<\/li>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|h[1-6]|ul|ol|tr|table|header|footer|blockquote)>/gi, "\n")
    .replace(/<(p|div|section|article|h[1-6]|ul|ol|tr|table|header|footer|blockquote)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, inlineSeparator);
  s = decodeEntities(s)
    .replace(/\r/g, "")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s;
}

export function normaliseSpace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

const STOP = new Set(
  "a an and or the of for to in on at with by from as is are be this that it its your our we you they their will can may must should within across into per via etc using use including".split(" "),
);

export function tokens(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9][a-z0-9+#.\-/]*[a-z0-9+#]|[a-z0-9]/g) ?? []).filter((t) => !STOP.has(t));
}

/** Empty amounts are optional. Invalid entries must not silently clear a saved preference. */
export function parseSalary(value: string): number | null {
  if (!value.trim()) return null;
  const parts = value.trim().match(/^£?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k)?$/i);
  if (!parts) return NaN;
  const amount = parts[1].replaceAll(",", "") + "." + (parts[2] ?? "0");
  return Number(amount + (parts[3] ? "e3" : ""));
}

export function formatGBP(n: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);
}

export function monthStartUtc(date = new Date()): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString();
}

/** Half-open month used for AI charges, including the evaluator's read-only budget check. */
export function monthRangeUtc(date = new Date()) {
  return [monthStartUtc(date), new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString()] as const;
}

export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { timeZone: "Europe/London", ...opts });
}

const londonDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
});

/** A calendar date in the same time zone as the dates shown by formatDate. */
export function ukDate(date: Date = new Date()): string {
  return londonDay.format(date);
}

/** Move by calendar days first. A UK day can last 23 or 25 hours at a clock change. */
export function ukDayStart(date: Date = new Date(), offset = 0): string {
  const day = new Date(Date.parse(ukDate(date)) + offset * 86400_000).toISOString().slice(0, 10);
  const midnight = new Date(day);
  const earlier = new Date(midnight.getTime() - 3_600_000);
  return (ukDate(earlier) === day ? earlier : midnight).toISOString();
}

/** HTML date fields use a calendar day, including when their source was a timestamp. */
export function dateInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : ukDate(date);
}

export function deadlinePassed(iso: string | null | undefined, today = ukDate()): boolean {
  const day = dateInput(iso);
  return !!day && day < today;
}

export function validDateInput(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day.slice(0, 4) !== "0000" && dateInput(day) === day;
}

export function relativeDays(iso: string | null | undefined, today = new Date()): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = (Date.parse(ukDate(today)) - Date.parse(ukDate(date))) / 86400_000;
  if (days < 0) return formatDate(iso, { day: "numeric", month: "short" });
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} wk ago`;
  return formatDate(iso, { day: "numeric", month: "short" });
}
