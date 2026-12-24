import { Copy as CopyIcon, Star } from "lucide-react";
import Link from "next/link";
import { dismissCopiesAction } from "@/app/actions/jobs";
import { dismissible, type Copy, type DuplicateGroup } from "@/lib/duplicate-review";
import { jobHref } from "@/lib/job-search";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatDate } from "@/lib/text";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { ClosingDate, REMOTE_LABEL, salaryLabel, statusTone } from "./job-bits";
import { ChangeButton, TriageList } from "./triage";
import { Badge, ScoreChip } from "./ui";

const change = (copy: Copy) => [copy.id, copy.triage, "dismissed", copy.updatedAt].join("|");

/** One listing in a group. Copies share a title, so the button names the source as well. */
function CopyRow({ copy, from, best, label = "Dismiss" }: { copy: Copy; from: string; best?: string; label?: string }) {
  const score = copy.matchScore ?? copy.screenScore ?? copy.prescore;
  const source = SOURCE_LABELS[copy.source] ?? copy.source;
  const site = copy.url && URL.canParse(copy.url) ? new URL(copy.url).hostname.replace(/^www\./, "") : null;
  const facts = [copy.company, copy.location, REMOTE_LABEL[copy.remote], salaryLabel(copy), copy.contractType].filter(Boolean);
  return (
    <li data-testid="duplicate-copy" className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2.5 p-3 sm:grid-cols-[auto_1fr_auto] sm:gap-x-4 sm:px-5 sm:py-4">
      <ScoreChip score={score} estimated={copy.matchScore === null && score !== null} />
      <div className="min-w-0">
        <Link href={jobHref(copy.id, from)} className="font-semibold leading-snug hover:text-accent hover:underline">{copy.title}</Link>
        <p className="mt-0.5 text-[0.86rem] text-ink-2">{facts.join(" · ")}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.84rem] text-muted">
          <span>{source}{site && ` · ${site}`}</span>
          <span>Added {formatDate(copy.createdAt, { day: "numeric", month: "short" })}</span>
          {copy.closingDate && <ClosingDate date={copy.closingDate} />}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
          {best && <Badge tone="good"><Star size={13} aria-hidden /> Best to keep: {best.charAt(0).toLowerCase() + best.slice(1)}</Badge>}
          {copy.applicationStatus && <Badge tone={statusTone(copy.applicationStatus)}>{APPLICATION_STATUSES[copy.applicationStatus as ApplicationStatus]}</Badge>}
          {copy.triage === "saved" && !copy.applicationStatus && <Badge>Saved</Badge>}
          {copy.documents > 0 && <Badge>{copy.documents === 1 ? "1 document" : `${copy.documents} documents`}</Badge>}
          {copy.descriptionTruncated && <Badge tone="outline">Snippet only</Badge>}
        </div>
      </div>
      <div className="col-start-2 sm:col-start-3">
        {copy.held
          ? <span className="inline-flex min-h-9 items-center text-[0.84rem] text-muted">{copy.applicationStatus ? "In Applications" : "May have been sent"}</span>
          : <ChangeButton name="change" value={change(copy)} label={`${label} “${copy.title}” from ${source}${site ? ` (${site})` : ""}`}>{label}</ChangeButton>}
      </div>
    </li>
  );
}

const CHECK = "Some details differ or can’t be compared. Check the adverts before dismissing one.";

export function DuplicateGroups({ groups, from }: { groups: DuplicateGroup[]; from: string }) {
  return (
    <ul className="flex flex-col gap-6">
      {groups.map(({ keep, extras, reason, uncertain }) => {
        const removable = dismissible(extras);
        const heading = `duplicates-${keep.id}`;
        return (
          <li key={keep.id}>
            <section aria-labelledby={heading} className="panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line bg-sunken/60 px-3 py-3 sm:px-5">
                <div className="min-w-0 flex-[1_1_16rem]">
                  <h2 id={heading} className="font-semibold leading-snug">{keep.title}</h2>
                  <p className="mt-0.5 text-[0.86rem] text-muted">{extras.length + 1} listings{uncertain && `. ${CHECK}`}</p>
                </div>
                {removable.length > 0 && (
                  <ChangeButton name="extras" value={`${keep.id}>${removable.map(change).join(",")}`}
                    label={`Keep the best copy of “${keep.title}” and dismiss ${removable.length === 1 ? "the other" : `${removable.length} others`}`}>
                    {removable.length === 1 ? "Dismiss extra copy" : `Dismiss ${removable.length} extra copies`}
                  </ChangeButton>
                )}
              </div>
              <ul className="divide-y divide-line">
                <CopyRow copy={keep} from={from} best={reason} />
                {extras.map(copy => <CopyRow key={copy.id} copy={copy} from={from} />)}
              </ul>
            </section>
          </li>
        );
      })}
    </ul>
  );
}

/** Always mounted, so the message and Undo survive once the last copy has gone. */
export function DuplicateNotice({ id, group, from }: { id: string; group: DuplicateGroup | null; from: string }) {
  const copies = group ? [group.keep, ...group.extras] : [];
  const current = copies.find(copy => copy.id === id);
  const others = copies.filter(copy => copy.id !== id);
  const kept = group?.keep.id === id;
  return (
    <div className={group ? "mb-6" : "has-[[role=status]]:mb-6"}>
      <TriageList empty={!group} change={dismissCopiesAction}>
        {group && current && (
          <section aria-labelledby="duplicates-h" className="panel overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-line bg-sunken/60 px-3 py-3 sm:px-5">
              <div className="flex min-w-0 flex-[1_1_18rem] gap-2.5">
                <CopyIcon size={17} className="mt-1 text-accent" aria-hidden />
                <div className="min-w-0">
                  <h2 id="duplicates-h" className="font-semibold leading-snug">
                    {others.length === 1 ? "Another listing looks like this vacancy" : `${others.length} other listings look like this vacancy`}
                  </h2>
                  <p className="mt-0.5 text-[0.88rem] text-muted">
                    {group.uncertain && `${CHECK} `}
                    {kept ? `This looks like the best copy to keep: ${group.reason.charAt(0).toLowerCase()}${group.reason.slice(1)}.` : "The best copy to keep is marked below."}
                  </p>
                </div>
              </div>
              {!kept && !current.held && <ChangeButton name="change" value={change(current)} label="Dismiss this copy">Dismiss this copy</ChangeButton>}
            </div>
            <ul className="divide-y divide-line">
              {others.map(copy => <CopyRow key={copy.id} copy={copy} from={from} best={copy.id === group.keep.id ? group.reason : undefined} />)}
            </ul>
          </section>
        )}
      </TriageList>
    </div>
  );
}
