"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, Textarea } from "./ui";

export function DiscoverySettings({ enabled, broad, salary, aiMinimum, aiLimit, terms, approved, keywords, current }: {
  enabled: boolean;
  broad: boolean;
  salary: number | null;
  aiMinimum: number;
  aiLimit: number;
  terms: { term: string; id: string; transferable?: boolean }[];
  approved: string[];
  keywords: string[];
  current: string[];
}) {
  const [byCv, setByCv] = useState(enabled);
  const [collectAll, setCollectAll] = useState(broad);
  const [selection, setChosen] = useState(approved);
  const chosen = selection.filter(id => terms.some(t => t.id === id));
  return (
    <div className="mb-5 grid gap-4">
      <label className="flex items-start gap-3">
        <input type="checkbox" name="cvDiscovery" className="mt-1 size-4 shrink-0" checked={byCv} onChange={e => setByCv(e.target.checked)} />
        <span>
          <span className="font-medium">Discover jobs by CV</span>
          <span className="block text-sm text-muted">Rank adverts locally by similar responsibilities and shared skills, even when employers use different wording.</span>
        </span>
      </label>
      {byCv && (
        <div className="grid min-w-0 gap-3 rounded-xl border border-line bg-surface p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-4 shrink-0" name="broadDiscovery" checked={collectAll} onChange={e => setCollectAll(e.target.checked)} />
            <span>
              <span className="font-medium">Collect all vacancies in range</span>
              <span className="block text-sm text-muted">Search enabled sources without titles or keywords. Keep low matches for review. Board limits mean some results arrive over several fetches.</span>
            </span>
          </label>
          {collectAll && <div className="grid gap-2 text-sm text-ink-2">
            <p>Uses your locations, work modes, age limit and exclusions. {salary ? `Skips jobs paying less than £${salary.toLocaleString("en-GB")} a year when the upper limit is clear.` : "No minimum salary set."} Keeps unknown pay. <Link className="font-medium text-accent underline" href="/profile?tab=preferences">Edit preferences</Link></p>
            <p>Local ranking is free. Automatic AI checks start at {aiMinimum} CV points. {aiLimit ? `Up to ${aiLimit} detailed assessments per fetch if a key is available.` : "Automatic detailed assessments are off."} <Link className="font-medium text-accent underline" href="/settings?tab=ai#limits">AI limits and budget</Link></p>
            <a href="#schedule" className="w-fit font-medium text-accent underline">Check fetch schedule</a>
          </div>}
        </div>
      )}
      {byCv && !collectAll && (
        <fieldset className="min-w-0 rounded-xl border border-line bg-surface p-4">
          <legend className="px-1 text-sm font-semibold">Skills to send to job boards · {chosen.length}/6</legend>
          <p className="text-sm text-ink-2">Choose in priority order. JobApplyNI searches up to six skills, Adzuna and Reed up to five, and Himalayas up to four. Only enabled boards are searched.</p>
          <div className="my-3 flex flex-wrap gap-2">
            {terms.map(({ id, term, transferable }) => {
              const index = chosen.indexOf(id);
              return (
                <label key={id} className="flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-lg border border-line px-3 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent has-disabled:opacity-50">
                  <input type="checkbox" className="size-4 shrink-0" checked={index >= 0} disabled={index < 0 && chosen.length >= 6}
                    onChange={e => setChosen(e.target.checked ? [...chosen, id] : chosen.filter(t => t !== id))} />
                  <span className="break-words">{term}{transferable && <span className="block text-xs">Transferable</span>}</span>
                  {index >= 0 && <span aria-hidden className="font-semibold">{index + 1}</span>}
                </label>
              );
            })}
            {chosen.map(id => <input key={id} name="cvTerm" value={id} type="hidden" />)}
          </div>
          {!chosen.length && <p className="mb-2 text-sm font-medium">No skills selected. Boards that need search terms will be skipped. <Link href="/profile" className="text-accent hover:underline">Edit CV skills</Link></p>}
          <p className="text-sm text-muted">Other feeds are matched locally. Saving makes CV match the default order in Jobs and pauses your regular keywords. Your automatic AI checks and budget still apply.</p>
        </fieldset>
      )}
      <div hidden={byCv}>
        <Field label="Search keywords" htmlFor="keywords" hint={`Up to 8, one per line. Searches use the first 6. Leave blank to use your target roles or CV.${!enabled && current.length ? ` Current search includes ${current.join(", ")}.` : ""}`}>
          <Textarea id="keywords" name="keywords" rows={3} defaultValue={keywords.join("\n")} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-accent">
        <a className="hover:underline" href="#transferable">Find transferable skills with AI</a>
        <Link className="hover:underline" href="/jobs?sort=cv">Try CV match on existing jobs</Link>
      </div>
    </div>
  );
}
