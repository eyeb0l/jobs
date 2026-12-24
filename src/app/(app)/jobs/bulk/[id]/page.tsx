import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BulkPackView } from "@/components/bulk-pack";
import { PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/auth";
import { getBulkPack } from "@/lib/bulk-apply";
import { formatDate } from "@/lib/text";

export const metadata = { title: "Bulk apply pack" };

export default async function BulkPackPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const pack = getBulkPack((await params).id);
  if (!pack) notFound();
  return (
    <div className="pb-16">
      <nav aria-label="Back" className="mb-3 flex flex-wrap gap-x-5 text-sm font-medium text-accent">
        <Link href="/jobs" className="inline-flex min-h-9 items-center gap-1.5 hover:underline"><ArrowLeft size={16} aria-hidden /> Jobs</Link>
        <Link href="/jobs/bulk" className="inline-flex min-h-9 items-center hover:underline">All bulk packs</Link>
      </nav>
      <PageHeader title="Ready-to-apply pack"
        description={`Started ${formatDate(pack.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. Download each CV, apply on the employer’s site, then mark it as applied.`} />
      <div className="mt-6"><BulkPackView key={pack.id} initial={pack} /></div>
    </div>
  );
}
