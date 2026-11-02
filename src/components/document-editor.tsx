"use client";

import { AlertCircle, AlertTriangle, Check, ChevronDown, Download, MessageSquarePlus, Quote, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { reviseCvAction, saveDocumentAction } from "@/app/actions/documents";
import { statementsOf, unresolvedFlags, type DocContent, type Statement, type TailoredCv } from "@/lib/cv/doc-types";
import { renderHtml } from "@/lib/cv/render";
import { ActionForm, Spinner, SubmitButton } from "./forms";
import { Badge, Button, Field, Notice, Textarea, buttonClass, cx } from "./ui";

type Sources = Record<string, string>;

function AutoTextarea({ value, onChange, className, label }: { value: string; onChange: (v: string) => void; className?: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cx("w-full resize-none overflow-hidden rounded-[5px] border border-transparent bg-transparent px-2 py-1.5 leading-relaxed text-ink hover:border-line focus:border-ink focus:bg-surface focus:outline-none", className)}
    />
  );
}

function StatementItem({ s, sources, quotable, onChange, onRemove, label, bullet }: { s: Statement; sources: Sources; quotable: Set<string>; onChange: (s: Statement) => void; onRemove?: () => void; label: string; bullet?: boolean }) {
  const [open, setOpen] = useState(false);
  const errors = s.flags.filter((f) => f.severity === "error");
  const warnings = s.flags.filter((f) => f.severity === "warning");
  const showFlags = s.origin === "ai" && !s.acknowledged && s.flags.length > 0;
  const single = s.sourceIds.filter((id) => sources[id] && quotable.has(id));
  return (
    <div
      className={cx(
        "group rounded-[7px] border-l-2 pl-2",
        showFlags && errors.length ? "border-bad bg-bad-soft/40" : showFlags ? "border-warn bg-warn-soft/40" : "border-transparent",
      )}
    >
      <div className="flex items-start gap-1">
        {bullet && (
          <span className="mt-2 text-faint" aria-hidden>
            •
          </span>
        )}
        <AutoTextarea label={label} value={s.text} onChange={(text) => onChange({ ...s, text, origin: "user", flags: [] })} />
        {onRemove && (
          <button type="button" onClick={onRemove} className="mt-1 rounded p-1.5 text-faint opacity-60 hover:bg-sunken hover:text-bad group-hover:opacity-100" aria-label={`Remove: ${label}`}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-2 text-[0.78rem]">
        {s.origin === "user" && <span className="text-muted">Edited by you</span>}
        {s.origin === "source" && <span className="text-muted">From your CV, unchanged</span>}
        {s.origin === "ai" && s.acknowledged && <span className="inline-flex items-center gap-1 text-good"><Check size={12} /> Confirmed by you</span>}
        {s.sourceIds.length > 0 && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-muted hover:text-ink" aria-expanded={open}>
            <Quote size={11} /> Based on {s.sourceIds.length} fact{s.sourceIds.length === 1 ? "" : "s"} <ChevronDown size={12} className={cx("transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && (
        <ul className="mx-2 mb-2 flex flex-col gap-1.5 rounded-[6px] bg-sunken px-3 py-2 text-[0.82rem] text-ink-2">
          {s.sourceIds.map((id) => (
            <li key={id}>
              {id === "job" ? <em className="text-muted">The job advert</em> : id === "goals" ? <><em className="text-muted">Your goals:</em> {sources.goals}</> : sources[id] ?? <span className="text-bad">Unknown fact “{id}”</span>}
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
function MissedSomething({ id, doc, dirty }: { id: string; doc: TailoredCv; dirty: boolean }) {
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
      <ActionForm action={reviseCvAction} className="mt-4 flex flex-col gap-4">
        <input type="hidden" name="id" value={id} />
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

export function DocumentEditor({ id, initial, status, sources, quotable: quotableIds }: { id: string; initial: DocContent; status: "draft" | "final"; sources: Sources; quotable: string[] }) {
  const quotable = useMemo(() => new Set(quotableIds), [quotableIds]);
  const [doc, setDoc] = useState<DocContent>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [docStatus, setDocStatus] = useState(status);
  const [msg, setMsg] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(doc) !== saved;
  const unresolved = unresolvedFlags(doc);
  const html = useMemo(() => renderHtml(doc, { screen: true }), [doc]);
  const total = statementsOf(doc).length;

  function save(nextStatus?: "draft" | "final") {
    start(async () => {
      const r = await saveDocumentAction(id, JSON.stringify(doc), nextStatus);
      setMsg(r.message);
      if (r.ok) {
        setSaved(JSON.stringify(doc));
        if (nextStatus) setDocStatus(nextStatus);
      }
    });
  }

  const updStatement = (sid: string, next: Statement | null) => {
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
    <div>
      <div className="sticky top-14 z-20 -mx-5 mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/95 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <div className="flex items-center gap-3 text-[0.86rem]">
          {unresolved > 0 ? (
            <Badge tone="bad">{unresolved} to check</Badge>
          ) : (
            <Badge tone="good">
              <Check size={12} /> All {total} statements checked
            </Badge>
          )}
          {docStatus === "final" && <Badge tone="good">Final</Badge>}
          <span className="text-muted" aria-live="polite">
            {pending ? "Saving…" : dirty ? "Unsaved changes" : msg}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => save()} disabled={!dirty || pending}>
            {pending && <Spinner />} Save
          </Button>
          {docStatus !== "final" && (
            <Button size="sm" variant="secondary" onClick={() => save("final")} disabled={pending || unresolved > 0} title={unresolved ? "Resolve the flagged statements first" : undefined}>
              Mark final
            </Button>
          )}
          {(["pdf", "docx"] as const).map((f) => (
            <a
              key={f}
              href={dirty ? undefined : exportHref(f)}
              aria-disabled={dirty}
              title={dirty ? "Save first" : unresolved ? "There are statements still to check" : undefined}
              className={buttonClass(f === "pdf" ? "primary" : "secondary", "sm", dirty ? "pointer-events-none opacity-50" : "")}
            >
              <Download size={14} aria-hidden /> {f === "pdf" ? "PDF" : "Word"}
            </a>
          ))}
        </div>
      </div>

      {unresolved > 0 && (
        <Notice tone="warn" className="mb-6">
          Some statements may say more than your CV supports. For each one, edit it, use your original wording, or confirm it's accurate. Nothing is sent anywhere until you download it.
        </Notice>
      )}
      {doc.verification.aiError && (
        <Notice tone="neutral" className="mb-6">
          The AI fact-check couldn't run ({doc.verification.aiError}). Automatic checks for numbers, new terms and overstated verbs still ran.
        </Notice>
      )}

      <div className="mb-4 flex gap-1 rounded-[7px] bg-sunken p-1 lg:hidden" role="tablist">
        {(["edit", "preview"] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cx("flex-1 rounded-[5px] py-1.5 text-[0.88rem] capitalize", view === v ? "bg-surface font-medium shadow-sm" : "text-muted")}>
            {v}
          </button>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
        <div className={cx("min-w-0", view !== "edit" && "hidden lg:block")}>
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
          {doc.kind === "cv" && <MissedSomething id={id} doc={doc} dirty={dirty} />}
        </div>

        <div className={cx("min-w-0", view !== "preview" && "hidden lg:block")}>
          <div className="sticky top-32">
            <div className="overflow-hidden rounded-[8px] border border-line bg-white shadow-[0_20px_50px_-30px_rgba(0,0,0,0.35)]">
              <iframe title="Document preview" srcDoc={html} sandbox="" className="h-[78vh] w-full bg-white" />
            </div>
            <p className="mt-2 text-center text-[0.78rem] text-faint">Preview · A4</p>
          </div>
        </div>
      </div>
    </div>
  );
}
