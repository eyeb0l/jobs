"use client";

import { useActionState, useEffect, useState } from "react";
import { createExtensionTokenAction, type TokenResult } from "@/app/actions/settings";
import { SubmitButton } from "./forms";
import { Button, Field, Input, Notice } from "./ui";

/** Creates a connection code (this app's address + a new token) to paste into the extension. Shown once. */
export function ExtensionConnect() {
  const [state, formAction] = useActionState<TokenResult, FormData>(createExtensionTokenAction, null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => setCopied(false), [state]);
  const code = state?.ok && state.token ? `${origin}#${state.token}` : null;

  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Name this browser" htmlFor="ext-name" className="sm:w-72">
          <Input id="ext-name" name="name" placeholder="e.g. MacBook Chrome" maxLength={80} />
        </Field>
        <div>
          <SubmitButton pendingText="Creating…">Create connection code</SubmitButton>
        </div>
      </form>
      {state && !state.ok && <Notice tone="bad">{state.message}</Notice>}
      {code && (
        <div className="fade-in flex flex-col gap-3 rounded-[8px] border border-line bg-surface p-4" key={state?.at}>
          <p className="text-[0.9rem] text-ink-2">
            Paste this into the extension&apos;s settings for <strong>{state?.name}</strong>. It&apos;s only shown once. Anyone with it can add jobs to your list, so don&apos;t share it.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly value={code} aria-label="Connection code" className="font-mono text-[0.8rem]" onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(code).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
