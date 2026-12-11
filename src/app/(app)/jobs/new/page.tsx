import { requireAuth } from "@/lib/auth";
import Link from "next/link";
import { startRecruiterCallAction, addManualAction, importTextAction, importUrlAction } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/forms";
import { JobFields } from "@/components/job-form";
import { Tabs } from "@/components/tabs";
import { Field, Input, Notice, PageHeader, Textarea } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";
import { jobBackLink, withJobList } from "@/lib/job-search";

export const metadata = { title: "Add job" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ method?: string; from?: string }> }) {
  await requireAuth();
  const { method: requested, from } = await searchParams;
  const back = jobBackLink(from);
  const methodLink = (name: string) => withJobList(`/jobs/new?method=${name}`, back.href);
  const method = requested && ["paste", "agency", "manual"].includes(requested) ? requested : "link";
  const canExtract = aiAvailable("job_extract");
  return (
    <div className="mx-auto max-w-3xl pb-16">
      <PageHeader
        eyebrow={<Link href={back.href} className="inline-flex min-h-9 items-center text-accent hover:underline">← {back.label}</Link>}
        title="Add a job"
        description="Save an advert to review later, or start tracking a conversation with a recruiter."
      />
      <div className="mt-6">
        <Tabs
          active={method}
          items={[
            { key: "link", label: "From a link", href: methodLink("link") },
            { key: "paste", label: "Paste the advert", href: methodLink("paste") },
            { key: "agency", label: "Recruiter call", href: methodLink("agency") },
            { key: "manual", label: "Enter details", href: methodLink("manual") },
          ]}
        />
      </div>

      {method === "link" && (
        <ActionForm protectEdits action={importUrlAction} className="panel mt-5 flex flex-col p-4 sm:p-6 gap-4" messagePosition="top">
          <input type="hidden" name="from" value={back.href} />
          <Field label="Link to the job advert" htmlFor="url" hint={canExtract
            ? "Company career pages work best. If the site blocks imports, paste the advert or use the browser extension."
            : "Use the link to the individual job on the employer’s website."}>
            <Input id="url" name="url" type="url" required placeholder="https://" autoFocus />
          </Field>
          {!canExtract && <Notice>Without an API key, only pages with structured job data can be imported. You can <Link className="underline" href={methodLink("paste")}>save the advert text instead</Link>.</Notice>}
          <div>
            <SubmitButton pendingText="Importing…">Import job</SubmitButton>
            <Link className="ml-4 inline-flex min-h-10 items-center text-sm text-accent hover:underline" href="/settings?tab=extension">Get the browser extension</Link>
          </div>
        </ActionForm>
      )}

      {method === "paste" && (
        <ActionForm protectEdits action={canExtract ? importTextAction : addManualAction} className="panel mt-5 flex flex-col p-4 sm:p-6 gap-4" messagePosition="top">
          <input type="hidden" name="from" value={back.href} />
          {!canExtract && (
            <>
              <Notice>Enter the title yourself to save a pasted advert. For automatic extraction, add an API key in <Link className="underline" href="/settings?tab=ai">Settings</Link>.</Notice>
              <Field label="Job title" htmlFor="title">
                <Input id="title" name="title" maxLength={300} required autoFocus />
              </Field>
              <Field label="Employer (optional)" htmlFor="company">
                <Input id="company" name="company" maxLength={200} />
              </Field>
            </>
          )}
          <Field label="Advert text" htmlFor="text" hint="Copy the whole advert, including the title, employer and requirements.">
            <Textarea id="text" name={canExtract ? "text" : "description"} rows={12} required maxLength={60000} autoFocus={canExtract} />
          </Field>
          <Field label="Link (optional)" htmlFor="url">
            <Input id="url" name="url" type="url" placeholder="https://" />
          </Field>
          <div>
            <SubmitButton pendingText={canExtract ? "Reading advert…" : "Saving…"}>
              Add job
            </SubmitButton>
          </div>
        </ActionForm>
      )}

      {method === "agency" && (
        <ActionForm protectEdits action={startRecruiterCallAction} className="panel mt-5 flex flex-col p-4 sm:p-6 gap-5" messagePosition="top">
          <input type="hidden" name="from" value={back.href} />
          <Field label="Recruitment agency" htmlFor="agency">
            <Input id="agency" name="agency" maxLength={200} required autoFocus />
          </Field>
          <Field label="Role or opportunity (optional)" htmlFor="opportunity" hint="Leave blank for an introductory call.">
            <Input id="opportunity" name="opportunity" maxLength={300} />
          </Field>
          <Field label="Previous correspondence (optional)" htmlFor="note" hint="Paste the message or add your notes for the briefing.">
            <Textarea id="note" name="note" rows={4} maxLength={5000} />
          </Field>
          <div><SubmitButton pendingText="Preparing call…">Prepare recruiter call</SubmitButton></div>
        </ActionForm>
      )}

      {method === "manual" && (
        <ActionForm protectEdits action={addManualAction} className="panel mt-5 flex flex-col p-4 sm:p-6 gap-6" messagePosition="top">
          <input type="hidden" name="from" value={back.href} />
          <JobFields />
          <div>
            <SubmitButton pendingText="Saving…">Add job</SubmitButton>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
