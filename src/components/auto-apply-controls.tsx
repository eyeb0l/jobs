"use client";

import { useState } from "react";
import { saveAutoApplyAction } from "@/app/actions/settings";
import { APPLY_SITES, type ApplySite } from "@/lib/job-url";
import type { AutoApplyRule } from "@/lib/settings";
import { ActionForm, SubmitButton } from "./forms";
import { Field, Input, Select } from "./ui";

export function AutoApplyControls({ rule, browsers, eligible, used }: {
  rule: AutoApplyRule;
  browsers: { id: string; name: string }[];
  eligible: { site: ApplySite; score: number; title: string; company: string | null }[];
  used: number;
}) {
  const [mode, setMode] = useState(rule.mode);
  const [sites, setSites] = useState(rule.sites);
  const [browser, setBrowser] = useState(rule.browserId);
  const [above, setAbove] = useState(rule.above);
  const [limit, setLimit] = useState(rule.dailyLimit);
  const [allowCvDeletion, setAllowCvDeletion] = useState(rule.mode === "send" && rule.allowCvDeletion);
  const jobs = eligible.filter(j => sites.includes(j.site) && j.score > above);
  const remaining = Math.max(0, limit - used);
  const changed = mode !== rule.mode || above !== rule.above || limit !== rule.dailyLimit || browser !== rule.browserId ||
    sites.join() !== rule.sites.join() || (mode === "send" && allowCvDeletion !== rule.allowCvDeletion);
  return (
    <ActionForm action={saveAutoApplyAction} protectEdits={changed} className="grid max-w-2xl gap-5">
      <input type="hidden" name="revision" value={rule.revision} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">Job sites</legend>
        {APPLY_SITES.map(site => (
          <label key={site} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 has-checked:border-accent has-checked:bg-accent-soft">
            <input type="checkbox" className="mt-1 size-4 shrink-0" name="sites" value={site} checked={sites.includes(site)}
              onChange={e => {
                setSites(APPLY_SITES.filter(s => s === site ? e.target.checked : sites.includes(s)));
                if (site === "NIJobs" && !e.target.checked) setAllowCvDeletion(false);
              }} />
            <span className="text-[0.94rem] font-medium">{site}
              <span className="block text-[0.86rem] font-normal text-muted">{site === "NIJobs"
                ? "Direct forms and signed-in Smart Apply. NIJobs may save a draft. Your profile can answer supported Yes/No questions about UK work eligibility, sponsorship and driving licences."
                : "Stay signed out for the guest form. Jobs sends a CV and cover message. CV sharing, alerts and marketing stay off."}</span>
            </span>
          </label>
        ))}
        {!sites.length && <p className="text-sm text-warn" role="alert">Choose at least one site.</p>}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Apply above a fit score of" htmlFor="above" hint="Strictly above, using the full assessment.">
          <Input type="number" min={0} max={100} required name="above" id="above" defaultValue={rule.above} onChange={e => setAbove(e.target.valueAsNumber)} />
        </Field>
        <Field label="Daily limit" htmlFor="dailyLimit" hint="Shared across sites. Each set of drafts counts, even if held for review. Resets at UK midnight.">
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
          ["send", "Apply automatically", "Submit a tailored, fact-checked CV and any required cover letter or message on supported forms."],
        ] as const).map(([value, label, hint]) => (
          <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 has-checked:bg-accent-soft">
            <input type="radio" className="mt-1 size-4 shrink-0" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
            <span className="text-[0.94rem] font-medium">{label}<span className="block text-[0.86rem] font-normal text-muted">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      {mode === "send" && sites.includes("NIJobs") && (
        <label className="flex cursor-pointer items-start gap-3 text-[0.94rem]">
          <input type="checkbox" name="allowCvDeletion" className="mt-1 size-4 shrink-0" checked={allowCvDeletion}
            onChange={e => setAllowCvDeletion(e.target.checked)} />
          <span className="font-medium">Allow replacement using Delete on the application form
            <span className="block text-[0.86rem] font-normal text-muted">Jobs can choose “Yes, delete” for the attached CV once the new file is ready. NIJobs may remove your saved copy. Leave this off to review those applications yourself.</span>
          </span>
        </label>
      )}
      {mode === "send" && sites.length > 0 && changed && (
        <div className="grid gap-3 rounded-lg bg-warn-soft p-4 text-[0.91rem] text-warn">
          {Number.isInteger(above) && Number.isInteger(limit) && (
            <div role="status">
              <p className="font-semibold">{jobs.length} saved {jobs.length === 1 ? "job meets" : "jobs meet"} these rules. {remaining
                ? `Up to ${remaining} more ${remaining === 1 ? "attempt" : "attempts"} today.` : "Daily limit reached. Resets at UK midnight."}</p>
              {jobs.length > 0 && <p className="mt-1">Next in line — {jobs.slice(0, 3).map(j => `${j.title} at ${j.company} (${j.score})`).join(", ")}{jobs.length > 3 && "…"}</p>}
            </div>
          )}
          {sites.includes("NIJobFinder") && <p>Applying on NIJobFinder means agreeing to its{" "}
            <a className="underline" href="https://www.nijobfinder.co.uk/terms-and-conditions" target="_blank" rel="noreferrer">terms and conditions</a> and{" "}
            <a className="underline" href="https://www.nijobfinder.co.uk/privacy-policy" target="_blank" rel="noreferrer">privacy policy</a>.</p>}
          <label className="flex cursor-pointer items-start gap-3">
            <input className="mt-1 size-4 shrink-0" type="checkbox" name="confirm" required key={`${browser}-${above}-${limit}-${allowCvDeletion}-${sites.join()}`} />
            <span>I authorise Jobs to send real applications for current and future qualifying saved vacancies on {sites.join(" and ")}. Generating documents uses my AI budget. Employers will receive my details.</span>
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton disabled={!changed || !sites.length} pendingText="Saving…">Save auto-apply settings</SubmitButton>
        <span role="status" className="text-sm text-muted">
          {changed ? "Unsaved changes" : mode === "send" ? "Automatic submissions authorised" : mode === "check" ? "Checks only · no submissions" : "Auto-apply is off"}
        </span>
      </div>
    </ActionForm>
  );
}
