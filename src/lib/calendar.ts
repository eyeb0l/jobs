import "server-only";
import { sha256 } from "./crypto";
import { validDateInput } from "./text";

// Fold at 75 octets, counting the continuation space and never splitting a UTF-8 character.
function summary(text: string) {
  const escaped = text.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/[\\,;]/g, "\\$&");
  let line = "SUMMARY:";
  let length = line.length;
  for (const char of escaped) {
    const bytes = Buffer.byteLength(char);
    if (length + bytes > 75) {
      line += "\r\n ";
      length = 1;
    }
    line += char;
    length += bytes;
  }
  return line;
}

type Event = { id: string; title: string; company: string | null; day: string | null };

/** Both downloads are private all-day snapshots. Never include free text, notes or links. */
export function calendar(kind: "followup" | "deadline", items: Event[]) {
  const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Jobs//Calendar//EN"];
  const prefix = kind === "followup" ? "Follow up" : "Closes";
  for (const { id, title, company, day } of items) {
    if (!day || !validDateInput(day)) continue;
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + sha256(kind + ":" + id).slice(0, 32) + "@jobs.invalid",
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + day.replaceAll("-", ""),
      "CLASS:PRIVATE",
      "TRANSP:TRANSPARENT",
      summary(prefix + " · " + title + (company ? " · " + company : "")),
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR", ""].join("\r\n");
}

export function calendarDownload(contents: string, name: "deadlines" | "follow-ups") {
  return new Response(contents, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="jobs-${name}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
