import { CalendarDays } from "lucide-react";
import type { documentCheck } from "@/lib/jobs";
import { formatDate, ukDate } from "@/lib/text";
import { Badge, cx } from "./ui";

export function DocumentBadges({ requested, check, held }: {
  requested: boolean; check: ReturnType<typeof documentCheck>; held?: boolean;
}) {
  return (
    <>
      {requested && <Badge tone="warn">{check ? "Check letter or statement" : "Cover letter requested"}</Badge>}
      {check === "instructions" && !held && <Badge tone="warn">Check document instructions</Badge>}
      {check === "incomplete" && <Badge>Incomplete advert</Badge>}
      {check === "length" && <Badge>Long advert</Badge>}
    </>
  );
}

export function statusTone(s: string | null) {
  if (s === "offer" || s === "accepted") return "good" as const;
  if (s === "interviewing" || s === "screening") return "accent" as const;
  if (s === "rejected" || s === "withdrawn" || s === "no_response") return "outline" as const;
  return "neutral" as const;
}

export function ClosingDate({ date }: { date: string }) {
  const closing = new Date(date);
  if (Number.isNaN(closing.getTime())) return null;
  const today = ukDate();
  const day = ukDate(closing);
  const tomorrow = Date.parse(day) - Date.parse(today) === 86400_000;
  return (
    <time dateTime={day} title={formatDate(date)} className={cx("inline-flex items-center gap-1", (day <= today || tomorrow) && "font-medium text-warn")}>
      <CalendarDays size={14} aria-hidden />
      {day === today ? "Closes today" : tomorrow ? "Closes tomorrow" :
        `${day < today ? "Closing date passed" : "Closes"} ${formatDate(date, { day: "numeric", month: "short", year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" })}`}
    </time>
  );
}
