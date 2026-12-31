import { requireAuth } from "@/lib/auth";
import { Download, FileText, Lock } from "lucide-react";
import Link from "next/link";
import { reparseCvAction, saveProfileAction, uploadCvAction } from "@/app/actions/profile";
import { CvEditor } from "@/components/cv-editor";
import { ActionForm, SubmitButton } from "@/components/forms";
import { SectionIndex, Tabs } from "@/components/tabs";
import { Card, Field, Input, LinkButton, Notice, PageHeader, Select, Textarea, buttonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { hasExportableFacts, masterCv, masterCvBlocker } from "@/lib/cv/master";
import { renderHtml } from "@/lib/cv/render";
import { cvRevision, getCv, getProfile, registrationRevision } from "@/lib/profile";
import { formatDate } from "@/lib/text";
import { CONTRACT_TYPES, RELOCATION, RELOCATION_SUPPORT, RIGHT_TO_WORK, WORK_MODES, relocationMode, type Profile, type RelocationMode } from "@/lib/types";

export const metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string; welcome?: string }> }) {
  await requireAuth();
  const { tab: requested, welcome } = await searchParams;
  const tab = requested === "details" || requested === "preferences" || requested === "export" ? requested : "cv";
  const profile = getProfile();
  const cvRec = getCv();
  const canParse = aiAvailable("cv_parse");
  const replace = canParse && (hasExportableFacts(cvRec.cv) || cvRec.cv.facts.length)
    ? "Replace your current CV facts, including manual edits, with facts from this file? Professional registrations are kept separately."
    : undefined;

  return (
    <div className="pb-16">
      <PageHeader
        title="Profile"
        description="Your saved facts and preferences guide job matching and writing. Your profile and CV are encrypted at rest."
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
        <ActionForm action={saveProfileAction} saveLabel="Save details" className="panel mt-6 grid max-w-4xl gap-5 sm:grid-cols-2 p-4 sm:p-6">
          <input type="hidden" name="section" value="details" />
          <div className="sm:col-span-2">
            <h2 className="text-lg font-semibold">Contact details</h2>
            <p className="mt-1 flex items-start gap-2 text-[0.86rem] text-muted">
              <Lock className="mt-1" size={14} aria-hidden /> Your name, email and phone are added to documents locally.
            </p>
          </div>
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
          <Field label="LinkedIn" htmlFor="linkedin">
            <Input id="linkedin" name="linkedin" defaultValue={profile.linkedin} placeholder="linkedin.com/in/…" />
          </Field>
          <Field label="Website or portfolio" htmlFor="website">
            <Input id="website" name="website" defaultValue={profile.website} />
          </Field>
          <Field label="GitHub" htmlFor="github">
            <Input id="github" name="github" defaultValue={profile.github} />
          </Field>
          <h2 className="border-t border-line pt-5 text-lg font-semibold sm:col-span-2">Availability and eligibility</h2>
          <Field label="Notice period" htmlFor="noticePeriod">
            <Input id="noticePeriod" name="noticePeriod" defaultValue={profile.noticePeriod} placeholder="1 month" />
          </Field>
          <Field label="Minimum salary (£ per year)" htmlFor="salaryMin" hint="For example, 35,000 or 35.5k.">
            <Input id="salaryMin" name="salaryMin" inputMode="decimal" defaultValue={profile.salaryMin ?? ""} placeholder="35,000" />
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
        </ActionForm>
      )}

      {tab === "preferences" && (
        <ActionForm action={saveProfileAction} saveLabel="Save preferences" className="panel mt-6 grid max-w-4xl gap-6 p-4 sm:p-6">
          <input type="hidden" name="section" value="preferences" />
          <h2 className="text-lg font-semibold">Target roles and working pattern</h2>
          <Field label="Roles you're targeting" htmlFor="targetTitles" hint="Up to 12, one per line. The first 6 are search keywords unless you set your own in Settings.">
            <Textarea id="targetTitles" name="targetTitles" rows={3} defaultValue={profile.targetTitles.join("\n")} placeholder={"Software Engineer\nBackend Developer"} />
          </Field>
          <Field label="Seniority" htmlFor="seniority">
            <Input id="seniority" name="seniority" defaultValue={profile.seniority} placeholder="Mid-level to senior" />
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[0.86rem] font-medium text-ink-2">Ways of working you'd accept</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {Object.entries(WORK_MODES).map(([k, v]) => (
                <label key={k} className="flex min-h-9 items-center gap-2 text-[0.94rem]">
                  <input type="checkbox" name="workModes" value={k} defaultChecked={profile.workModes.includes(k as never)} className="h-4 w-4" />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Where you can work (on-site/hybrid)" htmlFor="locations" hint="Places you can reach from home, one per line. Northern Ireland towns are recognised automatically.">
              <Textarea id="locations" name="locations" rows={3} defaultValue={profile.locations.join("\n")} />
            </Field>
            <Field label="Maximum commute (miles)" htmlFor="maxCommuteMiles">
              <Input id="maxCommuteMiles" name="maxCommuteMiles" type="number" min={0} step="any" inputMode="decimal" defaultValue={profile.maxCommuteMiles ?? ""} />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[0.86rem] font-medium text-ink-2">Contract types</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {Object.entries(CONTRACT_TYPES).map(([k, v]) => (
                <label key={k} className="flex min-h-9 items-center gap-2 text-[0.94rem]">
                  <input type="checkbox" name="contractTypes" value={k} defaultChecked={profile.contractTypes.includes(k as never)} className="h-4 w-4" />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Job titles to filter out" htmlFor="excludeTitles" hint="One per line. Matches whole words anywhere in the title, so “manager” also hides “Sales Manager”. Jobs you’ve saved stay put.">
            <Textarea id="excludeTitles" name="excludeTitles" rows={3} defaultValue={profile.excludeTitles.join("\n")} placeholder={"Sales Executive\nApprentice"} />
          </Field>
          <Field label="Exclude jobs mentioning" htmlFor="excludeKeywords" hint="Comma-separated. Checks the whole advert, not just the title. Employer requirements never rule a job out.">
            <Input id="excludeKeywords" name="excludeKeywords" defaultValue={profile.excludeKeywords.join(", ")} placeholder="e.g. commission only, night shifts" />
          </Field>
          <RelocationFields profile={profile} />
          <h2 className="border-t border-line pt-5 text-lg font-semibold">Goals and writing style</h2>
          <Field label="What you're looking for, in your own words" htmlFor="goals" hint="Helps judge fit and gives cover letters genuine motivation to draw on.">
            <Textarea id="goals" name="goals" rows={4} defaultValue={profile.goals} />
          </Field>
          <Field label="Writing preferences" htmlFor="writingNotes" hint="Optional, e.g. “keep it understated”, “avoid the word ‘passionate’”.">
            <Textarea id="writingNotes" name="writingNotes" rows={2} defaultValue={profile.writingNotes} />
          </Field>
        </ActionForm>
      )}

      {tab === "export" && <ExportCv />}

      {tab === "cv" && (
        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <aside className="flex flex-col gap-4">
            <Card className="p-5">
              <h2 className="font-semibold">Upload your CV</h2>
              <p className="mt-1 text-[0.86rem] text-muted">PDF, Word (.docx) or text, up to 10 MB. {canParse ? "We’ll turn it into facts you can check and edit." : "Add an API key in Settings to read it automatically."}</p>
              {cvRec.fileName && (
                <p className="mt-3 flex items-center gap-2 text-[0.86rem] text-ink-2">
                  <FileText size={15} aria-hidden /> {cvRec.fileName} · {formatDate(cvRec.updatedAt)}
                </p>
              )}
              <ActionForm action={uploadCvAction} protectEdits confirmMessage={replace} className="mt-4 flex flex-col gap-3">
                <input type="hidden" name="storedAt" value={cvRec.updatedAt ?? ""} />
                <input
                  type="file"
                  name="file"
                  accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  aria-label="CV file"
                  className="text-[0.86rem] file:mr-3 file:rounded-[5px] file:border file:border-line-strong file:bg-surface file:px-3 file:py-2.5 file:text-[0.84rem] file:font-medium file:text-ink"
                />
                <details className="text-[0.86rem]">
                  <summary className="min-h-10 py-2 font-medium text-accent">…or paste the text</summary>
                  <Textarea name="pasted" rows={6} className="mt-2" aria-label="Paste CV text" />
                </details>
                {replace && <p className="text-[0.84rem] text-warn">Reading a CV replaces your current facts and manual edits.</p>}
                <SubmitButton pendingText={canParse ? "Reading CV…" : "Uploading…"}>{canParse ? "Upload and read" : "Upload"}</SubmitButton>
              </ActionForm>
              {cvRec.rawText && canParse && (
                <ActionForm action={reparseCvAction} confirmMessage={replace} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="storedAt" value={cvRec.updatedAt ?? ""} />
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
            <SectionIndex links={[
              ["headline-and-profile", "Headline and profile"], ["experience", "Experience"], ["education", "Education and registrations"],
              ["skills", "Skills"], ["certifications", "Certifications"], ["projects", "Projects"],
              ["additional-facts", "Additional facts"], ["languages-and-interests", "Languages and interests"],
            ]} />
          </aside>
          <div className="min-w-0">
            <CvEditor
              parsedAt={cvRec.parseReport?.parsedAt ?? null}
              initial={cvRec.cv}
              initialRevision={cvRevision(cvRec.cv)}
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

const STANCE_HINTS: Record<RelocationMode, string> = {
  no: "Skip jobs that would mean moving.",
  open: "Consider jobs in the places you’d move to alongside ones near home.",
  seeking: "You plan to move, so a job in one of your places counts as a good location.",
};

/** Hiding the details with CSS keeps them in the form, so switching to “Staying local” and back loses nothing. */
function RelocationFields({ profile }: { profile: Profile }) {
  const mode = relocationMode(profile);
  return (
    <div id="relocation" className="group/relocation grid gap-5 border-t border-line pt-5">
      <fieldset className="grid gap-1">
        <legend className="mb-2"><h2 className="text-lg font-semibold">Relocation</h2></legend>
        {(Object.keys(RELOCATION) as RelocationMode[]).map((value) => (
          <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 has-checked:bg-accent-soft">
            <input type="radio" name="relocation" value={value} defaultChecked={mode === value} className="mt-1 size-4 shrink-0" />
            <span className="text-[0.94rem] font-medium">{RELOCATION[value]}<span className="block text-[0.86rem] font-normal text-muted">{STANCE_HINTS[value]}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-5 group-has-[input[name=relocation][value=no]:checked]/relocation:hidden sm:grid-cols-2">
        <Field label="Places you’d move to" htmlFor="relocationLocations" hint="Cities, regions or countries, one per line. Leave blank if you’d move anywhere." className="sm:col-span-2">
          <Textarea id="relocationLocations" name="relocationLocations" rows={3} defaultValue={profile.relocationLocations.join("\n")} placeholder={"Edinburgh\nNorth West England\nIreland"} />
        </Field>
        <Field label="When you could move" htmlFor="relocationTimeline" hint="In your own words. A cover letter for a job there may mention it.">
          <Input id="relocationTimeline" name="relocationTimeline" maxLength={200} defaultValue={profile.relocationTimeline} placeholder="Within two months of an offer" />
        </Field>
        <Field label="Help with moving costs" htmlFor="relocationSupport" hint="Guides job matching and form answers. Never mentioned in cover letters.">
          {/* React resets the form after a save but leaves a select on its old default, so a second save would undo the first. */}
          <Select key={profile.relocationSupport} id="relocationSupport" name="relocationSupport" defaultValue={profile.relocationSupport}>
            {Object.entries(RELOCATION_SUPPORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <p className="text-[0.86rem] text-muted sm:col-span-2">
          Your places and timing are sent to your AI provider when it matches jobs, writes letters or answers forms, so leave out addresses, phone numbers and other private details.
        </p>
        <p className="text-[0.86rem] text-muted sm:col-span-2">
          Jobs already in your list are sorted by these places as soon as you save. Filter by location on the <Link href="/jobs?location=relocation" className="underline underline-offset-2">Jobs page</Link>.
          New places are searched from your next fetch. <Link href="/settings?tab=sources#search" className="underline underline-offset-2">See what’s searched</Link>
        </p>
      </div>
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
    <div className="mt-8 grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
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
