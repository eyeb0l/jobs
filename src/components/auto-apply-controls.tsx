"use client";

import { useState } from "react";
import { saveAutoApplyAction } from "@/app/actions/settings";
import type { AutoApplyRule } from "@/lib/settings";
import { ActionForm, SubmitButton } from "./forms";
import { Field, Input, Select } from "./ui";

export function AutoApplyControls({ rule, browsers, eligible, used }: {
  rule: AutoApplyRule;
  browsers: { id: string; name: string }[];
  eligible: { score: number; title: string; company: string | null }[];
  used: number;
}) {
  const [mode, setMode] = useState(rule.mode);
  const [browser, setBrowser] = useState(rule.browserId);
  const [above, setAbove] = useState(rule.above);
  const [limit, setLimit] = useState(rule.dailyLimit);
  const [allowCvDeletion, setAllowCvDeletion] = useState(rule.mode === "send" && rule.allowCvDeletion);
  const jobs = eligible.filter(j => j.score > above);
  const remaining = Math.max(0, limit - used);
  const changed = mode !== rule.mode || above !== rule.above || limit !== rule.dailyLimit || browser !== rule.browserId ||
    (mode === "send" && allowCvDeletion !== rule.allowCvDeletion);
  return (
    <ActionForm action={saveAutoApplyAction} protectEdits={changed} className="grid max-w-2xl gap-5">
      <input type="hidden" name="revision" value={rule.revision} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Apply above a fit score of" htmlFor="above" hint="Strictly above, using the full assessment.">
          <Input type="number" min={0} max={100} required name="above" id="above" defaultValue={rule.above} onChange={e => setAbove(e.target.valueAsNumber)} />
        </Field>
        <Field label="Daily limit" htmlFor="dailyLimit" hint="Each set of drafts started counts, even if held for review. Resets at UK midnight.">
          <Input type="number" min={1} max={20} required name="dailyLimit" id="dailyLimit" defaultValue={rule.dailyLimit} onChange={e => setLimit(e.target.valueAsNumber)} />
        </Field>
      </div>
      <Field label="Connected browser" htmlFor="browserId" hint="Choose one browser with form filling enabled. Only this connection can collect the files for a qualifying job.">
        <Select id="browserId" name="browserId" required={mode !== "off"} defaultValue={rule.browserId} onChange={e => setBrowser(e.target.value)}>
          <option value="">Choose a browser</option>
          {browsers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      </Field>
      <fieldset className="grid gap-1">
        <legend className="mb-2 font-medium">When a saved job qualifies</legend>
        {([
          ["off", "Off", "Leave applications to me."],
          ["check", "Check forms only", "Check direct forms without writing or sending anything. Leave buttons that may save a draft untouched."],
          ["send", "Apply automatically", "Open verified NIJobs forms, answer supported Yes/No questions from your profile and submit a fact-checked CV and any required letter. NIJobs may save a draft."],
        ] as const).map(([value, label, hint]) => (
          <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 has-checked:bg-accent-soft">
            <input type="radio" className="mt-1 size-4 shrink-0" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
            <span className="text-[0.94rem] font-medium">{label}<span className="block text-[0.86rem] font-normal text-muted">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      {mode === "send" && (
        <label className="flex cursor-pointer items-start gap-3 text-[0.94rem]">
          <input type="checkbox" name="allowCvDeletion" className="mt-1 size-4 shrink-0" checked={allowCvDeletion}
            onChange={e => setAllowCvDeletion(e.target.checked)} />
          <span className="font-medium">Allow replacement using Delete on the application form
            <span className="block text-[0.86rem] font-normal text-muted">Jobs can choose “Yes, delete” for the attached CV once the new file is ready. NIJobs may remove your saved copy. Leave this off to review those applications yourself.</span>
          </span>
        </label>
      )}
      {mode === "send" && changed && (
        <div className="grid gap-3 rounded-lg bg-warn-soft p-4 text-[0.91rem] text-warn">
          {Number.isInteger(above) && Number.isInteger(limit) && (
            <div role="status">
              <p className="font-semibold">{jobs.length} saved {jobs.length === 1 ? "job meets" : "jobs meet"} these rules. {remaining
                ? `Up to ${remaining} more ${remaining === 1 ? "attempt" : "attempts"} today.` : "Daily limit reached. Resets at UK midnight."}</p>
              {jobs.length > 0 && <p className="mt-1">Next in line — {jobs.slice(0, 3).map(j => `${j.title} at ${j.company} (${j.score})`).join(", ")}{jobs.length > 3 && "…"}</p>}
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-3">
            <input className="mt-1 size-4 shrink-0" type="checkbox" name="confirm" required key={`${browser}-${above}-${limit}-${allowCvDeletion}`} />
            <span>I authorise Jobs to send real applications for current and future qualifying saved NIJobs vacancies. Generating documents uses my AI budget. Employers will receive my details.</span>
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton disabled={!changed} pendingText="Saving…">Save auto-apply settings</SubmitButton>
        <span role="status" className="text-sm text-muted">
          {changed ? "Unsaved changes" : mode === "send" ? "Automatic submissions authorised" : mode === "check" ? "Checks only · no submissions" : "Auto-apply is off"}
        </span>
      </div>
    </ActionForm>
  );
}
