import Link from "next/link";
import { startRecruiterCallAction, addManualAction, importTextAction, importUrlAction } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/forms";
import { JobFields } from "@/components/job-form";
import { Tabs } from "@/components/tabs";
import { Field, Input, Notice, PageHeader, Textarea } from "@/components/ui";
import { aiAvailable } from "@/lib/ai/client";

export const metadata = { title: "Add job" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ method?: string }> }) {
  const { method = "link" } = await searchParams;
  const canExtract = aiAvailable("job_extract");
  return (
    <div className="max-w-3xl pb-16">
      <PageHeader
        eyebrow={<Link href="/jobs" className="hover:text-ink">← Jobs</Link>}
        title="Add a job"
        description="Found something on NIJobs, LinkedIn, a company site or anywhere else? Add it here to track it and tailor your application."
      />
      <div className="mt-6">
        <Tabs
          active={method}
          items={[
            { key: "link", label: "From a link", href: "/jobs/new?method=link" },
            { key: "paste", label: "Paste the advert", href: "/jobs/new?method=paste" },
            { key: "agency", label: "Recruiter call", href: "/jobs/new?method=agency" },
            { key: "manual", label: "Enter details", href: "/jobs/new?method=manual" },
          ]}
        />
      </div>

      {method === "link" && (
        <ActionForm action={importUrlAction} className="mt-8 flex flex-col gap-4" messagePosition="top">
          <Field label="Link to the job advert" htmlFor="url" hint="Works best with company career pages and boards that publish structured job data. Some sites (e.g. LinkedIn) block this; paste the advert text instead.">
            <Input id="url" name="url" type="url" required placeholder="https://" autoFocus />
          </Field>
          {!canExtract && <Notice>Without an API key, only pages with structured job data can be imported.</Notice>}
          <div>
            <SubmitButton pendingText="Importing…">Import job</SubmitButton>
          </div>
        </ActionForm>
      )}

      {method === "paste" && (
        <ActionForm action={importTextAction} className="mt-8 flex flex-col gap-4" messagePosition="top">
          {!canExtract && <Notice tone="warn">Reading pasted adverts needs an API key. Add one in Settings, or use “Enter details”.</Notice>}
          <Field label="Advert text" htmlFor="text" hint="Copy the whole advert, including the title, employer and requirements.">
            <Textarea id="text" name="text" rows={14} required autoFocus />
          </Field>
          <Field label="Link (optional)" htmlFor="url">
            <Input id="url" name="url" type="url" placeholder="https://" />
          </Field>
          <div>
            <SubmitButton pendingText="Reading advert…" disabled={!canExtract}>
              Add job
            </SubmitButton>
          </div>
        </ActionForm>
      )}

      {method === "agency" && (
        <ActionForm action={startRecruiterCallAction} className="mt-8 flex flex-col gap-5" messagePosition="top">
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
        <ActionForm action={addManualAction} className="mt-8 flex flex-col gap-6" messagePosition="top">
          <JobFields />
          <div>
            <SubmitButton pendingText="Saving…">Add job</SubmitButton>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
