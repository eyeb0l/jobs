import { Bookmark, BookmarkCheck, MapPin, X } from "lucide-react";
import Link from "next/link";
import { triageAction } from "@/app/actions/jobs";
import type { Job } from "@/lib/jobs";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatGBP, relativeDays } from "@/lib/text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { Badge, ScoreChip, cx } from "./ui";

export function salaryLabel(j: Pick<Job, "salaryMin" | "salaryMax" | "salaryText" | "salaryCurrency" | "salaryPeriod">): string | null {
  if (j.salaryText) return j.salaryText;
  if (!j.salaryMin && !j.salaryMax) return null;
  const gbp = !j.salaryCurrency || j.salaryCurrency === "GBP";
  const f = (n: number) => (gbp ? formatGBP(n) : `${j.salaryCurrency} ${Math.round(n).toLocaleString("en-GB")}`);
  const range = j.salaryMin && j.salaryMax && j.salaryMin !== j.salaryMax ? `${f(j.salaryMin)} – ${f(j.salaryMax)}` : f((j.salaryMin || j.salaryMax)!);
  const period = j.salaryPeriod && !/year|annum|annual/i.test(j.salaryPeriod) ? ` per ${j.salaryPeriod.replace(/ly$/, "")}` : "";
  return range + period;
}

export const REMOTE_LABEL: Record<string, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

export function statusTone(s: string | null) {
  if (!s) return "neutral" as const;
  if (s === "offer" || s === "accepted") return "good" as const;
  if (s === "interviewing" || s === "screening") return "accent" as const;
  if (s === "rejected" || s === "withdrawn" || s === "no_response") return "outline" as const;
  return "neutral" as const;
}

export function JobRow({ job, rankShift }: { job: Job; rankShift?: number }) {
  const salary = salaryLabel(job);
  const score = job.matchScore ?? job.screenScore ?? job.prescore;
  return (
    <li className="group relative flex gap-4 border-b border-line py-5 last:border-b-0">
      <ScoreChip score={score} estimated={job.matchScore === null && score !== null} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={`/jobs/${job.id}`} className="text-[1.02rem] font-semibold leading-snug tracking-[-0.005em] after:absolute after:inset-0 hover:underline">
            {job.title}
          </Link>
          {job.applicationStatus && <Badge tone={statusTone(job.applicationStatus)}>{APPLICATION_STATUSES[job.applicationStatus as ApplicationStatus]}</Badge>}
          {job.coverLetterRequested && <Badge tone="warn">Cover letter requested</Badge>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.88rem] text-muted">
          {job.company && <span className="text-ink-2">{job.company}</span>}
          {job.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin size={13} aria-hidden />
              {job.location}
            </span>
          )}
          {REMOTE_LABEL[job.remote] && <span>{REMOTE_LABEL[job.remote]}</span>}
          {salary && <span>{salary}</span>}
        </div>
        <div className="mt-1.5 text-[0.8rem] text-faint">
          {SOURCE_LABELS[job.source] ?? job.source} · {relativeDays(job.postedAt ?? job.createdAt)}
          {!!rankShift && <span className="text-ink-2"> · Adaptive {rankShift > 0 ? "+" : ""}{rankShift.toFixed(1)} pts</span>}
          {job.closingDate && ` · closes ${new Date(job.closingDate).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`}
        </div>
      </div>
      <div className="relative z-10 flex shrink-0 items-start gap-1">
        <form action={triageAction}>
          <input type="hidden" name="id" value={job.id} />
          <input type="hidden" name="triage" value={job.triage === "saved" ? "new" : "saved"} />
          <button
            className={cx("rounded-[6px] p-2 hover:bg-sunken", job.triage === "saved" ? "text-ink" : "text-faint hover:text-ink")}
            aria-label={job.triage === "saved" ? `Unsave ${job.title}` : `Save ${job.title}`}
            title={job.triage === "saved" ? "Saved" : "Save"}
          >
            {job.triage === "saved" ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
          </button>
        </form>
        {job.triage !== "dismissed" && !job.applicationStatus && (
          <form action={triageAction}>
            <input type="hidden" name="id" value={job.id} />
            <input type="hidden" name="triage" value="dismissed" />
            <button className="rounded-[6px] p-2 text-faint hover:bg-sunken hover:text-ink" aria-label={`Dismiss ${job.title}`} title="Not for me">
              <X size={18} />
            </button>
          </form>
        )}
      </div>
    </li>
  );
}
