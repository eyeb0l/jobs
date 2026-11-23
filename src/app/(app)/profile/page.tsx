import { Download, FileText, Lock } from "lucide-react";
import Link from "next/link";
import { reparseCvAction, saveProfileAction, uploadCvAction } from "@/app/actions/profile";
import { CvEditor } from "@/components/cv-editor";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Tabs } from "@/components/tabs";
import { Card, Field, Input, LinkButton, Notice, PageHeader, Select, Textarea, buttonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { hasExportableFacts, masterCv, masterCvBlocker } from "@/lib/cv/master";
import { renderHtml } from "@/lib/cv/render";
import { getCv, getProfile, registrationRevision } from "@/lib/profile";
import { formatDate } from "@/lib/text";
import { CONTRACT_TYPES, RIGHT_TO_WORK, WORK_MODES, cvIsEmpty } from "@/lib/types";

export const metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string; welcome?: string }> }) {
  const { tab = "cv", welcome } = await searchParams;
  const profile = getProfile();
  const cvRec = getCv();
  const canParse = aiAvailable("cv_parse");

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow="Your details"
        title="Profile"
        description="Everything here is encrypted at rest. Your CV facts are the only source the AI may draw on when writing for you."
      />
      {welcome && (
        <Notice tone="accent" className="mt-6">
          Welcome! Start by adding your CV, then your details and what you're looking for. Job matching and tailoring use all three.
        </Notice>
      )}
      <div className="mt-6">
        <Tabs
          active={tab}
          items={[
            { key: "cv", label: "CV and facts", href: "/profile?tab=cv" },
            { key: "details", label: "Personal details", href: "/profile?tab=details" },
            { key: "preferences", label: "What you're looking for", href: "/profile?tab=preferences" },
            { key: "export", label: "Export CV", href: "/profile?tab=export" },
          ]}
        />
      </div>

      {tab === "details" && (
        <ActionForm action={saveProfileAction} className="mt-8 grid max-w-3xl gap-5 sm:grid-cols-2">
          <input type="hidden" name="section" value="details" />
          <p className="flex items-center gap-2 text-[0.86rem] text-muted sm:col-span-2">
            <Lock size={14} aria-hidden /> Contact details go on your documents but are never sent to AI providers.
          </p>
          <Field label="Full name" htmlFor="fullName" className="sm:col-span-2">
            <Input id="fullName" name="fullName" defaultValue={profile.fullName} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" defaultValue={profile.email} autoComplete="email" />
          </Field>
          <Field label="Phone" htmlFor="phone">
            <Input id="phone" name="phone" type="tel" defaultValue={profile.phone} autoComplete="tel" placeholder="07…" />
          </Field>
          <Field label="Town or city" htmlFor="town">
            <Input id="town" name="town" defaultValue={profile.town} placeholder="Belfast" />
          </Field>
          <Field label="Postcode" htmlFor="postcode" hint="Kept private — only your town appears on documents.">
            <Input id="postcode" name="postcode" defaultValue={profile.postcode} placeholder="BT1" autoComplete="postal-code" />
          </Field>
          <Field label="Region" htmlFor="region">
            <Input id="region" name="region" defaultValue={profile.region} />
          </Field>
          <Field label="Notice period" htmlFor="noticePeriod">
            <Input id="noticePeriod" name="noticePeriod" defaultValue={profile.noticePeriod} placeholder="1 month" />
          </Field>
          <Field label="LinkedIn" htmlFor="linkedin">
            <Input id="linkedin" name="linkedin" defaultValue={profile.linkedin} placeholder="linkedin.com/in/…" />
          </Field>
          <Field label="Website or portfolio" htmlFor="website">
            <Input id="website" name="website" defaultValue={profile.website} />
          </Field>
          <Field label="GitHub" htmlFor="github">
            <Input id="github" name="github" defaultValue={profile.github} />
          </Field>
          <Field label="Minimum salary (£ per year)" htmlFor="salaryMin">
            <Input id="salaryMin" name="salaryMin" inputMode="numeric" defaultValue={profile.salaryMin ?? ""} placeholder="35,000" />
          </Field>
          <Field label="Right to work in the UK" htmlFor="rightToWork">
            <Select id="rightToWork" name="rightToWork" defaultValue={profile.rightToWork}>
              {Object.entries(RIGHT_TO_WORK).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Driving licence" htmlFor="drivingLicence">
            <Select id="drivingLicence" name="drivingLicence" defaultValue={profile.drivingLicence}>
              <option value="unspecified">Prefer not to say</option>
              <option value="full">Full UK licence</option>
              <option value="provisional">Provisional</option>
              <option value="none">None</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <SubmitButton pendingText="Saving…">Save details</SubmitButton>
          </div>
        </ActionForm>
      )}

      {tab === "preferences" && (
        <ActionForm action={saveProfileAction} className="mt-8 grid max-w-3xl gap-6">
          <input type="hidden" name="section" value="preferences" />
          <Field label="Roles you're targeting" htmlFor="targetTitles" hint="One per line. Also used as search keywords unless you set custom ones in Settings.">
            <Textarea id="targetTitles" name="targetTitles" rows={3} defaultValue={profile.targetTitles.join("\n")} placeholder={"Software Engineer\nBackend Developer"} />
          </Field>
          <Field label="Seniority" htmlFor="seniority">
            <Input id="seniority" name="seniority" defaultValue={profile.seniority} placeholder="Mid-level to senior" />
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[0.86rem] font-medium text-ink-2">Ways of working you'd accept</legend>
            <div className="flex flex-wrap gap-5">
              {Object.entries(WORK_MODES).map(([k, v]) => (
                <label key={k} className="flex items-center gap-2 text-[0.94rem]">
                  <input type="checkbox" name="workModes" value={k} defaultChecked={profile.workModes.includes(k as never)} className="h-4 w-4" />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Where you can work (on-site/hybrid)" htmlFor="locations" hint="One per line. Northern Ireland towns are recognised automatically.">
              <Textarea id="locations" name="locations" rows={3} defaultValue={profile.locations.join("\n")} />
            </Field>
            <div className="flex flex-col gap-5">
              <Field label="Maximum commute (miles)" htmlFor="maxCommuteMiles">
                <Input id="maxCommuteMiles" name="maxCommuteMiles" inputMode="numeric" defaultValue={profile.maxCommuteMiles ?? ""} />
              </Field>
              <label className="flex items-center gap-2 text-[0.94rem]">
                <input type="checkbox" name="willingToRelocate" defaultChecked={profile.willingToRelocate} className="h-4 w-4" />
                Open to relocating
              </label>
            </div>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[0.86rem] font-medium text-ink-2">Contract types</legend>
            <div className="flex flex-wrap gap-5">
              {Object.entries(CONTRACT_TYPES).map(([k, v]) => (
                <label key={k} className="flex items-center gap-2 text-[0.94rem]">
                  <input type="checkbox" name="contractTypes" value={k} defaultChecked={profile.contractTypes.includes(k as never)} className="h-4 w-4" />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Exclude jobs mentioning" htmlFor="excludeKeywords" hint="Comma-separated. These are the only automatic exclusions besides location; employer requirements never rule a job out.">
            <Input id="excludeKeywords" name="excludeKeywords" defaultValue={profile.excludeKeywords.join(", ")} placeholder="e.g. commission only, night shifts" />
          </Field>
          <Field label="What you're looking for, in your own words" htmlFor="goals" hint="Helps judge fit and gives cover letters genuine motivation to draw on.">
            <Textarea id="goals" name="goals" rows={4} defaultValue={profile.goals} />
          </Field>
          <Field label="Writing preferences" htmlFor="writingNotes" hint="Optional, e.g. “keep it understated”, “avoid the word ‘passionate’”.">
            <Textarea id="writingNotes" name="writingNotes" rows={2} defaultValue={profile.writingNotes} />
          </Field>
          <div>
            <SubmitButton pendingText="Saving…">Save preferences</SubmitButton>
          </div>
        </ActionForm>
      )}

      {tab === "export" && <ExportCv />}

      {tab === "cv" && (
        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[320px_1fr]">
          <aside className="flex flex-col gap-4">
            <Card className="p-5">
              <h2 className="font-semibold">Upload your CV</h2>
              <p className="mt-1 text-[0.86rem] text-muted">PDF, Word (.docx) or text. {canParse ? "It'll be read into the editable facts on the right." : "Add an API key in Settings to read it automatically."}</p>
              {cvRec.fileName && (
                <p className="mt-3 flex items-center gap-2 text-[0.86rem] text-ink-2">
                  <FileText size={15} aria-hidden /> {cvRec.fileName} · {formatDate(cvRec.updatedAt)}
                </p>
              )}
              <ActionForm action={uploadCvAction} className="mt-4 flex flex-col gap-3">
                <input
                  type="file"
                  name="file"
                  accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  aria-label="CV file"
                  className="text-[0.86rem] file:mr-3 file:rounded-[5px] file:border file:border-line-strong file:bg-surface file:px-3 file:py-1.5 file:text-[0.84rem] file:font-medium file:text-ink"
                />
                <details className="text-[0.86rem]">
                  <summary className="cursor-pointer text-muted">…or paste the text</summary>
                  <Textarea name="pasted" rows={6} className="mt-2 text-[0.85rem]" aria-label="Paste CV text" />
                </details>
                {!cvIsEmpty(cvRec.cv) && <p className="text-[0.8rem] text-warn">Reading a new CV replaces the facts on the right.</p>}
                <SubmitButton pendingText={canParse ? "Reading CV…" : "Uploading…"}>{canParse ? "Upload and read" : "Upload"}</SubmitButton>
              </ActionForm>
              {cvRec.rawText && canParse && (
                <ActionForm action={reparseCvAction} className="mt-3 flex flex-col gap-3">
                  <SubmitButton variant="ghost" size="sm" pendingText="Reading…">
                    Re-read stored CV
                  </SubmitButton>
                </ActionForm>
              )}
            </Card>
            {hasExportableFacts(cvRec.cv) && (
              <LinkButton href="/profile?tab=export" variant="secondary" size="sm" className="self-start">
                <Download size={14} aria-hidden /> Export as a CV
              </LinkButton>
            )}
            {cvRec.parseReport && (
              <p className="px-1 text-[0.8rem] text-muted">
                Last read by {cvRec.parseReport.model} on {formatDate(cvRec.parseReport.parsedAt)}.
              </p>
            )}
          </aside>
          <div className="min-w-0">
            <CvEditor
              parsedAt={cvRec.parseReport?.parsedAt ?? null}
              initial={cvRec.cv}
              lowOverlap={cvRec.parseReport?.lowOverlap ?? []}
              professionalRegistrations={profile.professionalRegistrations}
              registrationRevision={registrationRevision(profile.professionalRegistrations)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const EXPORTS = [
  { format: "pdf", label: "PDF", variant: "primary" },
  { format: "docx", label: "Word", variant: "secondary" },
  { format: "txt", label: "Plain text", variant: "secondary" },
] as const;

/** A general CV built from the saved fact base, for when there's no particular job to tailor it to. */
function ExportCv() {
  const { cv } = getCv();
  const profile = getProfile();
  const blocker = masterCvBlocker(cv, profile);
  if (blocker) {
    return (
      <Notice tone="neutral" className="mt-8 max-w-3xl">
        {blocker}{" "}
        <Link href={hasExportableFacts(cv) ? "/profile?tab=details" : "/profile?tab=cv"} className="font-medium underline underline-offset-2">
          Go there
        </Link>
      </Notice>
    );
  }
  const html = renderHtml(masterCv(cv, profile), { screen: true });
  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
      <aside className="flex flex-col gap-4">
        <Card className="p-5">
          <h2 className="font-semibold">Your CV, as it stands</h2>
          <p className="mt-1 text-[0.86rem] text-muted">
            Built word for word from your saved CV facts and personal details. No AI is involved, and nothing is sent anywhere.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {EXPORTS.map((e) => (
              <a key={e.format} href={`/api/profile/cv?format=${e.format}`} download className={buttonClass(e.variant, "sm")}>
                <Download size={14} aria-hidden /> {e.label}
              </a>
            ))}
          </div>
        </Card>
        <div className="flex flex-col gap-2 px-1 text-[0.8rem] text-muted">
          <p>
            To change what it says, edit your <Link href="/profile?tab=cv" className="underline underline-offset-2">CV and facts</Link> or{" "}
            <Link href="/profile?tab=details" className="underline underline-offset-2">personal details</Link> and save.
          </p>
          <p>Your additional facts, postcode and job preferences are left out.</p>
          <p>Applying for a particular job? A CV tailored to it from the job's page usually does better.</p>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="overflow-hidden rounded-[8px] border border-line bg-white shadow-[0_20px_50px_-30px_rgba(0,0,0,0.35)]">
          <iframe title="CV preview" srcDoc={html} sandbox="" className="h-[78vh] w-full bg-white" />
        </div>
        <p className="mt-2 text-center text-[0.78rem] text-faint">Preview · A4</p>
      </div>
    </div>
  );
}
