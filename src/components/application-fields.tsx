"use client";

import { useState } from "react";
import { recordsApplication, type Conversation } from "@/lib/application-defaults";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { Field, Select, Textarea } from "./ui";

interface PickerProps {
  kind: "cv" | "cover_letter";
  recorded: boolean;
  omitted: boolean;
  suggested: string;
  options: { value: string; label: string }[];
}

export function ApplicationFields({ initialStatus, initialConversation, defaultsUsed, source, pickers }: {
  initialStatus: ApplicationStatus;
  initialConversation: Conversation;
  defaultsUsed: boolean;
  source: string;
  pickers: (PickerProps & { revision: string })[];
}) {
  const [selectedStatus, setStatus] = useState<ApplicationStatus | null>(null);
  const status = selectedStatus ?? initialStatus;
  const [override, setOverride] = useState<Conversation | null>(null);
  const conversation = override ?? initialConversation;
  const suggest = !defaultsUsed && recordsApplication(status, conversation, source);
  return <>
    <Field label="Status" htmlFor="status" hint={suggest
      ? "Saving records an application dated today. Choose Preparing if you haven’t applied yet. Nothing is sent to the employer."
      : undefined}>
      <Select id="status" name="status" value={status} onChange={e => setStatus(e.target.value as ApplicationStatus)}>
        {Object.entries(APPLICATION_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select>
    </Field>
    <Field label="Conversation with" htmlFor="conversation">
      <Select id="conversation" name={override === null ? undefined : "conversation"} value={conversation}
        onChange={e => setOverride(e.target.value === initialConversation ? null : e.target.value as Conversation)}>
        <option value="employer">Employer</option>
        <option value="agency">Recruitment agency</option>
      </Select>
    </Field>
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-medium">
        <span>Submitted documents</span>
        {suggest && pickers.some(p => p.suggested) && <span className="ml-1.5 text-accent">· Check copies</span>}
      </summary>
      <p className="my-3 text-muted">Check the selected versions or paste what you sent. Saving keeps a copy for preparation.</p>
      {pickers.map(picker => <SubmissionPicker key={picker.kind + picker.revision} {...picker}
        suggested={suggest ? picker.suggested : ""} />)}
    </details>
  </>;
}

function SubmissionPicker({ kind, recorded, omitted, suggested, options }: PickerProps) {
  const [override, setOverride] = useState<string | null>(null);
  const choice = override ?? suggested;
  const displayedChoice = override ?? (omitted ? "remove" : suggested.replace(/^auto\|/, ""));
  const field = `submitted_${kind}`;
  return (
    <Field className="mb-3" label={kind === "cv" ? "Submitted CV" : "Submitted cover letter"} htmlFor={field}>
      <input type="hidden" name={field} value={choice} />
      <Select id={field} value={displayedChoice} wrappedLabel={options.find(o => o.value === displayedChoice)?.label}
        onChange={e => setOverride(e.target.value)}>
        {(!omitted && !suggested) && <option value="">{recorded ? "Keep recorded copy" : "No copy recorded"}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value="paste">Paste the wording I sent</option>
        <option value="remove">{recorded ? "Remove recorded copy" : "No document sent"}</option>
      </Select>
      {choice === "paste" && <Textarea className="mt-2" name={field + "_text"} aria-label={kind === "cv" ? "Submitted CV text" : "Submitted cover letter text"}
        placeholder="Paste the document body, leaving out contact details." rows={5} required maxLength={60000} />}
    </Field>
  );
}
