import "server-only";
import type { ApplicationListItem } from "./applications";
import { calendar } from "./calendar";
import { ukDate, validDateInput } from "./text";

export const FOLLOW_UP_FILTERS = {
  followups: "Follow-ups",
  due: "Due today or overdue",
  overdue: "Overdue",
};

type Filter = keyof typeof FOLLOW_UP_FILTERS;

export function isFollowUpFilter(stage: string): stage is Filter {
  return Object.hasOwn(FOLLOW_UP_FILTERS, stage);
}

export function matchesApplication(a: ApplicationListItem, q: string) {
  return !q || [a.title, a.company, a.location].some(value => value?.toLowerCase().includes(q.toLowerCase()));
}

/** The board and its download use the same search, UK calendar day and ordering. */
export function followUps(apps: ApplicationListItem[], q: string, stage: Filter, today = ukDate()) {
  return apps.filter(a => {
    const day = a.nextActionAt;
    return day && validDateInput(day) && matchesApplication(a, q) &&
      (stage === "followups" || day < today || (stage === "due" && day === today));
  }).sort((a, b) => a.nextActionAt!.localeCompare(b.nextActionAt!));
}

export function followUpCalendar(items: ApplicationListItem[]) {
  return calendar("followup", items.map(({ id, title, company, nextActionAt: day }) => ({ id, title, company, day })));
}
