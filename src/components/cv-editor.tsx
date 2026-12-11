"use client";

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { saveCvAction } from "@/app/actions/profile";
import type { Cv, ProfessionalRegistration } from "@/lib/types";
import { EditorFields, Spinner } from "./forms";
import { ProfessionalRegistrations } from "./professional-registrations";
import { Button, Input, Notice, Textarea, cx } from "./ui";
import { useUnsavedChanges } from "./use-unsaved-changes";

const rid = () => Math.random().toString(36).slice(2, 10);

function move<T>(arr: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

function Group({ title, hint, children, onAdd, addLabel }: { title: string; hint?: string; children: ReactNode; onAdd?: () => void; addLabel?: string }) {
  return (
    <section id={title.toLowerCase().replaceAll(" ", "-")} className="border-t border-line py-7 first:border-t-0 first:pt-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-[1_1_13rem]">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-[0.85rem] text-muted">{hint}</p>}
        </div>
        {onAdd && (
          <Button type="button" size="sm" variant="secondary" onClick={onAdd}>
            <Plus size={15} aria-hidden /> {addLabel ?? `Add ${title.toLowerCase()}`}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function ItemCard({ children, onRemove, onUp, onDown, label }: { children: ReactNode; onRemove: () => void; onUp?: () => void; onDown?: () => void; label: string }) {
  return (
    <div className="panel p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-end gap-1">
        {onUp && (
          <button type="button" onClick={onUp} className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-sunken hover:text-ink" aria-label={`Move ${label} up`}>
            <ArrowUp size={15} />
          </button>
        )}
        {onDown && (
          <button type="button" onClick={onDown} className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-sunken hover:text-ink" aria-label={`Move ${label} down`}>
            <ArrowDown size={15} />
          </button>
        )}
        <button type="button" onClick={onRemove} className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad" aria-label={`Remove ${label}`}>
          <Trash2 size={15} />
        </button>
      </div>
      {children}
    </div>
  );
}

function Mini({ label, value, onChange, placeholder, className }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <label className={cx("flex flex-col gap-1", className)}>
      <span className="text-[0.86rem] font-medium text-ink-2">{label}</span>
      <Input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Bullets({ items, onChange, label }: { items: { id: string; text: string }[]; onChange: (b: { id: string; text: string }[]) => void; label: string }) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((b, i) => (
        <div key={b.id} className="flex items-start gap-2">
          <span className="mt-2.5 text-faint" aria-hidden>
            •
          </span>
          <Textarea
            aria-label={`${label} ${i + 1}`}
            rows={Math.max(1, Math.ceil(b.text.length / 90))}
            value={b.text}
            onChange={(e) => onChange(items.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))}
            className="min-h-11 field-sizing-content resize-y"
          />
          <button type="button" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((x) => x.id !== b.id))}>
            <X size={16} />
          </button>
        </div>
      ))}
      <button type="button" className="min-h-10 self-start rounded-lg px-2 py-1 text-sm font-medium text-accent hover:bg-sunken hover:text-ink" onClick={() => onChange([...items, { id: rid(), text: "" }])}>
        + Add {label.toLowerCase()}
      </button>
    </div>
  );
}

export function CvEditor({
  initial,
  initialRevision,
  parsedAt,
  lowOverlap,
  professionalRegistrations,
  registrationRevision,
}: {
  initial: Cv;
  initialRevision: string;
  parsedAt: string | null;
  lowOverlap: { path: string; text: string }[];
  professionalRegistrations: ProfessionalRegistration[];
  registrationRevision: string;
}) {
  const [parsed, setParsed] = useState(parsedAt);
  const [cv, setCv] = useState<Cv>(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const [skillDraft, setSkillDraft] = useState("");
  if (parsed !== parsedAt) {
    setParsed(parsedAt);
    setRevision(initialRevision);
    setCv(initial);
    setSaved(JSON.stringify(initial));
    setMsg(null);
    setSkillDraft("");
  }
  const dirty = useMemo(() => JSON.stringify(cv) !== saved, [cv, saved]) || !!skillDraft.trim();
  useUnsavedChanges(dirty);
  const set = <K extends keyof Cv>(k: K, v: Cv[K]) => {
    setMsg(null);
    setCv(c => ({ ...c, [k]: v }));
  };
  const flagged = new Set(lowOverlap.map((l) => l.text));

  function addSkills(raw: string) {
    const existing = new Set(cv.skills.map(s => s.name.toLowerCase()));
    const skills = [...cv.skills];
    for (const name of raw.split(/[,\n]/).map(s => s.trim())) {
      if (!name || existing.has(name.toLowerCase())) continue;
      existing.add(name.toLowerCase());
      skills.push({ id: rid(), name, category: "" });
    }
    setSkillDraft("");
    const next = { ...cv, skills };
    setCv(next);
    setMsg(null);
    return next;
  }

  function save() {
    const submitted = skillDraft.trim() ? addSkills(skillDraft) : cv;
    start(async () => {
      const result = await saveCvAction(JSON.stringify(submitted), revision);
      setMsg(result);
      if (result.ok) {
        setRevision(result.revision);
        setSaved(JSON.stringify(result.cv));
        // Keep any typing that happened while the save was in flight.
        setCv(current => current === submitted ? result.cv : current);
      }
    });
  }

  return (
    <EditorFields aria-label="CV facts">
      {lowOverlap.length > 0 && (
        <Notice tone="warn" className="mb-6">
          <p className="font-medium">Please review {lowOverlap.length} {lowOverlap.length === 1 ? "item" : "items"}</p>
          <p className="mt-1">These are worded differently from your uploaded file. Check they say only what your CV says:</p>
          <ul className="mt-2 list-disc pl-5">
            {lowOverlap.slice(0, 6).map((l, i) => (
              <li key={i}>
                <span className="text-ink-2">{l.path}:</span> “{l.text}”
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <Group title="Headline and profile" hint="Your professional headline and personal profile paragraph.">
        <Mini label="Headline" value={cv.headline} onChange={(v) => set("headline", v)} placeholder="e.g. Software Engineer" />
        <label className="flex flex-col gap-1">
          <span className="text-[0.86rem] font-medium text-ink-2">Profile</span>
          <Textarea rows={4} className="min-h-28 field-sizing-content" value={cv.summary} onChange={(e) => set("summary", e.target.value)} />
        </label>
      </Group>

      <Group
        title="Experience"
        hint="Most recent first. Each bullet is a fact the AI can cite. It can reword them, but never add to them."
        onAdd={() => set("experience", [{ id: rid(), employer: "", title: "", location: "", start: "", end: "", bullets: [] }, ...cv.experience])}
        addLabel="Add role"
      >
        {cv.experience.length === 0 && <p className="text-[0.9rem] text-muted">No roles yet.</p>}
        {cv.experience.map((e, i) => {
          const upd = (patch: Partial<typeof e>) => set("experience", cv.experience.map((x) => (x.id === e.id ? { ...x, ...patch } : x)));
          return (
            <ItemCard
              key={e.id}
              label={e.title || "role"}
              onRemove={() => set("experience", cv.experience.filter((x) => x.id !== e.id))}
              onUp={i > 0 ? () => set("experience", move(cv.experience, i, -1)) : undefined}
              onDown={i < cv.experience.length - 1 ? () => set("experience", move(cv.experience, i, 1)) : undefined}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Mini label="Job title" value={e.title} onChange={(v) => upd({ title: v })} />
                <Mini label="Employer" value={e.employer} onChange={(v) => upd({ employer: v })} />
                <Mini label="Location" value={e.location} onChange={(v) => upd({ location: v })} />
                <div className="grid grid-cols-2 gap-3">
                  <Mini label="Start" value={e.start} onChange={(v) => upd({ start: v })} placeholder="Mar 2021" />
                  <Mini label="End" value={e.end} onChange={(v) => upd({ end: v })} placeholder="Present" />
                </div>
              </div>
              <div className={cx("mt-4", e.bullets.some((b) => flagged.has(b.text)) && "rounded-[6px] ring-2 ring-warn/40 ring-offset-4 ring-offset-surface")}>
                <div className="mb-2 text-[0.86rem] font-medium text-ink-2">Achievements and responsibilities</div>
                <Bullets items={e.bullets} onChange={(b) => upd({ bullets: b })} label="Bullet" />
              </div>
            </ItemCard>
          );
        })}
      </Group>

      <Group
        title="Education"
        onAdd={() => set("education", [...cv.education, { id: rid(), institution: "", qualification: "", start: "", end: "", grade: "", details: "" }])}
      >
        {cv.education.map((e) => {
          const upd = (patch: Partial<typeof e>) => set("education", cv.education.map((x) => (x.id === e.id ? { ...x, ...patch } : x)));
          return (
            <ItemCard key={e.id} label={e.qualification || "qualification"} onRemove={() => set("education", cv.education.filter((x) => x.id !== e.id))}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Mini label="Qualification" value={e.qualification} onChange={(v) => upd({ qualification: v })} placeholder="BSc (Hons) Computer Science" />
                <Mini label="Institution" value={e.institution} onChange={(v) => upd({ institution: v })} placeholder="Queen's University Belfast" />
                <Mini label="Grade" value={e.grade} onChange={(v) => upd({ grade: v })} placeholder="2:1" />
                <div className="grid grid-cols-2 gap-3">
                  <Mini label="Start" value={e.start} onChange={(v) => upd({ start: v })} />
                  <Mini label="End" value={e.end} onChange={(v) => upd({ end: v })} />
                </div>
                <Mini label="Details" value={e.details} onChange={(v) => upd({ details: v })} className="sm:col-span-2" />
              </div>
            </ItemCard>
          );
        })}
        <ProfessionalRegistrations initial={professionalRegistrations} initialRevision={registrationRevision} />
      </Group>

      <Group title="Skills" hint="Tools, technologies and abilities. The AI can only list skills from here.">
        <div className="flex flex-wrap gap-2">
          {cv.skills.map((s) => (
            <span key={s.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-0.5 text-[0.86rem]">
              {s.name}
              <button type="button" aria-label={`Remove ${s.name}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-bad" onClick={() => set("skills", cv.skills.filter((x) => x.id !== s.id))}>
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            aria-label="Add skills"
            placeholder="Add skills, separated by commas"
            value={skillDraft}
            onChange={e => { setMsg(null); setSkillDraft(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSkills(skillDraft);
              }
            }}
          />
          <Button type="button" className="shrink-0" disabled={!skillDraft.trim()} onClick={() => addSkills(skillDraft)}>
            Add skill
          </Button>
        </div>
      </Group>

      <Group title="Certifications" addLabel="Add certification" onAdd={() => set("certifications", [...cv.certifications, { id: rid(), name: "", issuer: "", date: "" }])}>
        {cv.certifications.map((c) => {
          const upd = (patch: Partial<typeof c>) => set("certifications", cv.certifications.map((x) => (x.id === c.id ? { ...x, ...patch } : x)));
          return (
            <ItemCard key={c.id} label={c.name || "certification"} onRemove={() => set("certifications", cv.certifications.filter((x) => x.id !== c.id))}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Mini label="Name" value={c.name} onChange={(v) => upd({ name: v })} />
                <Mini label="Issuer" value={c.issuer} onChange={(v) => upd({ issuer: v })} />
                <Mini label="Date" value={c.date} onChange={(v) => upd({ date: v })} />
              </div>
            </ItemCard>
          );
        })}
      </Group>

      <Group title="Projects" addLabel="Add project" onAdd={() => set("projects", [...cv.projects, { id: rid(), name: "", url: "", bullets: [] }])}>
        {cv.projects.map((p) => {
          const upd = (patch: Partial<typeof p>) => set("projects", cv.projects.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
          return (
            <ItemCard key={p.id} label={p.name || "project"} onRemove={() => set("projects", cv.projects.filter((x) => x.id !== p.id))}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Mini label="Name" value={p.name} onChange={(v) => upd({ name: v })} />
                <Mini label="Link" value={p.url} onChange={(v) => upd({ url: v })} />
              </div>
              <div className="mt-4">
                <Bullets items={p.bullets} onChange={(b) => upd({ bullets: b })} label="Detail" />
              </div>
            </ItemCard>
          );
        })}
      </Group>

      <Group title="Additional facts" hint="True things not on your CV: achievements, volunteering, awards, numbers you can stand behind. The AI may use these.">
        <Bullets items={cv.facts} onChange={(b) => set("facts", b)} label="Fact" />
      </Group>

      <Group title="Languages and interests" onAdd={() => set("languages", [...cv.languages, { id: rid(), name: "", level: "" }])} addLabel="Add language">
        {cv.languages.map((l) => (
          <div key={l.id} className="flex items-end gap-2">
            <Mini label="Language" value={l.name} onChange={(v) => set("languages", cv.languages.map((x) => (x.id === l.id ? { ...x, name: v } : x)))} className="flex-1" />
            <Mini label="Level" value={l.level} onChange={(v) => set("languages", cv.languages.map((x) => (x.id === l.id ? { ...x, level: v } : x)))} className="flex-1" />
            <button type="button" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad" aria-label="Remove language" onClick={() => set("languages", cv.languages.filter((x) => x.id !== l.id))}>
              <X size={16} />
            </button>
          </div>
        ))}
        <label className="flex flex-col gap-1">
          <span className="text-[0.86rem] font-medium text-ink-2">Interests</span>
          <Input value={cv.interests} onChange={(e) => set("interests", e.target.value)} />
        </label>
      </Group>

      <div className="sticky-save mt-4 flex items-center justify-between gap-3">
        <span className={cx("text-[0.86rem]", msg?.ok === false ? "text-bad" : msg && !dirty ? "text-good" : "text-muted")} role="status">
          {pending ? "Saving…" : msg?.ok === false ? msg.message : dirty ? "Unsaved CV facts" : msg?.message ?? "All CV facts saved"}
        </span>
        <Button type="button" variant="primary" className="shrink-0" onClick={save} disabled={!dirty || pending}>
          {pending && <Spinner />}
          Save facts
        </Button>
      </div>
    </EditorFields>
  );
}
