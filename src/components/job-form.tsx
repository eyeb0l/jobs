import type { EditableJob } from "@/lib/jobs";
import { dateInput } from "@/lib/text";
import { Field, Input, Select, Textarea } from "./ui";

export function JobFields({ job }: { job?: EditableJob }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {job && <input type="hidden" name="advertRevision" value={job.advertRevision} />}
      <Field label="Job title" htmlFor="title" className="sm:col-span-2">
        <Input id="title" name="title" maxLength={300} required defaultValue={job?.title} />
      </Field>
      <Field label="Employer" htmlFor="company">
        <Input id="company" name="company" maxLength={200} defaultValue={job?.company ?? ""} />
      </Field>
      <Field label="Location" htmlFor="location">
        <Input id="location" name="location" maxLength={300} defaultValue={job?.location ?? ""} placeholder="Belfast" />
      </Field>
      <Field label="Work mode" htmlFor="remote">
        <Select id="remote" name="remote" defaultValue={job?.remote ?? "unknown"}>
          <option value="unknown">Not stated</option>
          <option value="onsite">On-site</option>
          <option value="hybrid">Hybrid</option>
          <option value="remote">Remote</option>
        </Select>
      </Field>
      <Field label="Salary" htmlFor="salaryText">
        <Input id="salaryText" name="salaryText" defaultValue={job?.salaryText ?? ""} placeholder="£35,000 – £42,000" />
      </Field>
      <Field label="Contract" htmlFor="contractType">
        <Input id="contractType" name="contractType" defaultValue={job?.contractType ?? ""} placeholder="Permanent, full time" />
      </Field>
      <Field label="Closing date" htmlFor="closingDate">
        <Input id="closingDate" name="closingDate" type="date" defaultValue={dateInput(job?.closingDate)} />
      </Field>
      <Field label="Link to advert" htmlFor="url" className="sm:col-span-2">
        <Input id="url" name="url" type="url" defaultValue={job?.url ?? ""} placeholder="https://" />
      </Field>
      <Field label="Advert text" htmlFor="description" className="sm:col-span-2" hint="The fuller the description, the better the assessment and tailoring.">
        <Textarea id="description" name="description" maxLength={60000} rows={12} defaultValue={job?.description ?? ""} />
      </Field>
      {job?.descriptionUnverified ? (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input className="mt-0.5 size-4 shrink-0" type="checkbox" name="verifyAdvert" />
          I’ve checked the original page. The text above includes the full advert and all the application instructions.
        </label>
      ) : job?.descriptionTruncated && (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input className="mt-0.5 size-4" type="checkbox" name="completeAdvert" />
          I’ve replaced the incomplete text with the full advert, including how to apply.
        </label>
      )}
    </div>
  );
}
