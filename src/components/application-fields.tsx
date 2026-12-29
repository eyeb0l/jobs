"use client";

import { useState } from "react";
import { setStatusAction, updateAppDetailsAction } from "@/app/actions/jobs";
import { recordsApplication, type Conversation } from "@/lib/application-defaults";
import type { DocumentKind, SubmissionSelection } from "@/lib/submissions";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { ActionForm, EditorFields, SubmitButton, type ActionResult } from "./forms";
import { Field, Input, Select, Textarea } from "./ui";

type Details = { appliedAt: string; method: string; nextAction: string; nextActionAt: string; revision: string };

/** A status change or a new note can re-render this page while the details are being edited.
 * Keep the revision with the fields it describes until the form saves successfully. */
export function ApplicationDetailsForm({ jobId, saved }: { jobId: string; saved: Details }) {
  const [draft, setDraft] = useState<Details | null>(null);
  const current = draft ?? saved;
  async function save(previous: ActionResult, data: FormData) {
    const result = await updateAppDetailsAction(previous, data);
    const revision = result?.revision;
    if (result?.ok && revision) {
      // Keep typing that overtook this save, based on the exact write, even if
      // another tab changed the application before the response arrived.
      setDraft(latest => !latest || latest === draft ? null : {
        ...latest, revision,
        method: latest.method === current.method ? current.method.trim() : latest.method,
        nextAction: latest.nextAction === current.nextAction ? current.nextAction.trim() : latest.nextAction,
      });
    }
    return result;
  }
  function field(name: Exclude<keyof Details, "revision">) {
    return {
      id: name, name, value: current[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...current, [name]: event.target.value }),
    };
  }
  return (
    <ActionForm action={save} protectEdits keepFields className="mt-5 flex flex-col gap-3 border-t border-line pt-5">
      <EditorFields className="flex flex-col gap-3">
        <input type="hidden" name="id" value={jobId} />
        <input type="hidden" name="revision" value={current.revision} />
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))]">
          <Field label="Applied on" htmlFor="appliedAt">
            <Input {...field("appliedAt")} type="date" />
          </Field>
          <Field label="Via" htmlFor="method">
            <Input {...field("method")} placeholder="Company site" />
          </Field>
        </div>
        <Field label="Next step" htmlFor="nextAction">
          <Input {...field("nextAction")} placeholder="Follow up with recruiter" />
        </Field>
        <Field label="By" htmlFor="nextActionAt">
          <Input {...field("nextActionAt")} type="date" />
        </Field>
        <SubmitButton variant="ghost" size="sm" pendingText="Saving…">Save</SubmitButton>
      </EditorFields>
    </ActionForm>
  );
}

interface PickerProps {
  kind: DocumentKind;
  recorded: boolean;
  omitted: boolean;
  suggested: string;
  options: { value: string; label: string }[];
}

type Draft = SubmissionSelection & { status?: ApplicationStatus; conversation?: Conversation };

export function ApplicationForm({ jobId, initialStatus, initialConversation, defaultsUsed, source, pickers, revision, canStart }: {
  jobId: string;
  initialStatus?: ApplicationStatus;
  initialConversation: Conversation;
  defaultsUsed: boolean;
  source: string;
  pickers: PickerProps[];
  revision: string;
  canStart: boolean;
}) {
  const [edit, setEdit] = useState<(Draft & { revision: string; untracked: boolean; suggestions: Record<string, string> }) | null>(null);
  // The picker posts a version even when collapsed. A note refresh must not
  // silently swap in a newer document or fill an originally empty choice.
  const suggestions = edit?.suggestions ?? Object.fromEntries(pickers.map(p => [p.kind, p.suggested]));
  const status = edit?.status ?? initialStatus ?? "applied";
  const conversation = edit?.conversation ?? initialConversation;
  const suggest = !defaultsUsed && recordsApplication(status, conversation, source);
  // Starting a note can create a blank Preparing record while this form is being filled in.
  // Otherwise a re-render must not silently pair pending choices with a newer record.
  const reviewed = edit && !(edit.untracked && canStart) ? edit.revision : revision;
  function change(fields: Draft) {
    setEdit(current => ({ ...current, ...fields, revision: reviewed, untracked: !initialStatus, suggestions }));
  }
  async function save(previous: ActionResult, data: FormData) {
    const result = await setStatusAction(previous, data);
    const committed = result?.revision;
    if (result?.ok && committed) {
      // Keep edits made while waiting for a briefing. Discard only fields this save
      // committed so the next save never re-pastes an already recorded copy.
      setEdit(current => !current || current === edit ? null : {
        revision: committed, untracked: false, suggestions: current.suggestions,
        status: current.status === edit?.status ? undefined : current.status,
        conversation: current.conversation === edit?.conversation ? undefined : current.conversation ?? initialConversation,
        cv: current.cv === edit?.cv ? undefined : current.cv,
        cover_letter: current.cover_letter === edit?.cover_letter ? undefined : current.cover_letter,
      });
    }
    return result;
  }
  return <ActionForm action={save} keepFields protectEdits className="mt-4 flex flex-col gap-3">
    <EditorFields className="flex flex-col gap-3">
      <input type="hidden" name="id" value={jobId} />
      <input type="hidden" name="revision" value={reviewed} />
      <Field label="Status" htmlFor="status" hint={suggest
        ? "Saving records an application dated today. Choose Preparing if you haven’t applied yet. Nothing is sent to the employer."
        : undefined}>
        <Select id="status" name="status" value={status} onChange={e => change({ status: e.target.value as ApplicationStatus })}>
          {Object.entries(APPLICATION_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="Conversation with" htmlFor="conversation">
        <Select id="conversation" name={edit?.conversation ? "conversation" : undefined} value={conversation}
          onChange={e => change({ conversation: e.target.value === initialConversation ? undefined : e.target.value as Conversation })}>
          <option value="employer">Employer</option>
          <option value="agency">Recruitment agency</option>
        </Select>
      </Field>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium">
          <span>Submitted documents</span>
          {suggest && pickers.some(p => suggestions[p.kind]) && <span className="ml-1.5 text-accent">· Check copies</span>}
        </summary>
        <p className="my-3 text-muted">Check the selected versions or paste what you sent. Saving keeps a copy for preparation.</p>
        {pickers.map(picker => <SubmissionPicker key={picker.kind} {...picker} draft={edit?.[picker.kind]}
          onChange={(choice, text) => change({ [picker.kind]: { choice, text } })}
          suggested={suggest ? suggestions[picker.kind] : ""} />)}
      </details>
      <SubmitButton variant={initialStatus ? "secondary" : "primary"} pendingText="Saving…">
        {initialStatus ? "Update status" : "Track this application"}
      </SubmitButton>
    </EditorFields>
  </ActionForm>;
}

function SubmissionPicker({ kind, recorded, omitted, suggested, options, draft, onChange }: PickerProps & {
  draft: SubmissionSelection[DocumentKind]; onChange: (choice: string, text?: string) => void;
}) {
  const override = draft?.choice;
  const choice = override ?? suggested;
  const displayedChoice = override ?? (omitted ? "remove" : suggested.replace(/^auto\|/, ""));
  const selected = options.find(o => o.value === displayedChoice);
  const field = `submitted_${kind}`;
  return (
    <Field className="mb-3" label={kind === "cv" ? "Submitted CV" : "Submitted cover letter"} htmlFor={field}>
      <input type="hidden" name={field} value={choice} />
      <Select id={field} value={displayedChoice} wrappedLabel={selected?.label} onChange={e => onChange(e.target.value)}>
        {(override === "" || (!omitted && !suggested)) && <option value="">{recorded ? "Keep recorded copy" : "No copy recorded"}</option>}
        {displayedChoice.includes("|") && !selected && <option value={displayedChoice} disabled>Selected version unavailable</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value="paste">Paste the wording I sent</option>
        <option value="remove">{recorded ? "Remove recorded copy" : "No document sent"}</option>
      </Select>
      {choice === "paste" && <Textarea className="mt-2" name={field + "_text"} aria-label={kind === "cv" ? "Submitted CV text" : "Submitted cover letter text"}
        value={draft?.text ?? ""} onChange={e => onChange("paste", e.target.value)}
        placeholder="Paste the document body, leaving out contact details." rows={5} required maxLength={60000} />}
    </Field>
  );
}
