import { CalendarDays } from "lucide-react";
import { formatDate, ukDate } from "@/lib/text";
import { cx } from "./ui";

export function statusTone(s: string | null) {
  if (!s) return "neutral" as const;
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
  return (
    <span className={cx("inline-flex items-center gap-1", day <= today && "font-medium text-warn")}>
      <CalendarDays size={14} aria-hidden />
      {day === today ? "Closes today" : `${day < today ? "Closing date passed" : "Closes"} ${formatDate(date, { day: "numeric", month: "short" })}`}
    </span>
  );
}
