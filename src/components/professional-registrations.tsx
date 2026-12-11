"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveProfessionalRegistrationsAction } from "@/app/actions/profile";
import type { ProfessionalRegistration } from "@/lib/types";
import { ActionForm, SubmitButton } from "./forms";
import { Button, Field, Input } from "./ui";

export function ProfessionalRegistrations({ initial, initialRevision }: {
  initial: ProfessionalRegistration[];
  initialRevision: string;
}) {
  const [saved, setSaved] = useState(() => ({ registrations: initial, revision: initialRevision }));

  return (
    <ActionForm
      action={async (_, data) => {
        const result = await saveProfessionalRegistrationsAction(data);
        if (result.ok) setSaved({ registrations: result.registrations, revision: result.revision });
        return result;
      }}
      protectEdits
      refreshFieldsOnSuccess
      className="mt-2 grid gap-4 border-t border-line pt-4"
    >
      <input type="hidden" name="revision" value={saved.revision} />
      <RegistrationFields initial={saved.registrations} />
    </ActionForm>
  );
}

function RegistrationFields({ initial }: { initial: ProfessionalRegistration[] }) {
  const [rows, setRows] = useState(() => initial.map((_, index) => index));
  const nextRow = useRef(initial.length);
  const { pending } = useFormStatus();

  function addRegistration() {
    const row = nextRow.current++;
    setRows((current) => [...current, row]);
  }

  return (
    <fieldset disabled={pending} className="grid min-w-0 gap-5">
      <legend className="mb-2 font-medium">Professional registrations</legend>
      <p className="text-[0.86rem] text-muted">Save these details to your profile for your own reference.</p>
      {rows.length === 0 && <p className="text-[0.86rem] text-muted">No professional registrations added.</p>}
      {rows.map((row, index) => {
        const registration = initial[row];
        return (
          <fieldset key={row} className="grid min-w-0 gap-4 rounded-[8px] border border-line bg-surface p-4 sm:grid-cols-2">
            <legend className="sr-only">Registration {index + 1}</legend>
            <input type="hidden" name="registrationRow" value={row} />
            <Field label="Regulatory body" htmlFor={`regulator-${row}`}>
              <Input id={`regulator-${row}`} name={`regulator-${row}`} defaultValue={registration?.regulator} maxLength={4000} required />
            </Field>
            <Field label="Registration title" htmlFor={`title-${row}`}>
              <Input id={`title-${row}`} name={`title-${row}`} defaultValue={registration?.title} maxLength={4000} required />
            </Field>
            <Field label="Registration number (optional)" htmlFor={`number-${row}`}>
              <Input id={`number-${row}`} name={`number-${row}`} defaultValue={registration?.number} maxLength={4000} />
            </Field>
            <Field label="Status (optional)" htmlFor={`status-${row}`}>
              <Input id={`status-${row}`} name={`status-${row}`} defaultValue={registration?.status} maxLength={4000} />
            </Field>
            <Button
              type="button"
              data-edit=""
              size="sm"
              variant="ghost"
              className="justify-self-start sm:col-span-2"
              aria-label={`Remove registration ${index + 1}`}
              onClick={() => setRows((current) => current.filter((id) => id !== row))}
            >
              <Trash2 size={14} aria-hidden /> Remove
            </Button>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" data-edit="" onClick={addRegistration}>
          <Plus size={16} aria-hidden /> Add registration
        </Button>
        <SubmitButton pendingText="Saving…">Save registrations</SubmitButton>
      </div>
    </fieldset>
  );
}
