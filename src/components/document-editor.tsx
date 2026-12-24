"use client";

import { AlertCircle, AlertTriangle, Check, ChevronDown, Download, MessageSquarePlus, Quote, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState, useTransition, type ComponentProps } from "react";
import { deleteDocumentAction, refreshHeaderAction, reviseCvAction, saveDocumentAction } from "@/app/actions/documents";
import { statementsOf, unresolvedFlags, warningCount, type DocContent, type Statement, type TailoredCv } from "@/lib/cv/doc-types";
import { renderHtml } from "@/lib/cv/render";
import { FastModeToggle, type WriterRoutes } from "./fast-mode";
import { ActionForm, DeleteAction, EditorFields, Spinner, SubmitButton } from "./forms";
import { Badge, Button, Field, Notice, PageHeader, Textarea, buttonClass, cx } from "./ui";
import { useUnsavedChanges } from "./use-unsaved-changes";

type Sources = Record<string, string>;

function StatementItem({ s, sources, quotable, onChange, onRemove, label, bullet }: { s: Statement; sources: Sources; quotable: Set<string>; onChange: (s: Statement) => void; onRemove?: () => void; label: string; bullet?: boolean }) {
  const [open, setOpen] = useState(false);
  const errors = s.flags.filter((f) => f.severity === "error");
  const warnings = s.flags.filter((f) => f.severity === "warning");
  const showFlags = s.origin === "ai" && !s.acknowledged && s.flags.length > 0;
  const single = s.sourceIds.filter((id) => sources[id] && quotable.has(id));
  return (
    <div
      data-flagged={showFlags ? (errors.length ? "error" : "warning") : undefined}
      className={cx(
        "group rounded-lg border-l-2 pl-1 sm:pl-2",
        showFlags && errors.length ? "border-bad bg-bad-soft/40" : showFlags ? "border-warn bg-warn-soft/40" : "border-transparent",
      )}
    >
      <div className="flex items-start gap-1">
        {bullet && (
          <span className="mt-2 text-faint" aria-hidden>
            •
          </span>
        )}
        <textarea
          aria-label={label}
          value={s.text}
          rows={Math.max(1, Math.ceil(s.text.length / 62))}
          onChange={e => onChange({ ...s, text: e.target.value, origin: "user", flags: [] })}
          className="min-h-10 w-full field-sizing-content resize-y rounded-lg border border-transparent bg-transparent px-2 py-1.5 leading-relaxed text-ink hover:border-line-strong focus:border-accent focus:bg-surface supports-[field-sizing:content]:resize-none"
        />
        {onRemove && (
          <button type="button" onClick={onRemove} className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad" aria-label={`Remove: ${label}`}>
            <Trash2 size={16} />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1 text-[0.83rem]">
        {s.origin === "user" && <span className="text-muted">Edited by you</span>}
        {s.origin === "source" && <span className="text-muted">From your CV, unchanged</span>}
        {s.origin === "ai" && s.acknowledged && <span className="inline-flex items-center gap-1 text-good"><Check size={12} /> Confirmed by you</span>}
        {s.sourceIds.length > 0 && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-accent hover:underline" aria-expanded={open}>
            <Quote size={11} /> Based on {s.sourceIds.length} fact{s.sourceIds.length === 1 ? "" : "s"} <ChevronDown size={12} className={cx("transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && (
        <ul className="mx-2 mb-2 flex flex-col gap-1.5 rounded-[6px] bg-sunken px-3 py-2 text-[0.82rem] text-ink-2">
          {s.sourceIds.map((id) => (
            <li key={id}>
              {id === "job" ? <em className="text-muted">The job advert</em> : id === "goals" ? <><em className="text-muted">Your goals:</em> {sources.goals}</> : id === "preferences" ? <><em className="text-muted">Your preferences:</em> {sources.preferences}</> : sources[id] ?? <span className="text-bad">Unknown fact “{id}”</span>}
            </li>
          ))}
        </ul>
      )}
      {showFlags && (
        <div className="mx-2 mb-2 flex flex-col gap-1.5">
          {[...errors, ...warnings].map((f, i) => (
            <p key={i} className={cx("flex items-start gap-1.5 text-[0.82rem]", f.severity === "error" ? "text-bad" : "text-warn")}>
              {f.severity === "error" ? <AlertCircle size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
              {f.message}
            </p>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="button" size="sm" variant="secondary" onClick={() => onChange({ ...s, acknowledged: true })}>
              <Check size={13} /> It's accurate
            </Button>
            {single.length === 1 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ ...s, text: sources[single[0]!]!, origin: "source", flags: [] })}>
                <RotateCcw size={13} /> Use my original wording
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SaveToProfile({ name }: { name: string }) {
  return (
    <label className="flex items-start gap-2 text-[0.82rem] text-muted">
      <input type="checkbox" name={name} className="mt-0.5 h-4 w-4 shrink-0" />
      Also add to my CV&apos;s additional facts, so other jobs can use it
    </label>
  );
}

/** Lets the candidate tell the writer about requirements they meet that the fact base doesn't show, then write the next draft. */
function MissedSomething({ id, from, doc, dirty, revision, cvRoute }: { id: string; from: string; doc: TailoredCv; dirty: boolean; revision: string; cvRoute: WriterRoutes["cv"] }) {
  const gaps = doc.gaps ?? [];
  const told = doc.clarifications ?? [];
  const next = (doc.draft ?? 1) + 1;
  return (
    <section className="mt-6 rounded-[8px] border border-line bg-surface p-5" aria-labelledby="missed-heading">
      <h3 id="missed-heading" className="flex items-center gap-2 font-semibold">
        <MessageSquarePlus size={16} aria-hidden /> Do you meet something the CV doesn&apos;t show?
      </h3>
      <p className="mt-1 text-[0.88rem] text-muted">
        The writer only knows what&apos;s in your CV. If you meet a requirement it couldn&apos;t see, say where and how, and it&apos;ll write draft {next} with it included. Only say
        what&apos;s true: your words are cited and fact-checked like the rest. This draft stays as it is.
      </p>
      <ActionForm action={reviseCvAction} protectEdits className="mt-4 flex flex-col gap-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />
        <input type="hidden" name="from" value={from} />
        {gaps.map((gap, i) => (
          <Field key={i} label={gap} htmlFor={`gap-${i}`}>
            <Textarea
              id={`gap-${i}`}
              name={`gap-${i}`}
              rows={2}
              maxLength={2000}
              placeholder="If you have this, say where and how, naming any tools or skills. Leave blank if not."
            />
            <SaveToProfile name={`save-gap-${i}`} />
          </Field>
        ))}
        <Field label={gaps.length ? "Anything else the writer should know?" : "What should the writer know?"} htmlFor="extra">
          <Textarea id="extra" name="extra" rows={2} maxLength={2000} placeholder="E.g. a course, volunteering, or a responsibility your CV doesn't mention." />
          <SaveToProfile name="save-extra" />
        </Field>
        {told.length > 0 && (
          <div className="rounded-[6px] bg-sunken px-3 py-2 text-[0.84rem] text-ink-2">
            <p className="font-medium">Already used in this draft (kept in the next one)</p>
            <ul className="mt-1 list-disc pl-5">
              {told.map((c) => (
                <li key={c.id} className="mt-0.5">
                  {c.about && <span className="text-muted">{c.about}: </span>}
                  {c.text}
                  {c.savedToProfile && <span className="text-muted"> · in your profile</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <FastModeToggle routes={{ cv: cvRoute }} />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="primary" pendingText="Writing… (up to a minute)" disabled={dirty}>
            Write draft {next}
          </SubmitButton>
          {dirty && <span className="text-[0.82rem] text-muted">Save your edits first so the new draft keeps them.</span>}
        </div>
      </ActionForm>
    </section>
  );
}

export function DocumentEditor({ id, from, initial, initialRevision, status, sources, quotable: quotableIds, cvRoute, heading, deleteDescription }: {
  id: string;
  from: string;
  initial: DocContent;
  initialRevision: string;
  status: "draft" | "final";
  sources: Sources;
  quotable: string[];
  cvRoute: WriterRoutes["cv"];
  heading: Omit<ComponentProps<typeof PageHeader>, "actions">;
  deleteDescription: string;
}) {
  const quotable = useMemo(() => new Set(quotableIds), [quotableIds]);
  const editor = useRef<HTMLFieldSetElement>(null);
  const [doc, setDoc] = useState<DocContent>(initial);
  const [saved, setSaved] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [docStatus, setDocStatus] = useState(status);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [pending, start] = useTransition();
  const dirty = doc !== saved;
  useUnsavedChanges(dirty);
  const unresolved = unresolvedFlags(doc);
  const warnings = warningCount(doc) - unresolved;
  const preview = useDeferredValue(doc);
  const html = useMemo(() => renderHtml(preview, { screen: true }), [preview]);
  const statements = statementsOf(doc);
  const edited = statements.some(s => s.origin === "user");

  function save(nextStatus?: "draft" | "final") {
    start(async () => {
      const result = await saveDocumentAction(id, JSON.stringify(doc), revision, nextStatus);
      setMsg(result);
      if (result.ok) {
        setSaved(doc);
        setRevision(result.revision);
        if (nextStatus) setDocStatus(nextStatus);
      }
    });
  }

  function refreshHeader() {
    start(async () => {
      const result = await refreshHeaderAction(id, revision);
      setMsg(result);
      if (!result.ok) return;
      const updated = { ...saved, header: result.header };
      setSaved(updated);
      setRevision(result.revision);
      // A refresh should never reset edits or the answers for the next draft.
      setDoc(current => current === saved ? updated : { ...current, header: result.header });
    });
  }

  function showIssue() {
    setView("edit");
    requestAnimationFrame(() => {
      const field = editor.current?.querySelector<HTMLTextAreaElement>(`[data-flagged="${unresolved ? "error" : "warning"}"] textarea`);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    });
  }

  const updStatement = (sid: string, next: Statement | null) => {
    setMsg(null);
    setDoc((d) => {
      const map = (s: Statement) => (s.id === sid ? next : s);
      if (d.kind === "cover_letter") return { ...d, paragraphs: d.paragraphs.map(map).filter((x): x is Statement => !!x) };
      return {
        ...d,
        headline: d.headline.id === sid ? (next ?? { ...d.headline, text: "" }) : d.headline,
        summary: d.summary.id === sid ? (next ?? { ...d.summary, text: "" }) : d.summary,
        experience: d.experience.map((e) => ({ ...e, bullets: e.bullets.map(map).filter((x): x is Statement => !!x) })),
        projects: d.projects.map((p) => ({ ...p, bullets: p.bullets.map(map).filter((x): x is Statement => !!x) })),
      };
    });
  };

  const exportHref = (format: string) => `/api/documents/${id}/export?format=${format}`;

  return (
    <div className="pb-16">
      <PageHeader {...heading} actions={
        <>
          <Button size="sm" variant="ghost" disabled={pending} onClick={refreshHeader} title="Use the latest name and contact details from your profile">
            <RefreshCw size={15} aria-hidden /> Refresh contact details
          </Button>
          <DeleteAction action={deleteDocumentAction} id={id} from={from} label="Delete" title="Delete this document?">
            {deleteDescription}
          </DeleteAction>
        </>
      } />
      <div className="document-toolbar sticky top-16 z-20 -mx-4 mt-3 mb-5 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[0.85rem]">
            {unresolved || warnings ? (
              <button type="button" onClick={showIssue} className={cx(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 font-medium hover:underline",
                unresolved ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn",
              )}>
                <AlertTriangle size={14} aria-hidden />
                Review {unresolved ? `${unresolved} error${unresolved === 1 ? "" : "s"}` : `${warnings} warning${warnings === 1 ? "" : "s"}`}
              </button>
            ) : edited ? (
              <Badge>Includes your edits</Badge>
            ) : doc.verification.aiError || !doc.verification.aiModel ? (
              <Badge>Automatic checks only</Badge>
            ) : (
              <Badge tone="good"><Check size={13} aria-hidden /> All {statements.length} statements checked</Badge>
            )}
            {docStatus === "final" && <Badge tone="good">Final</Badge>}
            <span className={msg?.ok === false ? "text-bad" : "text-muted"} role="status">
              {pending ? "Saving…" : msg?.ok === false ? msg.message : dirty ? "Unsaved changes" : msg?.message}
            </span>
          </div>
          <div className="flex items-center gap-1.5 max-sm:w-full sm:gap-2">
            <Button size="sm" className="max-sm:flex-1 max-sm:px-1.5" onClick={() => save()} disabled={!dirty || pending}>
              {pending && <Spinner className="max-sm:hidden" />} Save
            </Button>
            {docStatus !== "final" && (
              <Button size="sm" className="shrink-0 max-sm:px-2" onClick={() => save("final")} disabled={pending || unresolved > 0} title={unresolved ? "Resolve the flagged statements first" : undefined}>
                Mark final
              </Button>
            )}
            {(["pdf", "docx"] as const).map(f => (
              <a key={f} href={dirty || pending ? undefined : exportHref(f)} aria-disabled={dirty || pending}
                title={dirty ? "Save first" : unresolved ? "There are statements still to check" : undefined}
                className={buttonClass(f === "pdf" ? "primary" : "secondary", "sm", cx("max-sm:flex-1 max-sm:px-1.5", (dirty || pending) && "pointer-events-none opacity-50"))}>
                <Download size={14} aria-hidden className="max-[25rem]:hidden" /> {f === "pdf" ? "PDF" : "Word"}
              </a>
            ))}
          </div>
        </div>
        <div className="mt-2 flex gap-1 rounded-lg border border-line bg-surface p-1 lg:hidden" role="group" aria-label="Document view">
          {(["edit", "preview"] as const).map(v => (
            <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)}
              className={cx("min-h-9 flex-1 rounded-md text-sm font-medium", view === v ? "bg-accent-soft text-accent" : "text-muted hover:bg-sunken")}>
              {v === "edit" ? "Edit" : "Preview"}
            </button>
          ))}
        </div>
      </div>

      {(unresolved > 0 || warnings > 0) && (
        <Notice tone="warn" className="mb-5">
          {unresolved ? "Resolve the highlighted errors before marking this document final. " : ""}
          {warnings > 0 && `${warnings} warning${warnings === 1 ? "" : "s"} to review. `}
          Check each statement against its sources. Edit the text, restore the original wording or confirm it is accurate.
        </Notice>
      )}
      {doc.verification.aiError && (
        <Notice tone="neutral" className="mb-5">
          The AI fact-check couldn't run ({doc.verification.aiError}). Automatic checks for numbers, new terms and overstated verbs still ran.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <EditorFields ref={editor} aria-label="Edit document" className={view !== "edit" ? "hidden lg:block" : undefined}>
          <h2 className="sr-only">Edit document</h2>
          {doc.kind === "cv" ? (
            <div className="flex flex-col gap-7">
              <section>
                <h3 className="eyebrow mb-2">Headline</h3>
                <StatementItem quotable={quotable} s={doc.headline} sources={sources} label="Headline" onChange={(s) => updStatement(doc.headline.id, s)} />
              </section>
              <section>
                <h3 className="eyebrow mb-2">Profile</h3>
                <StatementItem quotable={quotable} s={doc.summary} sources={sources} label="Profile" onChange={(s) => updStatement(doc.summary.id, s)} />
              </section>
              <section>
                <h3 className="eyebrow mb-3">Experience</h3>
                <div className="flex flex-col gap-6">
                  {doc.experience.map((e) => (
                    <div key={e.experienceId}>
                      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 px-2">
                        <div className="font-semibold">
                          {e.title} <span className="font-normal text-muted">· {e.employer}</span>
                        </div>
                        <div className="text-[0.8rem] text-faint">{[e.start, e.end].filter(Boolean).join(" – ")}</div>
                      </div>
                      <div className="flex flex-col gap-1">
                        {e.bullets.map((b, i) => (
                          <StatementItem quotable={quotable} key={b.id} s={b} bullet sources={sources} label={`${e.title} bullet ${i + 1}`} onChange={(s) => updStatement(b.id, s)} onRemove={() => updStatement(b.id, null)} />
                        ))}
                        {!e.bullets.length && <p className="px-2 text-[0.84rem] text-faint">No bullets for this role.</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              {doc.projects.length > 0 && (
                <section>
                  <h3 className="eyebrow mb-3">Projects</h3>
                  {doc.projects.map((p) => (
                    <div key={p.projectId} className="mb-4">
                      <div className="mb-1 px-2 font-semibold">{p.name}</div>
                      {p.bullets.map((b, i) => (
                        <StatementItem quotable={quotable} key={b.id} s={b} bullet sources={sources} label={`${p.name} detail ${i + 1}`} onChange={(s) => updStatement(b.id, s)} onRemove={() => updStatement(b.id, null)} />
                      ))}
                    </div>
                  ))}
                </section>
              )}
              <section>
                <h3 className="eyebrow mb-2">Skills</h3>
                <p className="px-2 text-[0.9rem] text-ink-2">{doc.skills.join(" · ")}</p>
                <p className="mt-1 px-2 text-[0.78rem] text-faint">Chosen from your skills list. Education and certifications are copied from your profile as-is.</p>
              </section>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="px-2 text-[0.9rem] text-muted">{doc.salutation},</p>
              {doc.paragraphs.map((p, i) => (
                <StatementItem quotable={quotable} key={p.id} s={p} sources={sources} label={`Paragraph ${i + 1}`} onChange={(s) => updStatement(p.id, s)} onRemove={() => updStatement(p.id, null)} />
              ))}
              <p className="px-2 text-[0.9rem] text-muted">
                {doc.signOff},<br />
                {doc.header.name}
              </p>
            </div>
          )}

          {doc.notes.length > 0 && (
            <section className="mt-10 rounded-[8px] border border-line bg-surface p-5">
              <h3 className="font-semibold">Notes from the writer</h3>
              <ul className="mt-2 list-disc pl-5 text-[0.88rem] text-ink-2">
                {doc.notes.map((n, i) => (
                  <li key={i} className="mt-1">
                    {n}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {doc.kind === "cv" && <MissedSomething id={id} from={from} doc={doc} dirty={dirty || pending} revision={revision} cvRoute={cvRoute} />}
        </EditorFields>

        <div className={cx("min-w-0 lg:sticky lg:top-36", view !== "preview" && "hidden lg:block")}>
          <div>
            <div className="overflow-hidden rounded-[8px] border border-line bg-white shadow-[0_20px_50px_-30px_rgba(0,0,0,0.35)]">
              <iframe title="Document preview" srcDoc={html} sandbox="" className="block h-[max(19rem,calc(100dvh-21rem))] w-full bg-white lg:h-[calc(100dvh-13rem)]" />
            </div>
            <p className="mt-2 text-center text-[0.78rem] text-faint">Preview · A4 export</p>
          </div>
        </div>
      </div>
    </div>
  );
}
