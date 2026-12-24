import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { dismissCopiesAction } from "@/app/actions/jobs";
import { DuplicateGroups } from "@/components/duplicates";
import { TriageList } from "@/components/triage";
import { EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/auth";
import { duplicateGroups } from "@/lib/duplicate-review";

export const metadata = { title: "Possible duplicates" };

const SHOWN = 25;

export default async function DuplicatesPage() {
  await requireAuth();
  const groups = duplicateGroups();
  return (
    <div className="pb-16">
      <Link href="/jobs" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden /> Jobs
      </Link>
      <PageHeader title="Possible duplicates"
        description="The same vacancy often appears on several sites. Keep the best copy and dismiss the rest. You can restore dismissed jobs at any time, and jobs in Applications are never changed here." />
      <div className="mt-6">
        <TriageList empty={!groups.length} change={dismissCopiesAction}>
          {groups.length ? (
            <>
              <p role="status" className="mb-3 text-sm font-medium tabular-nums text-ink-2">
                {groups.length} {groups.length === 1 ? "vacancy" : "vacancies"} with extra copies{groups.length > SHOWN && `. Showing the newest ${SHOWN}`}
              </p>
              <DuplicateGroups groups={groups.slice(0, SHOWN)} from="/jobs/duplicates" />
            </>
          ) : (
            <EmptyState title="No duplicates to review" description="Listings that look like the same vacancy will appear here."
              action={<LinkButton href="/jobs">Browse jobs</LinkButton>} />
          )}
        </TriageList>
      </div>
    </div>
  );
}
