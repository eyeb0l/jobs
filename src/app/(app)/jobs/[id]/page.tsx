import { AlertTriangle, ArrowUpRight, Check, CircleDashed, FileText, Mail, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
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
import { ActionForm, SubmitButton } from "@/components/forms";
import { REMOTE_LABEL, salaryLabel, statusTone } from "@/components/job-bits";
import { SubmissionPicker } from "@/components/submission-picker";
import { isPreparationStage } from "@/lib/preparation";
import { Preparation } from "@/components/preparation";
import { submittedDocuments } from "@/lib/submissions";
import { JobFields } from "@/components/job-form";
import { Badge, Button, Card, Field, Input, Notice, ScoreChip, Select, Textarea, buttonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { getApplication } from "@/lib/applications";
import { unresolvedFlags } from "@/lib/cv/doc-types";
import { listDocuments } from "@/lib/documents";
import { getJob } from "@/lib/jobs";
import { VERDICT_LABELS, type ScreenResult } from "@/lib/matching/schema";
import { getCv } from "@/lib/profile";
import { SOURCE_LABELS } from "@/lib/sources";
import { formatDate, relativeDays } from "@/lib/text";
import { APPLICATION_STATUSES, cvIsEmpty, type ApplicationStatus } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const job = getJob((await params).id);
  return { title: job ? job.title : "Job" };
}

const STATUS_LABEL: Record<string, string> = { partial: "Partly evidenced", transferable: "Transferable", not_evidenced: "Not in your CV" };

/** One line for a job that has a quick screen but no full assessment yet. */
function screenSummary(screen: ScreenResult | null, blocker: number | null): string {
  const top = screen?.fit.reduce((best, f) => (f.probability > best.probability ? f : best));
  const likely = top ? `Quick screen: most likely ${VERDICT_LABELS[top.verdict].toLowerCase()}` : "Quick screen estimate";
  const warning = blocker !== null && blocker >= 0.5 ? ", possibly with a hard requirement you can't meet" : "";
  return `${likely}${warning}. An AI assessment explains how your CV lines up.`;
}

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  const { id } = await params;
  const { added } = await searchParams;
  const job = getJob(id);
  if (!job) notFound();
  const app = getApplication(id);
  const docs = listDocuments(id);
  const submitted = submittedDocuments(id);
  const m = job.match;
  const canMatch = aiAvailable("job_match");
  const canWrite = aiAvailable("cv_tailor");
  const hasCv = !cvIsEmpty(getCv().cv);
  const salary = salaryLabel(job);

  return (
    <div className="pb-16">
      <div className="eyebrow mb-3">
        <Link href="/jobs" className="hover:text-ink">
          ← Jobs
        </Link>
      </div>
      {added && <Notice tone="good" className="mb-6">Job added. Check the details below, then tailor your CV when you're ready.</Notice>}
      {job.screenReviewOnly && (
        <Notice className="mb-6">
          <Link href="/jobs/skipped" className="underline">Skipped-vacancy review</Link>: suitability scores are AI estimates, not verified qualifications or eligibility.
          Vacancy availability has not been checked. Check the original advert, closing date and requirements before deciding to apply.
        </Notice>
      )}

      <header className="flex flex-col gap-5 border-b border-line pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[1.9rem] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[2.3rem]">{job.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.95rem] text-muted">
            {job.company && <span className="font-medium text-ink-2">{job.company}</span>}
            {job.location && <span>{job.location}</span>}
            {REMOTE_LABEL[job.remote] && <Badge>{REMOTE_LABEL[job.remote]}</Badge>}
            {salary && <span>{salary}</span>}
            {job.contractType && <span>{job.contractType}</span>}
          </div>
          <div className="mt-2 text-[0.82rem] text-faint">
            {SOURCE_LABELS[job.source] ?? job.source}
            {job.postedAt && ` · posted ${relativeDays(job.postedAt)}`}
            {job.closingDate && ` · closes ${formatDate(job.closingDate)}`}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(job.applyUrl || job.url) && (
            <a href={job.applyUrl || job.url!} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              View advert <ArrowUpRight size={15} aria-hidden />
            </a>
          )}
          <form action={triageAction}>
            <input type="hidden" name="id" value={job.id} />
            <input type="hidden" name="triage" value={job.triage === "saved" ? "new" : "saved"} />
            <Button variant={job.triage === "saved" ? "secondary" : "primary"}>{job.triage === "saved" ? "Saved" : "Save"}</Button>
          </form>
          {job.triage !== "dismissed" ? (
            <form action={triageAction}>
              <input type="hidden" name="id" value={job.id} />
              <input type="hidden" name="triage" value="dismissed" />
              <Button variant="ghost">Not for me</Button>
            </form>
          ) : (
            <Badge tone="outline" className="self-center">
              Dismissed
            </Badge>
          )}
        </div>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_340px]">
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
                      ? "The score is a keyword estimate. An AI assessment weighs your whole CV against the advert."
                      : "Run an assessment to see how your CV lines up."}
                </p>
                {job.matchError && !m && <p className="mt-2 text-[0.88rem] text-bad">Last attempt failed: {job.matchError}</p>}
              </div>
            </div>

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
                    <h3 className="eyebrow mb-3">Where you match</h3>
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
                              <span className="text-[0.76rem] text-muted">
                                · {STATUS_LABEL[g.status]}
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
                This source only provides a snippet.{" "}
                {job.url ? "Open the advert and paste the full text under “Edit details” for a better assessment." : ""}
              </p>
            )}
            <div className="prose-job mt-3 max-h-[640px] overflow-y-auto rounded-[8px] border border-line bg-surface p-5 text-[0.93rem] leading-relaxed text-ink-2">
              {job.description || "No description."}
            </div>
            <details className="mt-6">
              <summary className="cursor-pointer text-[0.9rem] text-muted hover:text-ink">Edit details</summary>
              <ActionForm action={updateJobAction} className="mt-5 flex flex-col gap-5">
                <input type="hidden" name="id" value={job.id} />
                <JobFields job={job} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SubmitButton pendingText="Saving…">Save details</SubmitButton>
                </div>
              </ActionForm>
              <form action={deleteJobAction} className="mt-6 border-t border-line pt-5">
                <input type="hidden" name="id" value={job.id} />
                <Button variant="danger" size="sm">
                  Delete job and its documents
                </Button>
              </form>
            </details>
          </section>
        </div>

        <aside className="flex flex-col gap-5">
          {/* Documents */}
          <Card className="p-5">
            <h2 className="font-semibold">Application documents</h2>
            {job.coverLetterRequested && (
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
              <ActionForm action={generateAction} className="flex flex-col gap-2">
                <input type="hidden" name="id" value={job.id} />
                <SubmitButton name="kind" value="cv" variant="primary" pendingText="Writing… (up to a minute)" disabled={!canWrite || !hasCv}>
                  <FileText size={15} aria-hidden /> Tailor my CV
                </SubmitButton>
                <SubmitButton
                  name="kind"
                  value="cover_letter"
                  variant="secondary"
                  pendingText="Writing… (up to a minute)"
                  disabled={!aiAvailable("cover_letter") || !hasCv}
                >
                  <Mail size={15} aria-hidden /> Write cover letter
                </SubmitButton>
              </ActionForm>
              {!canWrite && <p className="text-[0.8rem] text-muted">Needs an API key — see Settings.</p>}
            </div>
            {docs.length > 0 && (
              <ul className="mt-5 flex flex-col divide-y divide-line border-t border-line">
                {docs.map((d) => {
                  const flags = unresolvedFlags(d.content);
                  return (
                    <li key={d.id}>
                      <Link href={`/documents/${d.id}`} className="flex items-center justify-between gap-3 py-3 text-[0.9rem] hover:text-accent">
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
          <Card id="application-settings" className="scroll-mt-20 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Application</h2>
              {app && <Badge tone={statusTone(app.status)}>{APPLICATION_STATUSES[app.status]}</Badge>}
            </div>
            <ActionForm action={setStatusAction} className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="id" value={job.id} />
              <Field label="Status" htmlFor="status">
                <Select id="status" name="status" defaultValue={app?.status ?? "applied"}>
                  {Object.entries(APPLICATION_STATUSES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Conversation with" htmlFor="conversation">
                <Select id="conversation" name="conversation" defaultValue={app?.conversation ?? "employer"}>
                  <option value="employer">Employer</option>
                  <option value="agency">Recruitment agency</option>
                </Select>
              </Field>
              <details className="text-sm">
                <summary className="cursor-pointer">Submitted documents</summary>
                <p className="my-3 text-muted">Choose the versions you sent or paste their wording. Saving keeps a copy for preparation.</p>
                {(["cv", "cover_letter"] as const).map(kind => {
                  const pinned = submitted.find(d => d.kind === kind);
                  return <SubmissionPicker key={`${kind}:${pinned?.revision ?? ""}`}
                    kind={kind} recorded={!!pinned} options={docs.filter(d => d.kind === kind).map(d => ({
                      value: `${d.id}|${d.updatedAt}`,
                      label: [d.content.kind === "cv" ? `CV · draft ${d.content.draft ?? 1}` : "Cover letter", d.status,
                        formatDate(d.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), d.id.slice(-4)].join(" · "),
                    }))} />;
                })}
              </details>
              <SubmitButton variant={app ? "secondary" : "primary"} pendingText="Saving…">
                {app ? "Update status" : "Track this application"}
              </SubmitButton>
            </ActionForm>
            {isPreparationStage(app?.status) && <a href="#preparation" className="mt-3 inline-block text-sm text-accent underline">Open preparation briefing</a>}
            {app && (
              <ActionForm action={updateAppDetailsAction} className="mt-5 flex flex-col gap-3 border-t border-line pt-5">
                <input type="hidden" name="id" value={job.id} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Applied on" htmlFor="appliedAt">
                    <Input id="appliedAt" name="appliedAt" type="date" defaultValue={app.appliedAt?.slice(0, 10) ?? ""} />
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
          <Card id="application-notes" className="scroll-mt-20 p-5">
            <h2 className="font-semibold">Notes</h2>
            <ActionForm action={addNoteAction} className="mt-3 flex flex-col gap-2" resetOnSuccess>
              <input type="hidden" name="id" value={job.id} />
              <Textarea name="note" rows={3} placeholder="Paste correspondence or add a conversation note…" aria-label="New note" />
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
