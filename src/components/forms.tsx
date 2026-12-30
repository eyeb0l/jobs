"use client";

import { Eye, EyeOff, Trash2 } from "lucide-react";
import { Fragment, createContext, useActionState, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button, Input, Notice, cx } from "./ui";
import { useUnsavedChanges } from "./use-unsaved-changes";

export type ActionResult = { ok: boolean; message?: string; at?: number; revision?: string } | null;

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
  ...props
}: Omit<ComponentProps<"button">, "value" | "formAction"> & {
  pendingText?: ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: "sm" | "md";
  value?: string;
  formAction?: (fd: FormData) => void;
}) {
  const { pending, data } = useFormStatus();
  const busy = pending && (!name || data.get(name) === value);
  return (
    <Button {...props} type="submit" variant={variant} size={size} className={className} disabled={pending || disabled} name={name} value={value} formAction={formAction} aria-busy={busy}>
      {busy && <Spinner />}
      {busy && pendingText ? pendingText : children}
    </Button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx("inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent", className)} aria-hidden />;
}

/** Keep the server-rendered text readable until React can track edits to controlled fields. */
export function EditorFields({ className, ...props }: ComponentProps<"fieldset">) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <fieldset {...props} className={cx("min-w-0", className)} disabled={!ready} aria-busy={!ready} />;
}

/** Goes up each time the surrounding ActionForm saves, for fields that hold more state than they submit. */
export const SaveCount = createContext(0);

/** React normally resets uncontrolled inputs even when a server action returns a validation error. */
export function ActionForm({
  action,
  children,
  className,
  refreshFieldsOnSuccess,
  revision,
  keepFields,
  messagePosition = "bottom",
  saveLabel,
  protectEdits = false,
  leavesPage = false,
  confirmMessage,
}: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  refreshFieldsOnSuccess?: boolean;
  /** Submit the revision that belongs to the draft. The action returns the revision it saved. */
  revision?: string;
  /** Leave the fields as submitted after a save. A reset would put controlled fields back to their old values. */
  keepFields?: boolean;
  messagePosition?: "top" | "bottom";
  saveLabel?: string;
  protectEdits?: boolean;
  leavesPage?: boolean;
  confirmMessage?: string;
}) {
  // Skips rejected saves, and saves overtaken by an edit made while they were running.
  const [saves, setSaves] = useState(0);
  const [edited, setEdited] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<{ key: string; revision: string; fields: ReactNode } | null>(null);
  const preserve = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  useUnsavedChanges(dirty && (!!saveLabel || protectEdits));
  function change() {
    if (revision && !draft) setDraft({ key: revision, revision, fields: children });
    setEdited(true);
    setDirty(true);
    preserve.current = true;
  }
  async function submit(previous: ActionResult, data: FormData) {
    setEdited(false);
    preserve.current = false;
    const result = await action(previous, data);
    if (!result?.ok) preserve.current = true;
    if (result?.ok && !preserve.current) {
      setDraft(null);
      setDirty(false);
      setSaves(current => current + 1);
    } else if (result?.ok && result.revision) {
      // Keep the same mounted inputs for edits made during the save.
      // Only this action's own response can advance the draft revision.
      const saved = result.revision;
      setDraft(current => current && { ...current, revision: saved });
    }
    return result;
  }
  const [state, formAction, pending] = useActionState(submit, null);
  useEffect(() => {
    if (pending || edited || !state || state.ok) return;
    const notice = form.current?.querySelector<HTMLElement>("[role=alert]");
    if (!notice) return;
    const rect = notice.getBoundingClientRect();
    if (rect.top < 72 || rect.bottom > window.innerHeight - 72) notice.scrollIntoView({ block: "center" });
  }, [state, pending, edited]);
  const msg = !pending && !edited && state?.message ? (
    saveLabel ? (
      <span key={state.at} role={state.ok ? "status" : "alert"} className={cx("min-w-0 flex-1 text-sm", state.ok ? "text-good" : "text-bad")}>
        {state.message}
      </span>
    ) : (
      <Notice tone={state.ok ? "good" : "bad"} className="fade-in col-span-full basis-full" key={state.at}>
        {state.message}
      </Notice>
    )
  ) : null;
  return (
    <form
      ref={form}
      data-leave={leavesPage || undefined}
      action={formAction}
      className={className}
      onChange={change}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-edit]")) change();
      }}
      onSubmit={confirmMessage ? event => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      } : undefined}
      onReset={(event) => {
        if (keepFields || refreshFieldsOnSuccess || preserve.current) event.preventDefault();
      }}>
      {messagePosition === "top" && msg}
      {revision && <input type="hidden" name="revision" value={draft?.revision ?? revision} />}
      <SaveCount value={saves}>
        <Fragment key={draft?.key ?? revision ?? (refreshFieldsOnSuccess ? saves : undefined)}>
          {draft && draft.revision !== revision ? draft.fields : children}
        </Fragment>
      </SaveCount>
      {saveLabel ? (
        <div className={cx("col-span-full flex flex-wrap items-center gap-3", dirty && state?.ok === false && !edited && "max-sm:flex-col max-sm:items-start", (dirty || state || pending) && "sticky-save")}>
          <SubmitButton pendingText="Saving…">{saveLabel}</SubmitButton>
          {msg ?? (dirty && !pending && <span className="text-sm text-muted">Unsaved changes</span>)}
        </div>
      ) : messagePosition === "bottom" && msg}
    </form>
  );
}

export function PassphraseInput(props: ComponentProps<"input">) {
  const [show, setShow] = useState(false);
  const Icon = show ? EyeOff : Eye;
  return (
    <div className="relative">
      <Input {...props} className="pr-12" type={show ? "text" : "password"} />
      <button
        type="button"
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-muted hover:text-ink focus-visible:-outline-offset-4"
        aria-controls={props.id}
        aria-label={show ? "Hide text" : "Show text"}
        title={show ? "Hide passphrase" : "Show passphrase"}
        onClick={() => setShow(!show)}>
        <Icon size={18} aria-hidden />
      </button>
    </div>
  );
}

export function DeleteAction({ action, id, from, label, title, children }: {
  action: (fd: FormData) => Promise<void>;
  id: string;
  from: string;
  label: string;
  title: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  return (
    <>
      <Button type="button" variant="danger" size="sm" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        <Trash2 size={15} aria-hidden /> {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl backdrop:bg-black/45">
        <h2 id={heading} className="text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-2 text-[0.94rem] leading-relaxed text-muted">{children}</p>
        <form action={action} className="mt-6 flex flex-wrap justify-end gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="from" value={from} />
          <Button type="button" onClick={() => dialog.current?.close()}>Cancel</Button>
          <SubmitButton variant="destructive" pendingText="Deleting…">Delete permanently</SubmitButton>
        </form>
      </dialog>
    </>
  );
}
