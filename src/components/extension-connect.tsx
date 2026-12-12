"use client";

import { useActionState, useEffect, useState } from "react";
import { createExtensionTokenAction, type TokenResult } from "@/app/actions/settings";
import { SubmitButton } from "./forms";
import { Button, Field, Input, Notice } from "./ui";

/** Creates a connection code (this app's address + a new token) to paste into the extension. Shown once. */
export function ExtensionConnect({ connections }: { connections: { id: string; autofill: boolean }[] }) {
  const [state, formAction] = useActionState<TokenResult, FormData>(createExtensionTokenAction, null);
  const [origin, setOrigin] = useState("");
  const [copy, setCopy] = useState<"idle" | "copied" | "manual">("idle");
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => setCopy("idle"), [state]);
  const connection = connections.find(c => c.id === state?.id);
  const code = connection && state?.ok && state.token ? `${origin}#${state.token}` : null;

  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-col gap-3">
        <Field label="Name this browser" htmlFor="ext-name" className="sm:w-72">
          <Input id="ext-name" name="name" placeholder="e.g. MacBook Chrome" maxLength={80} />
        </Field>
        <label className="flex items-start gap-2.5">
          <input type="checkbox" name="autofill" defaultChecked className="mt-1 h-4 w-4" />
          <span className="text-[0.9rem]">
            <span className="font-medium">Also let it fill in application forms</span>
            <span className="block text-[0.84rem] text-muted">It can then read your contact details and have answers written from your CV, for forms you choose to fill.</span>
          </span>
        </label>
        <div>
          <SubmitButton pendingText="Creating…">Create connection code</SubmitButton>
        </div>
      </form>
      {state && !state.ok && <Notice tone="bad">{state.message}</Notice>}
      {code && (
        <div className="fade-in flex flex-col gap-3 rounded-[8px] border border-line bg-surface p-4" key={state?.at}>
          <p className="text-[0.9rem] text-ink-2">
            Paste this into the extension&apos;s settings for <strong>{state?.name}</strong>. It&apos;s only shown once. Anyone with it can add jobs to your list{connection?.autofill ? ", see your contact details and have answers written from your CV" : ""}, so don&apos;t share it.
            {connection?.autofill && " If you enable automatic NIJobs submissions for this connection, its code can also collect the generated application files."}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly id="connection-code" value={code} aria-label="Connection code" className="font-mono text-[0.8rem]" onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code);
                  setCopy("copied");
                } catch {
                  setCopy("manual");
                  document.getElementById("connection-code")?.focus();
                }
              }}
            >
              <span aria-live="polite">{copy === "copied" ? "Copied" : "Copy"}</span>
            </Button>
          </div>
          {copy === "manual" && <Notice tone="warn">Clipboard access is unavailable. Copy the selected code manually.</Notice>}
        </div>
      )}
    </div>
  );
}
