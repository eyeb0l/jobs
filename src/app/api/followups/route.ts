import { listApplications } from "@/lib/applications";
import { authOr401 } from "@/lib/auth";
import { calendarDownload } from "@/lib/calendar";
import { followUpCalendar, followUps, isFollowUpFilter } from "@/lib/followups";

export async function GET(request: Request) {
  const denied = await authOr401();
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const stage = params.get("stage") ?? "";
  const q = (params.get("q") ?? "").trim();
  if (!isFollowUpFilter(stage) || q.length > 200 || params.getAll("stage").length > 1 || params.getAll("q").length > 1) {
    return new Response("Choose a follow-up view in Applications.", { status: 400 });
  }
  const items = followUps(listApplications(), q, stage);
  return calendarDownload(followUpCalendar(items), "follow-ups");
}
