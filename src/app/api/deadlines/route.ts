import { authOr401 } from "@/lib/auth";
import { calendar, calendarDownload } from "@/lib/calendar";
import { savedDeadlines } from "@/lib/jobs";
import { dateInput } from "@/lib/text";

export async function GET() {
  const denied = await authOr401();
  if (denied) return denied;
  const items = savedDeadlines().map(({ id, title, company, closingDate }) => ({ id, title, company, day: dateInput(closingDate) }));
  return calendarDownload(calendar("deadline", items), "deadlines");
}
