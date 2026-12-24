import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { dismissCopiesAction } from "@/app/actions/jobs";
import { DuplicateGroups } from "@/components/duplicates";
import { Pages } from "@/components/pages";
import { TriageList } from "@/components/triage";
import { EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/auth";
import { duplicateGroups } from "@/lib/duplicate-review";
import { pageNumber, type SearchParams } from "@/lib/job-search";

export const metadata = { title: "Possible duplicates" };

const PER_PAGE = 25;
const pageHref = (page: number) => page > 1 ? `/jobs/duplicates?page=${page}` : "/jobs/duplicates";

export default async function DuplicatesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAuth();
  const groups = duplicateGroups();
  const pages = Math.max(1, Math.ceil(groups.length / PER_PAGE));
  const page = Math.min(pages, pageNumber((await searchParams).page));
  const offset = (page - 1) * PER_PAGE;
  const shown = groups.slice(offset, offset + PER_PAGE);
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
                {pages > 1 && `${offset + 1}${shown.length === 1 ? "" : `–${offset + shown.length}`} of `}{groups.length} {groups.length === 1 ? "vacancy" : "vacancies"} with extra copies
              </p>
              <DuplicateGroups groups={shown} from={pageHref(page)} />
            </>
          ) : (
            <EmptyState title="No duplicates to review" description="Listings that look like the same vacancy will appear here."
              action={<LinkButton href="/jobs">Browse jobs</LinkButton>} />
          )}
        </TriageList>
        <Pages label="Duplicate pages" page={page} pages={pages} href={pageHref} />
      </div>
    </div>
  );
}
