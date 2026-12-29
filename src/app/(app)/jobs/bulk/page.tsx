import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { Badge, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/auth";
import { recentBulkPacks } from "@/lib/bulk-apply";
import { formatDate } from "@/lib/text";

export const metadata = { title: "Bulk apply packs" };

export default async function BulkPacksPage() {
  await requireAuth();
  const packs = recentBulkPacks();
  return (
    <div className="pb-16">
      <Link href="/jobs" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-accent hover:underline"><ArrowLeft size={16} aria-hidden /> Jobs</Link>
      <PageHeader title="Bulk apply packs" description="Select jobs in your list, then choose “Bulk apply” to review the jobs and reuse or write CVs. Recent packs are kept here." />
      <div className="mt-6">
        {packs.length ? (
          <ul className="panel divide-y divide-line">
            {packs.map(pack => {
              const total = pack.titles.length;
              const missing = total - pack.ready - pack.active;
              return (
                <li key={pack.id} className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 hover:bg-accent-soft/35 sm:px-5">
                  <div className="min-w-0">
                    <Link href={`/jobs/bulk/${pack.id}`} className="font-semibold after:absolute after:inset-0 hover:text-accent hover:underline">
                      {pack.titles.slice(0, 2).join(", ")}{total > 2 && ` and ${total - 2} more`}
                    </Link>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatDate(pack.createdAt, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {total} {total === 1 ? "job" : "jobs"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pack.active > 0 && <Badge tone="accent">Generating</Badge>}
                    <Badge tone={pack.ready === total ? "good" : "neutral"}>{pack.ready} of {total} written</Badge>
                    {missing > 0 && <Badge tone="warn">{missing} not written</Badge>}
                    {pack.applied > 0 && <Badge>{pack.applied} applied</Badge>}
                    <ArrowRight size={16} aria-hidden className="ml-1 text-faint max-sm:hidden" />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title="No bulk packs yet" description="Tick jobs in your list to start your first one." action={<LinkButton href="/jobs">Browse jobs</LinkButton>} />
        )}
      </div>
    </div>
  );
}
