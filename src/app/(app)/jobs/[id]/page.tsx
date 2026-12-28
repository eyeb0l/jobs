import { requireAuth } from "@/lib/auth";
import { AlertTriangle, ArrowLeft, ArrowUpRight, Bookmark, BookmarkCheck, Check, CircleDashed, FileText, Mail, MapPin, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import {
  addNoteAction,
  assessAction,
  deleteJobAction,
  generateAction,
  setStatusAction,
  triageAction,
  updateAppDetailsAction,
  updateJobAction,
} from "@/app/actions/jobs";
import { FastModeToggle } from "@/components/fast-mode";
import { ActionForm, DeleteAction, SubmitButton } from "@/components/forms";
import { ClosingDate, REMOTE_LABEL, RelocationBadges, salaryLabel, statusTone } from "@/components/job-bits";
import { ApplicationFields } from "@/components/application-fields";
import { AttemptBadge, ReviewAttempt } from "@/components/auto-apply";
import { DuplicateNotice } from "@/components/duplicates";
import { directListing } from "@/lib/job-url";
import { duplicatesOf } from "@/lib/duplicate-review";
import { currentAttempt } from "@/lib/auto-apply/queue";
import { getConfig } from "@/lib/settings";
import { isPreparationStage } from "@/lib/preparation";
import { Preparation } from "@/components/preparation";
import { submissionRecords, suggestedDocument } from "@/lib/submissions";
import { JobFields } from "@/components/job-form";
import { Badge, Card, Field, Input, Notice, ScoreChip, Textarea, buttonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { defaultConversation } from "@/lib/application-defaults";
import { getApplication } from "@/lib/applications";
import { unresolvedFlags } from "@/lib/cv/doc-types";
import { listDocuments } from "@/lib/documents";
import { jobBackLink, withJobList } from "@/lib/job-search";
import { documentPassages } from "@/lib/matching/documents";
import { getJob, jobPlacer } from "@/lib/jobs";
import { relocationSummary } from "@/lib/location";
import type { CvHit } from "@/lib/matching/cv";
import { discoveryMatcher } from "@/lib/matching/transfer";
import { VERDICT_LABELS, type ScreenResult } from "@/lib/matching/schema";
import { getCv, getProfile } from "@/lib/profile";
import { SOURCE_LABELS } from "@/lib/sources";
import { dateInput, formatDate, relativeDays } from "@/lib/text";
import { APPLICATION_STATUSES, cvIsEmpty, type ApplicationStatus } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const job = getJob((await params).id);
  return { title: job ? job.title : "Job" };
}

const STATUS_LABEL: Record<string, string> = { partial: "Partly evidenced", transferable: "Transferable", attainable: "Attainable before starting", not_evidenced: "Not in your CV" };

/** One line for a job that has a quick screen but no full assessment yet. */
function screenSummary(screen: ScreenResult | null, blocker: number | null): string {
  const top = screen?.fit.reduce((best, f) => (f.probability > best.probability ? f : best));
  const likely = top ? `Quick screen: most likely ${VERDICT_LABELS[top.verdict].toLowerCase()}` : "Quick screen estimate";
  const warning = blocker !== null && blocker >= 0.5 ? ", possibly with a hard requirement you can't meet" : "";
  return `${likely}${warning}. An AI assessment explains how your CV lines up.`;
}

function AdvertExcerpt({ text, hit }: { text: string; hit: CvHit }) {
  const end = hit.offset + hit.advert.length;
  const before = text.slice(Math.max(0, hit.offset - 70), hit.offset).split(/[.!?•\n]\s*/).at(-1)!;
  const after = text.slice(end, end + 70).split(/[.!?•\n]/)[0];
  return (
    <span>
      {before.length === 70 ? "…" + before.replace(/^\S*\s*/, "") : before}
      <strong className="font-medium text-accent">{hit.advert}</strong>
      {after.length === 70 ? after.replace(/\s*\S*$/, "") + "…" : after}
    </span>
  );
}

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string; existing?: string; from?: string }> }) {
  await requireAuth();
  const { id } = await params;
  const { added, existing, from } = await searchParams;
  const back = jobBackLink(from);
  const job = getJob(id);
  if (!job) notFound();
  const app = getApplication(id);
  const advert = directListing(job.url);
  const attempt = advert && currentAttempt(advert.listing);
  const docs = listDocuments(id);
  const records = submissionRecords(id);
  const submitted = records.filter(record => record.source !== "none");
  const m = job.match;
  const canMatch = aiAvailable("job_match");
  const canWrite = aiAvailable("cv_tailor");
  const canWriteLetter = aiAvailable("cover_letter");
  const warning = job.documentWarning;
  const passages = warning ? documentPassages(job.description, job.documentPolicy) : [];
  const { cv } = getCv();
  const hasCv = !cvIsEmpty(cv);
  const { hits } = discoveryMatcher(cv).match(job.description);
  const { cv_tailor: cvRoute, cover_letter: letterRoute } = getConfig().ai.routes;
  const salary = salaryLabel(job);
  const place = jobPlacer()(job);
  const relocation = relocationSummary(job, place, getProfile());

  return (
    <div className="pb-16">
      <Link href={back.href} className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden /> {back.label}
      </Link>
      {existing && <Notice className="mb-6">This job is already in your list. Your existing record is shown below.</Notice>}
      {attempt && (
        <Notice className="mb-5" tone={attempt.state === "unknown" ? "warn" : "neutral"}>
          <Link href="/settings?tab=auto-apply#activity" className="mr-2 font-medium underline">{advert.site} auto-apply</Link>
          <AttemptBadge state={attempt.state} listing={attempt.listing} />
          {attempt.reason && <p className="mt-1">{attempt.reason}</p>}
          {attempt.job_id === job.id && (attempt.state === "unknown" || attempt.state === "review") && (
            <div className="mt-2"><ReviewAttempt attempt={attempt} rule={getConfig().autoApply} /></div>
          )}
        </Notice>
      )}
      {added && !app && (
        <Notice tone="good" className="mb-6">
          Job added. <a href="#advert-h" className="underline">Check the advert</a> or{" "}
          {canWrite && hasCv
            ? <a href="#documents" className="underline">tailor your CV</a>
            : <a href="#application-settings" className="underline">track your progress</a>}.
        </Notice>
      )}
      {job.screenReviewOnly && (
        <Notice className="mb-6">
          <Link href="/jobs/skipped" className="underline">Skipped-vacancy review</Link>: suitability scores are AI estimates, not verified qualifications or eligibility.
          Vacancy availability has not been checked. Check the original advert, closing date and requirements before deciding to apply.
        </Notice>
      )}

      <DuplicateNotice key={job.id} id={job.id} group={duplicatesOf(job)} from={back.href} />

      <header className="flex flex-col gap-5 border-b border-line pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[1.9rem] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[2.3rem]">{job.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.95rem] text-muted">
            {job.company && <span className="font-medium text-ink-2">{job.company}</span>}
            {job.location && <span>{job.location}</span>}
            {REMOTE_LABEL[job.remote] && !job.location?.toLowerCase().includes(REMOTE_LABEL[job.remote].toLowerCase()) && <Badge>{REMOTE_LABEL[job.remote]}</Badge>}
            {salary && <span>{salary}</span>}
            {job.contractType && <span>{job.contractType}</span>}
            <RelocationBadges place={place} description={job.description} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.85rem] text-muted">
            <span>{SOURCE_LABELS[job.source] ?? job.source}</span>
            {job.postedAt && <span>Posted {relativeDays(job.postedAt)}</span>}
            {job.closingDate && <ClosingDate date={job.closingDate} />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(job.applyUrl || job.url) && (
            <a href={job.url || job.applyUrl!} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              View advert <ArrowUpRight size={15} aria-hidden />
            </a>
          )}
          {job.applyUrl && job.url && job.applyUrl !== job.url && (
            <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              Application page <ArrowUpRight size={15} aria-hidden />
            </a>
          )}
          <form action={triageAction}>
            <input type="hidden" name="id" value={job.id} />
            <input type="hidden" name="triage" value={job.triage === "saved" ? "new" : "saved"} />
            <SubmitButton variant={job.triage === "saved" ? "secondary" : "primary"} title={job.triage === "saved" ? "Remove from saved" : "Save job"}>
              {job.triage === "saved" ? <><BookmarkCheck size={16} aria-hidden /> Saved</> : <><Bookmark size={16} aria-hidden /> Save</>}
            </SubmitButton>
          </form>
          {job.triage === "dismissed" ? (
            <form action={triageAction}>
              <input type="hidden" name="id" value={job.id} />
              <input type="hidden" name="triage" value="new" />
              <SubmitButton variant="secondary">Restore</SubmitButton>
            </form>
          ) : !app && (
            <form action={triageAction}>
              <input type="hidden" name="id" value={job.id} />
              <input type="hidden" name="triage" value="dismissed" />
              <SubmitButton variant="ghost">Not for me</SubmitButton>
            </form>
          )}
        </div>
      </header>

      <nav aria-label="On this job" className="mt-2 flex flex-wrap gap-x-5 text-[0.9rem] font-medium text-accent lg:hidden [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center">
        {isPreparationStage(app?.status) && <a href="#preparation">Briefing</a>}
        <a href="#fit-h">Fit</a>
        <a href="#advert-h">Advert</a>
        <a href="#documents">Documents</a>
        <a href="#application-settings">Application</a>
        <a href="#application-notes">Notes</a>
      </nav>
      <div className="mt-5 grid grid-cols-1 gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div className="min-w-0">
          {app && <Preparation job={job} app={app} documents={submitted} />}
          {/* Fit assessment */}
          <section aria-labelledby="fit-h">
            <div className="flex items-start gap-4">
              <ScoreChip
                score={job.matchScore ?? job.screenScore ?? job.prescore}
                estimated={job.matchScore === null && (job.screenScore ?? job.prescore) !== null}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <h2 id="fit-h" className="text-[1.3rem] font-semibold tracking-[-0.015em]">
                  {m ? VERDICT_LABELS[m.verdict] : "Fit not assessed yet"}
                </h2>
                <p className="mt-1 text-ink-2">
                  {m
                    ? m.headline
                    : job.screenScore !== null
                      ? screenSummary(job.screen, job.screenBlocker)
                      : job.prescore !== null
                      ? "This is the local estimate from when the job was added. An AI assessment weighs your whole CV against the advert."
                      : "Run an assessment to see how your CV lines up."}
                </p>
                {job.matchError && !m && <p className="mt-2 text-[0.88rem] text-bad">Last attempt failed: {job.matchError}</p>}
              </div>
            </div>

            {hits.length > 0 && (
              <details className="mt-4 rounded-lg bg-sunken px-4 py-3 text-sm">
                <summary className="cursor-pointer font-medium">What matches your CV ({hits.length})</summary>
                <p className="mt-2 text-muted">{hits.some(h => h.semanticEvidence) ? "Similar responsibilities are estimated locally from meaning. Check the scope and level of experience required." : hits.some(h => h.transferEvidence) ? "Transferable skills are possible connections you approved. Check the original requirements." : `Shared wording from your current CV and ${job.descriptionTruncated ? "the saved excerpt" : "the advert"}. Check the requirements before applying.`}</p>
                <table className="mt-2 w-full table-fixed text-left">
                  <thead><tr className="text-muted"><th className="w-2/5 py-2 font-medium">Your CV</th><th className="font-medium">Advert</th></tr></thead>
                  <tbody>{hits.map(hit => (
                    <tr key={hit.section + hit.term} className="border-t border-line">
                      <td className="break-words py-2 pr-3">{hit.semanticEvidence ?? hit.transferEvidence ?? hit.term}<span className="block text-xs text-muted">{hit.section}</span></td>
                      <td className="break-words py-2 align-top"><AdvertExcerpt text={job.description} hit={hit} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </details>
            )}

            {relocation.length > 0 && (
              <section aria-labelledby="relocation-h" className="mt-5 flex items-start gap-2.5 rounded-lg bg-sunken px-4 py-3 text-[0.91rem] leading-relaxed">
                <MapPin size={16} className="mt-1 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0">
                  <h3 id="relocation-h" className="font-medium">Relocation</h3>
                  <p className="text-ink-2">{relocation.join(" ")}</p>
                  <Link href="/profile?tab=preferences#relocation" className="mt-1 inline-block text-[0.86rem] font-medium text-accent hover:underline">Edit relocation preferences</Link>
                </div>
              </section>
            )}

            {m && (
              <div className="mt-6 grid gap-6">
                {m.hardBlockers.length > 0 && (
                  <Notice tone="bad">
                    <p className="font-medium">Possible hard requirement</p>
                    <ul className="mt-1 list-disc pl-5">
                      {m.hardBlockers.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </Notice>
                )}
                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <h3 className="eyebrow mb-3">Demonstrated skills</h3>
                    <ul className="flex flex-col gap-3">
                      {m.strengths.map((s, i) => (
                        <li key={i} className="flex gap-2.5">
                          <Check size={17} className="mt-0.5 shrink-0 text-good" aria-hidden />
                          <div>
                            <div className="text-[0.95rem]">{s.point}</div>
                            <div className="text-[0.82rem] text-muted">{s.evidence}</div>
                          </div>
                        </li>
                      ))}
                      {!m.strengths.length && <li className="text-[0.9rem] text-muted">No clear matches found.</li>}
                    </ul>
                  </div>
                  <div>
                    <h3 className="eyebrow mb-1">On their wishlist</h3>
                    <p className="mb-3 text-[0.8rem] text-muted">
                      Your CV evidences about {m.requirementsEvidenced} of {m.requirementsListed} things they list. Few hires tick every box.
                    </p>
                    <ul className="flex flex-col gap-3">
                      {m.gaps.map((g, i) => (
                        <li key={i} className="flex gap-2.5">
                          <CircleDashed size={17} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                          <div>
                            <div className="text-[0.95rem]">
                              {g.requirement}{" "}
                              <span className="block text-[0.8rem] font-medium text-accent">
                                {STATUS_LABEL[g.status]}
                                {g.importance === "essential" ? " · listed as essential" : ""}
                              </span>
                            </div>
                            <div className="text-[0.82rem] text-muted">{g.note}</div>
                          </div>
                        </li>
                      ))}
                      {!m.gaps.length && <li className="text-[0.9rem] text-muted">Nothing notable missing.</li>}
                    </ul>
                  </div>
                </div>
                <dl className="grid gap-x-6 gap-y-3 border-t border-line pt-5 text-[0.9rem] sm:grid-cols-2">
                  <div>
                    <dt className="text-muted">Location</dt>
                    <dd>{m.locationNote}</dd>
                  </div>
                  {m.salaryNote && (
                    <div>
                      <dt className="text-muted">Salary</dt>
                      <dd>{m.salaryNote}</dd>
                    </div>
                  )}
                  {m.applicationNotes && (
                    <div className="sm:col-span-2">
                      <dt className="text-muted">How to apply</dt>
                      <dd>{m.applicationNotes}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )}

            <ActionForm action={assessAction} className="mt-5 flex flex-wrap items-center gap-3">
              <input type="hidden" name="id" value={job.id} />
              <SubmitButton variant={m ? "ghost" : "secondary"} size="sm" pendingText="Assessing…" disabled={!canMatch}>
                <Sparkles size={14} aria-hidden /> {m ? "Re-assess" : "Assess fit"}
              </SubmitButton>
              {!canMatch && <span className="text-[0.84rem] text-muted">Add an API key in <Link href="/settings" className="underline">Settings</Link> to assess fit.</span>}
              {m && job.matchedAt && (
                <span className="text-[0.8rem] text-faint">
                  {job.matchModel} · {formatDate(job.matchedAt)}
                </span>
              )}
            </ActionForm>
          </section>

          {/* Advert */}
          <section className="mt-10 border-t border-line pt-8" aria-labelledby="advert-h">
            <h2 id="advert-h" className="mb-1 text-[1.15rem] font-semibold">
              The advert
            </h2>
            {job.descriptionTruncated && (
              <p className="mb-3 text-[0.85rem] text-warn">
                Some wording may be missing. Paste the full advert under “Edit details” and mark it complete before reassessing.
                If the text already matches the original, check the instructions and apply manually.
              </p>
            )}
            <div className="prose-job mt-3 max-h-[640px] overflow-y-auto rounded-[8px] border border-line bg-surface p-5 text-[0.93rem] leading-relaxed text-ink-2">
              {passages.map(({ start, end }, i) => (
                <Fragment key={start}>
                  {job.description.slice(passages[i - 1]?.end ?? 0, start)}
                  <mark id={`instruction-${i}`} tabIndex={-1} className="scroll-mt-28 rounded-sm bg-warn-soft text-warn">
                    {job.description.slice(start, end)}
                  </mark>
                </Fragment>
              ))}
              {job.description ? job.description.slice(passages.at(-1)?.end ?? 0) : "No description."}
            </div>
            <details className="mt-6">
              <summary className="cursor-pointer text-[0.9rem] text-muted hover:text-ink">Edit details</summary>
              <ActionForm action={updateJobAction} protectEdits className="mt-5 flex flex-col gap-5">
                <input type="hidden" name="id" value={job.id} />
                <JobFields job={job} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SubmitButton pendingText="Saving…">Save details</SubmitButton>
                </div>
              </ActionForm>
              <div className="mt-6 border-t border-line pt-5">
                <DeleteAction action={deleteJobAction} id={job.id} from={back.href} label="Delete job and its documents" title="Delete this job?">
                  This permanently removes “{job.title}”, all its documents, application history, preparation and notes. You can’t undo this.
                </DeleteAction>
              </div>
            </details>
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          {/* Documents */}
          <Card id="documents" className="p-5">
            <h2 className="font-semibold">Application documents</h2>
            {warning ? (
              <Notice tone="warn" className="mt-2">
                {warning}{advert && " Auto-apply will skip this job."}
                {!!passages.length && (
                  <span className="mt-1 flex flex-wrap gap-x-3">
                    {passages.map(({ start }, i) => (
                      <a key={start} href={`#instruction-${i}`} className="font-medium underline">
                        {passages.length > 1 ? `See instruction ${i + 1}` : "See wording in advert"}
                      </a>
                    ))}
                  </span>
                )}
              </Notice>
            ) : job.coverLetterRequested && (
              <p className="mt-2 flex items-center gap-1.5 text-[0.85rem] text-warn">
                <AlertTriangle size={14} aria-hidden /> This advert asks for a cover letter or statement.
              </p>
            )}
            {!hasCv && (
              <p className="mt-2 text-[0.85rem] text-muted">
                <Link href="/profile" className="underline">Add your CV</Link> first; documents are built only from your own facts.
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2">
              <ActionForm action={generateAction} leavesPage className="flex flex-col gap-3">
                <input type="hidden" name="from" value={back.href} />
                <input type="hidden" name="id" value={job.id} />
                {hasCv && <FastModeToggle routes={{ cv: canWrite ? cvRoute : undefined, cover_letter: canWriteLetter ? letterRoute : undefined }} />}
                <SubmitButton name="kind" value="cv" variant="primary" pendingText="Writing… (up to a minute)" disabled={!canWrite || !hasCv}>
                  <FileText size={15} aria-hidden /> Tailor my CV
                </SubmitButton>
                <SubmitButton
                  name="kind"
                  value="cover_letter"
                  variant="secondary"
                  pendingText="Writing… (up to a minute)"
                  disabled={!canWriteLetter || !hasCv}
                >
                  <Mail size={15} aria-hidden /> Write cover letter
                </SubmitButton>
              </ActionForm>
              {(!canWrite || !canWriteLetter) && <p className="text-sm text-muted">Add the missing API key in <Link href="/settings?tab=ai" className="underline">AI settings</Link> to enable writing.</p>}
            </div>
            {docs.length > 0 && (
              <ul className="mt-5 flex flex-col divide-y divide-line border-t border-line">
                {docs.map((d) => {
                  const flags = unresolvedFlags(d.content);
                  return (
                    <li key={d.id}>
                      <Link href={withJobList(`/documents/${d.id}`, back.href)} className="flex items-center justify-between gap-3 py-3 text-[0.9rem] hover:text-accent">
                        <span>
                          {d.content.kind === "cv" ? `Tailored CV${(d.content.draft ?? 1) > 1 ? ` · draft ${d.content.draft}` : ""}` : "Cover letter"}
                          <span className="block text-[0.78rem] text-faint">{formatDate(d.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                        </span>
                        {d.status === "final" ? <Badge tone="good">Final</Badge> : flags ? <Badge tone="warn">{flags} to check</Badge> : <Badge>Draft</Badge>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Application status */}
          <Card id="application-settings" className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Application</h2>
              {app && <Badge tone={statusTone(app.status)}>{APPLICATION_STATUSES[app.status]}</Badge>}
            </div>
            <ActionForm key={job.id} action={setStatusAction} protectEdits refreshFieldsOnSuccess className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="id" value={job.id} />
              <ApplicationFields
                initialStatus={app?.status ?? "applied"} initialConversation={app?.conversation ?? defaultConversation(job.company)}
                defaultsUsed={app?.submissionDefaultsUsed ?? false} source={job.source}
                pickers={(["cv", "cover_letter"] as const).map(kind => {
                  const record = records.find(d => d.kind === kind);
                  const available = docs.filter(d => d.kind === kind);
                  const suggested = !record && (kind === "cv" || !job.documentPolicy.letterRefused) && suggestedDocument(available);
                  return {
                    kind, recorded: !!record && record.source !== "none", omitted: record?.source === "none",
                    revision: record?.source === "none" ? "none" : record?.revision ?? "",
                    suggested: suggested ? `auto|${suggested.id}|${suggested.updatedAt}` : "",
                    options: available.map(d => ({
                      value: `${d.id}|${d.updatedAt}`,
                      label: [d.content.kind === "cv" ? `CV · draft ${d.content.draft ?? 1}${d.status === "final" ? " · final" : ""}` : `Cover letter · ${d.status}`,
                        formatDate(d.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), d.id.slice(-4)].join(" · "),
                    })),
                  };
                })} />
              <SubmitButton variant={app ? "secondary" : "primary"} pendingText="Saving…">
                {app ? "Update status" : "Track this application"}
              </SubmitButton>
            </ActionForm>
            {isPreparationStage(app?.status) && <a href="#preparation" className="mt-2 inline-flex min-h-10 items-center text-sm text-accent underline">Open preparation briefing</a>}
            {app && (
              <ActionForm action={updateAppDetailsAction} protectEdits className="mt-5 flex flex-col gap-3 border-t border-line pt-5">
                <input type="hidden" name="id" value={job.id} />
                <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))]">
                  <Field label="Applied on" htmlFor="appliedAt">
                    <Input id="appliedAt" name="appliedAt" type="date" defaultValue={dateInput(app.appliedAt)} />
                  </Field>
                  <Field label="Via" htmlFor="method">
                    <Input id="method" name="method" defaultValue={app.method ?? ""} placeholder="Company site" />
                  </Field>
                </div>
                <Field label="Next step" htmlFor="nextAction">
                  <Input id="nextAction" name="nextAction" defaultValue={app.nextAction ?? ""} placeholder="Follow up with recruiter" />
                </Field>
                <Field label="By" htmlFor="nextActionAt">
                  <Input id="nextActionAt" name="nextActionAt" type="date" defaultValue={app.nextActionAt ?? ""} />
                </Field>
                <SubmitButton variant="ghost" size="sm" pendingText="Saving…">
                  Save
                </SubmitButton>
              </ActionForm>
            )}
          </Card>

          {/* Notes & timeline */}
          <Card id="application-notes" className="p-5">
            <h2 className="font-semibold">Notes</h2>
            <ActionForm action={addNoteAction} protectEdits className="mt-3 flex flex-col gap-2">
              <input type="hidden" name="id" value={job.id} />
              <Textarea name="note" maxLength={5000} required rows={3} placeholder="Paste correspondence or add a conversation note…" aria-label="New note" />
              {!app && <p className="text-[0.82rem] text-muted">Adding a note starts tracking this job as Preparing.</p>}
              <SubmitButton variant="secondary" size="sm" pendingText="Adding…">
                Add note
              </SubmitButton>
            </ActionForm>
            {app && app.events.length > 0 && (
              <ol className="mt-5 flex flex-col gap-4 border-t border-line pt-5">
                {app.events.map((e) => (
                  <li key={e.id} className="text-[0.88rem]">
                    <div className="text-[0.76rem] text-faint">{formatDate(e.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
                    {e.kind === "note" ? (
                      <p className="mt-0.5 whitespace-pre-wrap text-ink-2">{e.note}</p>
                    ) : e.kind === "document" ? (
                      <p className="mt-0.5 text-muted">{e.note}</p>
                    ) : (
                      <p className="mt-0.5 text-muted">
                        {e.kind === "created" ? "Started tracking" : "Status changed"} · <span className="text-ink-2">{APPLICATION_STATUSES[e.status as ApplicationStatus]}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
