"use client";

import { useState } from "react";
import { quickStatusAction } from "@/app/actions/jobs";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { ActionForm, SubmitButton } from "./forms";
import { Select } from "./ui";

export function StatusSelect({ jobId, status, label }: { jobId: string; status: ApplicationStatus; label: string }) {
  const [selection, setSelection] = useState(status);
  return (
    <ActionForm action={quickStatusAction} className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <input type="hidden" name="id" value={jobId} />
      <Select name="status" value={selection} onChange={event => setSelection(event.target.value as ApplicationStatus)} aria-label={`Status for ${label}`}>
        {Object.entries(APPLICATION_STATUSES).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </Select>
      <SubmitButton variant="secondary" disabled={selection === status} aria-label={`Save status for ${label}`} pendingText="Saving…">Save</SubmitButton>
    </ActionForm>
  );
}
