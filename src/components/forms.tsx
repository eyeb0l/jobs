"use client";

import { Fragment, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button, Notice, cx } from "./ui";

export type ActionResult = { ok: boolean; message?: string; at?: number } | null;

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  size,
  className,
  name,
  value,
  disabled,
  formAction,
}: {
  children: ReactNode;
  pendingText?: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  className?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
  formAction?: (fd: FormData) => void;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} className={className} disabled={pending || disabled} name={name} value={value} formAction={formAction} aria-busy={pending}>
      {pending && <Spinner />}
      {pending && pendingText ? pendingText : children}
    </Button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} aria-hidden />;
}

/** A form bound to a server action returning ActionResult; shows the result message. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  refreshFieldsOnSuccess,
  messagePosition = "bottom",
}: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  refreshFieldsOnSuccess?: boolean;
  messagePosition?: "top" | "bottom";
}) {
  const [revision, setRevision] = useState(0);
  async function saveAndRefresh(previous: ActionResult, data: FormData) {
    const result = await action(previous, data);
    if (result?.ok) setRevision(current => current + 1);
    return result;
  }
  const [state, formAction] = useActionState(refreshFieldsOnSuccess ? saveAndRefresh : action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  const msg = state?.message ? (
    <Notice tone={state.ok ? "good" : "bad"} className="fade-in" key={state.at}>
      {state.message}
    </Notice>
  ) : null;
  return (
    <form ref={ref} action={formAction} className={className} onReset={refreshFieldsOnSuccess ? e => e.preventDefault() : undefined}>
      {messagePosition === "top" && msg}
      <Fragment key={revision}>{children}</Fragment>
      {messagePosition === "bottom" && msg}
    </form>
  );
}
