"use client";

import { CalendarDays, Check, Undo2, X } from "lucide-react";
import { createContext, use, useActionState, useState, type ReactNode } from "react";
import { followUpAction } from "@/app/actions/followups";
import { SubmitButton } from "./forms";
import { Button, Input, cx } from "./ui";

const FollowUpContext = createContext<{ submit: (data: FormData) => void; pending: boolean } | null>(null);

/** Keep feedback and Undo available even when the changed card leaves the current filter. */
export function FollowUpBoard({ children }: { children: ReactNode }) {
  const [result, submit, pending] = useActionState(followUpAction, null);
  const [dismissed, setDismissed] = useState<typeof result>(null);
  return (
    <FollowUpContext value={{ submit, pending }}>
      <div className="mt-7 space-y-8">{children}</div>
      {result && dismissed !== result && (
        <form action={submit} className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-md items-center gap-2 rounded-xl border border-line-strong bg-surface p-2 pl-4 text-sm shadow-lg md:bottom-6">
          <span role={result.error ? "alert" : "status"} className={cx("min-w-0 flex-1", result.error && "text-bad")}>{result.message}</span>
          {result.undo && (
            <>
              <input type="hidden" name="token" value={result.undo} />
              <SubmitButton name="kind" value="undo" size="sm" variant="ghost" className="text-accent" disabled={pending}>
                <Undo2 size={16} aria-hidden /> Undo
              </SubmitButton>
            </>
          )}
          <button type="button" className="rounded-lg p-2.5 text-muted hover:bg-sunken" aria-label="Close message" onClick={() => setDismissed(result)}>
            <X size={17} aria-hidden />
          </button>
        </form>
      )}
    </FollowUpContext>
  );
}

export function FollowUpControls({ jobId, revision, label, today }: {
  jobId: string; revision: string; label: string; today: string;
}) {
  const { submit, pending } = use(FollowUpContext)!;
  const [editing, setEditing] = useState(false);
  return (
    <form action={submit} className="relative z-10 -mt-2 flex flex-wrap items-center gap-1">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="revision" value={revision} />
      {editing ? (
        <>
          <Input name="day" type="date" aria-label={`New follow-up date for ${label}`} min={today} required autoFocus className="basis-full" />
          <SubmitButton name="kind" value="reschedule" size="sm" disabled={pending} aria-label={`Move follow-up for ${label}`}>
            Move follow-up
          </SubmitButton>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>Cancel</Button>
        </>
      ) : (
        <>
          <SubmitButton name="kind" value="complete" variant="ghost" size="sm" disabled={pending} aria-label={`Complete follow-up for ${label}`}>
            <Check size={16} aria-hidden /> Done
          </SubmitButton>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(true)} aria-label={`Reschedule follow-up for ${label}`}>
            <CalendarDays size={16} aria-hidden /> Reschedule
          </Button>
        </>
      )}
    </form>
  );
}
