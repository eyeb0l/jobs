"use client";

import { useState } from "react";
import { quickStatusAction } from "@/app/actions/jobs";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { ActionForm, SubmitButton } from "./forms";
import { Select } from "./ui";

export function StatusSelect({ jobId, status, label, revision }: { jobId: string; status: ApplicationStatus; label: string; revision: string }) {
  const [selection, setSelection] = useState<{ status: ApplicationStatus; revision: string } | null>(null);
  return (
    <ActionForm action={quickStatusAction} className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <input type="hidden" name="id" value={jobId} />
      <input type="hidden" name="revision" value={selection?.revision ?? revision} />
      <Select name="status" value={selection?.status ?? status} aria-label={`Status for ${label}`}
        onChange={event => setSelection({ status: event.target.value as ApplicationStatus, revision })}>
        {Object.entries(APPLICATION_STATUSES).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </Select>
      <SubmitButton variant="secondary" disabled={!selection || selection.status === status} aria-label={`Save status for ${label}`} pendingText="Saving…">Save</SubmitButton>
    </ActionForm>
  );
}
