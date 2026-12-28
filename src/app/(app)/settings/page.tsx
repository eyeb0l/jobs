import Link from "next/link";
import { MIN_PASSPHRASE, requireAuth } from "@/lib/auth";
import { changePassphraseAction } from "@/app/actions/auth";
import { revokeExtensionTokenAction, saveAiAction, setExtensionAutofillAction, saveKeysAction, saveSourcesAction, testKeysAction } from "@/app/actions/settings";
import { ExtensionConnect } from "@/components/extension-connect";
import { AutoApplySettings } from "@/components/auto-apply";
import { ActionForm, PassphraseInput, SubmitButton } from "@/components/forms";
import { ModelRoute } from "@/components/model-route";
import { SectionIndex, Tabs } from "@/components/tabs";
import { Badge, Card, Field, Input, Notice, PageHeader, Section, Textarea } from "@/components/ui";
import { monthSpendUsd } from "@/lib/ai/client";
import { DECISION_TASKS, DECISIONS_MODEL, TASKS, type DecisionTask, type Task } from "@/lib/ai/models";
import { listApiTokens } from "@/lib/api-tokens";
import { all } from "@/lib/db";
import { dataDir, isMockAI, keyFile } from "@/lib/env";
import { isAnywhere, isNI, ukSearchCities } from "@/lib/places";
import { TransferableSkills } from "@/components/transferable-skills";
import { DiscoverySettings } from "@/components/cv-discovery";
import { cvTerms } from "@/lib/sources/cv-terms";
import { getCv, getProfile } from "@/lib/profile";
import { getConfig, secretHint } from "@/lib/settings";
import { recentRuns, searchKeywords, SOURCE_LABELS } from "@/lib/sources";
import { MAX_RELOCATION_SEARCHES, boardPlan } from "@/lib/sources/plan";
import { formatDate, relativeDays } from "@/lib/text";
import { relocationMode } from "@/lib/types";

export const metadata = { title: "Settings" };

const sections: Record<string, [string, string][]> = {
  ai: [["keys", "API keys"], ["models", "Models by task"], ["limits", "Automation and budget"], ["spend", "Spend this month"]],
  sources: [["search", "What to search for"], ["ni", "Northern Ireland"], ["uk", "UK job boards"], ["company", "Company career boards"], ["remote", "Remote job boards"], ["schedule", "Schedule"], ["transferable", "Transferable skills"], ["board-keys", "Board API keys"], ["fetches", "Recent fetches"]],
  extension: [["install", "Save jobs from any site"], ["connect", "Connect a browser"], ["browsers", "Connected browsers"]],
  "auto-apply": [["rules", "Direct applications"], ["activity", "Recent activity"], ["saved", "Saved listings"]],
  security: [["privacy", "How your data is protected"], ["passphrase", "Change passphrase"], ["data", "Your data"]],
};

function Toggle({ name, label, defaultChecked, hint }: { name: string; label: React.ReactNode; defaultChecked: boolean; hint?: React.ReactNode }) {
  return (
    <label className="flex min-h-9 items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 h-4 w-4" />
      <span>
        <span className="text-[0.95rem] font-medium">{label}</span>
        {hint && <span className="block text-[0.84rem] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function KeyField({ name, label, hint, placeholder }: { name: Parameters<typeof secretHint>[0]; label: string; hint?: React.ReactNode; placeholder?: string }) {
  const current = secretHint(name);
  return (
    <Field
      label={
        <span className="flex items-center gap-2">
          {label} {current ? <Badge tone="good">Saved {current}</Badge> : <Badge tone="outline">Not set</Badge>}
        </span>
      }
      htmlFor={name}
      hint={hint}
    >
      <Input id={name} name={name} type="password" autoComplete="off" placeholder={current ? "Leave blank to keep the saved key" : placeholder} />
      {current && (
        <label className="flex items-center gap-2 text-[0.82rem] text-muted">
          <input type="checkbox" name={`clear_${name}`} /> Remove saved key
        </label>
      )}
    </Field>
  );
}

const RELOCATION_PREFERENCES = "/profile?tab=preferences#relocation";

/** Where Adzuna and Reed look, worked out from the saved settings and profile. */
function SearchedPlaces({ keywords }: { keywords: string[] }) {
  const { search, sources } = getConfig();
  const profile = getProfile();
  const moving = relocationMode(profile) !== "no";
  const { searches, outsideUK, unrecognised, overLimit } = boardPlan(keywords, search, profile);
  const extra = searches.filter(s => s.relocation);
  const named = profile.relocationLocations.filter(place => !isAnywhere(place));
  const notes = !moving ? ["You’re staying local, so only this area is searched."]
    : !search.includeRelocationLocations ? ["Searching your relocation places is off, so only this area is searched."]
    : [
        !named.length && "You’d move anywhere, so there are no particular places to search. Add some to find jobs there.",
        extra.length > 0 && extra[0]!.keywords.length < searches[0]!.keywords.length &&
          `Relocation places use ${extra[0]!.keywords.length === 1 ? "your first keyword" : `your first ${extra[0]!.keywords.length} keywords`}.`,
        overLimit.length > 0 && `Not searched: ${overLimit.join(", ")}. Each fetch covers up to ${MAX_RELOCATION_SEARCHES} extra places, so put the ones that matter most first.`,
        outsideUK.length > 0 && `Not searched: ${outsideUK.join(", ")}. These boards only cover the UK here. Company career boards can still find jobs there.`,
        unrecognised.length > 0 && `Not searched: ${unrecognised.join(", ")}. We couldn’t tell whether ${unrecognised.length === 1 ? "it’s" : "they’re"} in the UK. For a UK town, add its county, such as “Ludlow, Shropshire”.`,
      ].filter(note => note !== false);
  return (
    <Card className="px-4 py-3.5 text-[0.9rem]">
      <h3 id="searched-places" className="font-medium">Places Adzuna and Reed search</h3>
      <ul aria-labelledby="searched-places" className="mt-2 flex flex-wrap gap-2">
        {searches.map(({ location, relocation }) => (
          <li key={location}>
            <Badge tone={relocation ? "accent" : "outline"}>
              {location} · {!relocation ? "home" : relocation.toLowerCase().startsWith(location.toLowerCase()) ? "relocation" : `relocation, for ${relocation}`}
            </Badge>
          </li>
        ))}
      </ul>
      {notes.map(note => <p key={note} className="mt-2 text-muted">{note}</p>)}
      {!sources.adzuna.enabled && !sources.reed.enabled && <p className="mt-2 text-muted">Both boards are off. Turn one on under UK job boards to start searching.</p>}
      <Link href={RELOCATION_PREFERENCES} className="mt-2 inline-block font-medium text-accent hover:underline">{moving ? "Edit relocation places" : "Change this in your profile"}</Link>
    </Card>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAuth();
  const { tab: requested } = await searchParams;
  const tab = requested === "sources" || requested === "extension" || requested === "auto-apply" || requested === "security" ? requested : "ai";
  const c = getConfig();
  const usage = tab === "ai" ? all<{ task: string; model: string; fast: number; n: number; cost: number; inp: number; out: number }>(
    `SELECT task, model, fast, COUNT(*) AS n, SUM(cost_usd) AS cost, SUM(input_tokens) AS inp, SUM(output_tokens) AS out
     FROM ai_usage WHERE created_at >= ? GROUP BY task, model, fast ORDER BY cost DESC`,
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
  ) : [];
  const spend = tab === "ai" ? monthSpendUsd() : 0;
  const runs = tab === "sources" ? recentRuns(6) : [];
  const effectiveKeywords = tab === "sources" ? searchKeywords() : [];
  const profile = getProfile();
  const targets = relocationMode(profile) === "no" ? [] : profile.relocationLocations.filter(place => !isAnywhere(place));
  const beyondNI = targets.some(place => !isNI(place));
  const beyondUK = targets.some(place => !ukSearchCities(place).length);

  return (
    <div className="pb-16">
      <PageHeader title="Settings" />
      <div className="mt-6">
        <Tabs
          active={tab}
          items={[
            { key: "ai", label: "AI models", href: "/settings?tab=ai" },
            { key: "sources", label: "Job sources", href: "/settings?tab=sources" },
            { key: "extension", label: "Browser extension", href: "/settings?tab=extension" },
            { key: "auto-apply", label: "Auto-apply", href: "/settings?tab=auto-apply" },
            { key: "security", label: "Security and data", href: "/settings?tab=security" },
          ]}
        />
      </div>

      <div className="grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="contents lg:col-start-2 lg:row-start-1 lg:block">
          <SectionIndex links={sections[tab]} />
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          {tab === "ai" && (
            <>
              {isMockAI() && <Notice tone="warn" className="mt-6">Test mode: AI calls are simulated (JOBS_AI_PROVIDER=mock).</Notice>}
              <Section id="keys" title="API keys" description="Encrypted with AES-256-GCM before being stored. Only the last four characters are ever shown.">
                <ActionForm action={saveKeysAction} protectEdits className="grid gap-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <KeyField name="openai_api_key" label="OpenAI" placeholder="sk-…" />
                    <KeyField name="anthropic_api_key" label="Anthropic" placeholder="sk-ant-…" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton pendingText="Saving…">Save keys</SubmitButton>
                  </div>
                </ActionForm>
                <ActionForm action={testKeysAction} className="mt-4 flex flex-col items-start gap-3">
                  <SubmitButton variant="ghost" size="sm" pendingText="Checking…" disabled={isMockAI()}>
                    {isMockAI() ? "Key testing is off in test mode" : "Test saved keys against the configured models"}
                  </SubmitButton>
                </ActionForm>
              </Section>

              <Section id="models" title="Models by task" description="Choose a model and its reasoning effort. Prices are estimated USD per million input and output tokens. Custom model costs use a conservative estimate." className="border-t border-line">
                <ActionForm action={saveAiAction} keepFields saveLabel="Save AI settings" className="flex flex-col gap-6">
                  <Card className="divide-y divide-line">
                    {(Object.keys(TASKS) as Task[]).map(t => (
                      <ModelRoute key={t} task={t} {...c.ai.routes[t]} />
                    ))}
                  </Card>
                  <div className="grid gap-5" id="limits">
                    <h2 className="text-xl font-semibold tracking-tight">Automation and budget</h2>
                    <Toggle name="autoScore" label="Assess new jobs automatically after each fetch" defaultChecked={c.ai.autoScore} />
                    <div className="grid gap-5 sm:grid-cols-3">
                      <Field label="Max auto-assessments per fetch" htmlFor="maxAutoScorePerRun" hint="0–200">
                        <Input id="maxAutoScorePerRun" name="maxAutoScorePerRun" type="number" required min={0} max={200} step="1" inputMode="numeric" defaultValue={c.ai.maxAutoScorePerRun} />
                      </Field>
                      <Field label="Min local score to auto-assess" htmlFor="minPrescoreForAI" hint="0–100. Collecting all vacancies uses CV points for screening and assessment.">
                        <Input id="minPrescoreForAI" name="minPrescoreForAI" type="number" required min={0} max={100} step="any" inputMode="decimal" defaultValue={c.ai.minPrescoreForAI} />
                      </Field>
                      <Field label="Monthly budget (USD)" htmlFor="monthlyBudgetUsd" hint="AI calls stop once reached. Enter 0 for no limit.">
                        <Input id="monthlyBudgetUsd" name="monthlyBudgetUsd" type="number" required min={0} step="any" inputMode="decimal" defaultValue={c.ai.monthlyBudgetUsd} />
                      </Field>
                    </div>
                    <Toggle
                      name="screenEnabled"
                      label="Screen every new job first with OpenAI Decisions"
                      hint={`Uses your OpenAI key for a quick fit estimate with ${DECISIONS_MODEL.id} (about $${DECISIONS_MODEL.inputPerM.toFixed(2)} per million tokens). When collecting all vacancies, only promising CV matches enter the screen. Elsewhere the screen replaces the keyword score. Full assessments explain the match.`}
                      defaultChecked={c.ai.screen.enabled}
                    />
                    <div className="grid gap-5 sm:grid-cols-3">
                      <Field label="Min screen score to auto-assess" htmlFor="screenMinScore" hint="0–100, same bands as the fit score">
                        <Input id="screenMinScore" name="screenMinScore" type="number" required min={0} max={100} step="any" inputMode="decimal" defaultValue={c.ai.screen.minScore} />
                      </Field>
                    </div>
                    <Toggle
                      name="autoVerify"
                      label="Fact-check generated documents with a second AI pass"
                      hint="Adds a cost per document. Checks for numbers, new terms and overstated claims always run."
                      defaultChecked={c.ai.autoVerify}
                    />
                  </div>
                </ActionForm>
              </Section>

              <Section id="spend" title="Spend this month" description={`Estimated from token usage: $${spend.toFixed(2)}${c.ai.monthlyBudgetUsd ? ` of $${c.ai.monthlyBudgetUsd.toFixed(2)}` : ""}.`} className="border-t border-line">
                {c.ai.monthlyBudgetUsd > 0 && (
                  <progress className="mb-4 block h-2.5 w-full accent-[var(--btn)]" aria-label="Budget used this month" value={spend} max={c.ai.monthlyBudgetUsd} />
                )}
                {usage.length ? (
                  <div className="panel overflow-x-auto px-4 py-2">
                    <table className="w-full text-left text-[0.88rem]" aria-label="AI usage by task and model">
                      <thead className="text-muted">
                        <tr className="border-b border-line">
                          <th className="py-2 pr-4 font-medium">Task</th>
                          <th className="hidden py-2 pr-4 font-medium sm:table-cell">Model</th>
                          <th className="py-2 pr-4 text-right font-medium">Calls</th>
                          <th className="hidden py-2 pr-4 text-right font-medium sm:table-cell">Tokens in / out</th>
                          <th className="py-2 text-right font-medium">Cost</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {usage.map((u) => (
                          <tr key={u.task + u.model + u.fast} className="border-b border-line">
                            <td className="py-2 pr-4">{TASKS[u.task as Task]?.label ?? DECISION_TASKS[u.task as DecisionTask]?.label ?? u.task}
                              {!!u.fast && <Badge tone="accent" className="ml-2">Fast</Badge>}
                              <span className="mt-1 block text-xs text-muted sm:hidden">{u.model} · {u.inp.toLocaleString("en-GB")} in / {u.out.toLocaleString("en-GB")} out</span>
                            </td>
                            <td className="hidden py-2 pr-4 text-ink-2 sm:table-cell">{u.model}</td>
                            <td className="py-2 pr-4 text-right">{u.n}</td>
                            <td className="hidden py-2 pr-4 text-right sm:table-cell">
                              {u.inp.toLocaleString("en-GB")} / {u.out.toLocaleString("en-GB")}
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">${u.cost.toFixed(3)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-[0.9rem] text-muted">No AI usage yet this month.</p>
                )}
              </Section>
            </>
          )}

          {tab === "sources" && (
            <>
              <ActionForm saveLabel="Save sources" action={saveSourcesAction} className="flex flex-col">
                <Section id="search" title="What to search for">
                  <DiscoverySettings enabled={c.search.cvDiscovery} broad={c.search.broadDiscovery} salary={profile.salaryMin}
                    aiMinimum={c.ai.minPrescoreForAI} aiLimit={c.ai.autoScore ? c.ai.maxAutoScorePerRun : 0} terms={cvTerms(getCv().cv)} approved={c.search.cvTermIds}
                    keywords={c.search.keywords} current={effectiveKeywords} />
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Search around" htmlFor="location" hint="Your home area. Used by Adzuna and Reed.">
                      <Input id="location" name="location" defaultValue={c.search.location} />
                    </Field>
                    <Field label="Radius (miles)" htmlFor="radiusMiles" hint="0–200. Applies to every place searched.">
                      <Input id="radiusMiles" name="radiusMiles" type="number" required min={0} max={200} step="1" inputMode="numeric" defaultValue={c.search.radiusMiles} />
                    </Field>
                    <Field label="Ignore listings older than (days)" htmlFor="maxAgeDays" hint="1–90">
                      <Input id="maxAgeDays" name="maxAgeDays" type="number" required min={1} max={90} step="1" inputMode="numeric" defaultValue={c.search.maxAgeDays} />
                    </Field>
                  </div>
                  <div className="mt-5 grid gap-4">
                    <Toggle name="includeRemote" label="Include remote jobs open to UK residents" defaultChecked={c.search.includeRemote} />
                    <Toggle name="includeROI" label="Include jobs in the Republic of Ireland" hint={`For cross-border commutes, e.g. Dundalk or Dublin.${beyondUK ? " Jobs in your relocation places are kept either way." : ""}`} defaultChecked={c.search.includeROI} />
                    <Toggle name="includeRelocationLocations" label="Search my relocation places too" hint={`Adzuna and Reed also search up to ${MAX_RELOCATION_SEARCHES} UK places you’d move to. This makes no difference while you’re staying local.`} defaultChecked={c.search.includeRelocationLocations} />
                    <SearchedPlaces keywords={effectiveKeywords} />
                  </div>
                </Section>

                <Section id="ni" title="Northern Ireland" description={`No API keys needed. These sources cover the whole region, regardless of your search radius.${beyondNI ? " For your relocation places outside Northern Ireland, use the UK job boards and company career boards below." : ""}`} className="border-t border-line">
                  <div className="grid gap-4">
                    <Toggle name="jobapplyni" label={SOURCE_LABELS.jobapplyni} hint="Checks each search term or works through all sectors when collecting all vacancies. Opens up to 12 new adverts per fetch." defaultChecked={c.sources.jobapplyni.enabled} />
                    <Toggle name="nics" label={SOURCE_LABELS.nics} hint="Matches vacancies locally. Open the advert for the candidate information booklet." defaultChecked={c.sources.nics.enabled} />
                    <Toggle name="hscni" label={SOURCE_LABELS.hscni} hint="Matches Health and Social Care vacancy summaries locally. Open the advert for the full job description." defaultChecked={c.sources.hscni.enabled} />
                  </div>
                </Section>

                <Section id="uk" title="UK job boards" description="Search by location and optional keywords with free developer keys." className="border-t border-line">
                  <div className="grid gap-4">
                    <Card className="grid gap-4 p-5">
                      <Toggle name="adzuna" label="Adzuna" hint={<>Aggregates most UK boards. Get an app ID and key at <a className="underline" href="https://developer.adzuna.com/signup" target="_blank" rel="noreferrer">developer.adzuna.com</a>. Descriptions are snippets.</>} defaultChecked={c.sources.adzuna.enabled} />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="App ID" htmlFor="adzunaAppId">
                          <Input id="adzunaAppId" name="adzunaAppId" defaultValue={c.sources.adzuna.appId} autoComplete="off" />
                        </Field>
                      </div>
                    </Card>
                    <Card className="p-5">
                      <Toggle name="reed" label="Reed" hint={<>Get a free key at <a className="underline" href="https://www.reed.co.uk/developers/jobseeker" target="_blank" rel="noreferrer">reed.co.uk/developers</a>. Full descriptions for the top results.</>} defaultChecked={c.sources.reed.enabled} />
                    </Card>
                  </div>
                </Section>

                <Section id="company" title="Company career boards" description="Follow specific employers that use these applicant-tracking systems. Enter board names from their careers URL (e.g. jobs.lever.co/acme → acme), one per line." className="border-t border-line">
                  <div className="grid gap-4 sm:grid-cols-3">
                    {(["greenhouse", "lever", "ashby"] as const).map((k) => (
                      <Card key={k} className="flex flex-col gap-3 p-5">
                        <Toggle name={k} label={SOURCE_LABELS[k]} defaultChecked={c.sources[k].enabled} />
                        <Textarea name={`${k}Boards`} rows={4} defaultValue={c.sources[k].boards.join("\n")} aria-label={`${SOURCE_LABELS[k]} boards`} placeholder={k === "lever" ? "acme\neu:acme-eu" : "acme"} className="text-[0.86rem]" />
                      </Card>
                    ))}
                  </div>
                </Section>

                <Section id="remote" title="Remote job boards" description={`Only remote roles open to UK residents${beyondUK ? ", or limited to one of your relocation places," : ""} are kept.`} className="border-t border-line">
                  <div className="grid gap-4">
                    <Toggle name="remotive" label="Remotive" hint="Polled at most every 6 hours, as their terms ask. Listings link back to Remotive." defaultChecked={c.sources.remotive.enabled} />
                    <Toggle name="himalayas" label="Himalayas" defaultChecked={c.sources.himalayas.enabled} />
                  </div>
                </Section>

                <Section id="schedule" title="Schedule" className="border-t border-line">
                  <div className="grid gap-5 sm:grid-cols-2 sm:items-center">
                    <Toggle name="scheduleEnabled" label="Fetch automatically" defaultChecked={c.schedule.enabled} />
                    <Field label="Every (hours)" htmlFor="intervalHours" hint="1–168">
                      <Input id="intervalHours" name="intervalHours" type="number" required min={1} max={168} step="1" inputMode="numeric" defaultValue={c.schedule.intervalHours} />
                    </Field>
                  </div>
                </Section>
              </ActionForm>

              <TransferableSkills />

              <Section id="board-keys" title="Board API keys" className="mt-6 border-t border-line">
                <ActionForm action={saveKeysAction} protectEdits className="grid gap-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <KeyField name="adzuna_app_key" label="Adzuna app key" />
                    <KeyField name="reed_api_key" label="Reed API key" />
                  </div>
                  <div>
                    <SubmitButton variant="secondary" pendingText="Saving…">
                      Save keys
                    </SubmitButton>
                  </div>
                </ActionForm>
              </Section>

              <Section id="fetches" title="Recent fetches" className="border-t border-line">
                {runs.length ? (
                  <ul className="divide-y divide-line text-[0.88rem]">
                    {runs.map((run) => (
                      <li key={run.id} className="py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{formatDate(run.started_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          <Badge tone={run.status === "ok" ? "good" : run.status === "running" ? "accent" : "bad"}>{run.status}</Badge>
                          <span className="text-muted">{run.trigger}</span>
                          {run.summary?.cvDiscovery && <Badge tone="accent">{run.summary.broadDiscovery ? "All vacancies" : "CV discovery"}</Badge>}
                          {run.summary && <span className="text-muted">· {run.summary.added} added · {run.summary.scored} assessed</span>}
                        </div>
                        {run.error && <p className="mt-1 text-bad">{run.error}</p>}
                        {run.summary && (
                          <ul className="mt-1.5 flex flex-col gap-0.5 text-[0.8rem] text-muted">
                            {run.summary.sources.map((s) => (
                              <li key={s.source}>
                                <span className="text-ink-2">{SOURCE_LABELS[s.source] ?? s.source}</span>:{" "}
                                {s.skipped ? `skipped (${s.skipped})` : s.error ? <span className="text-bad">{s.error}</span> : `${s.fetched} found, ${s.added} new, ${s.duplicates} already seen, ${s.outOfArea} outside your area, ${s.irrelevant} not relevant${s.belowMinimum ? `, ${s.belowMinimum} below minimum pay` : ""}${s.closed ? `, ${s.closed} closed` : ""}${s.excluded ? `, ${s.excluded} excluded` : ""}${s.tooOld ? `, ${s.tooOld} too old` : ""}`}
                                {s.warning && <span className="text-bad"> · {s.warning}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[0.9rem] text-muted">No fetches yet.</p>
                )}
              </Section>
            </>
          )}

          {tab === "extension" && <ExtensionTab />}
          {tab === "auto-apply" && <AutoApplySettings />}

          {tab === "security" && (
            <>
              <Section id="privacy" title="How your data is protected">
                <ul className="flex list-disc flex-col gap-2 pl-5 text-[0.92rem] text-ink-2">
                  <li>The app listens only on this machine (127.0.0.1) and is published to your tailnet with Tailscale Serve over HTTPS. It is not on the public internet.</li>
                  <li>Your profile, CV, notes, generated documents, fit assessments and API keys are encrypted with AES-256-GCM before they reach the database.</li>
                  <li>Database: <code className="text-[0.85em]">{dataDir()}</code> · encryption key: <code className="text-[0.85em]">{keyFile()}</code>. Both are readable only by your user account. Back up the key separately; without it the data can't be decrypted.</li>
                  <li>Your name, email, phone and postcode are never sent to AI providers. Documents get them added locally. OpenAI Responses requests use <code className="text-[0.85em]">store: false</code>.</li>
                  <li>Sign-in sessions last 30 days, and passphrase guessing is throttled.</li>
                </ul>
              </Section>
              <Section id="passphrase" title="Change passphrase" className="border-t border-line">
                <ActionForm action={changePassphraseAction} refreshFieldsOnSuccess className="grid max-w-md gap-4">
                  <Field label="Current passphrase" htmlFor="current">
                    <PassphraseInput id="current" name="current" autoComplete="current-password" required />
                  </Field>
                  <Field label="New passphrase" htmlFor="next" hint={`Use at least ${MIN_PASSPHRASE} characters.`}>
                    <PassphraseInput id="next" name="next" minLength={MIN_PASSPHRASE} autoComplete="new-password" required />
                  </Field>
                  <Field label="Confirm new passphrase" htmlFor="confirm">
                    <PassphraseInput id="confirm" name="confirm" minLength={MIN_PASSPHRASE} autoComplete="new-password" required />
                  </Field>
                  <div>
                    <SubmitButton pendingText="Changing…">Change passphrase</SubmitButton>
                  </div>
                </ActionForm>
              </Section>
              <Section id="data" title="Your data" className="border-t border-line">
                <p className="max-w-[70ch] text-[0.92rem] text-muted">
                  This JSON export includes your profile, CV text and facts, settings, jobs, documents, applications, preparation and notes.
                  It excludes the original upload, passphrase, API keys and browser connection codes.
                </p>
                <p className="mt-2 text-sm font-medium text-warn">The download is unencrypted. Store it somewhere private.</p>
                <a href="/api/export" download className="mt-2 inline-flex min-h-10 items-center text-[0.92rem] font-medium text-accent underline">
                  Download my data
                </a>
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ExtensionTab() {
  const tokens = listApiTokens();
  const { autoApply } = getConfig();
  return (
    <>
      <Section id="install" title="Save jobs from any site" description="A Chrome extension that reads the job advert you're looking at, including on sites that block the link importer (LinkedIn, Indeed and so on), and adds it to your saved jobs.">
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-[0.92rem] text-ink-2">
          <li>
            <a href="/api/extension/download" className="font-medium text-ink underline">
              Download the extension
            </a>{" "}
            and unzip it.
          </li>
          <li>
            In Chrome (or Edge, Brave or Arc), open <code className="text-[0.85em]">chrome://extensions</code>, turn on <strong>Developer mode</strong>, click <strong>Load unpacked</strong> and choose the <code className="text-[0.85em]">jobs-extension</code> folder.
          </li>
          <li>Create a connection code below and paste it into the extension. It asks for one the first time you click it.</li>
          <li>
            On any job advert, click the extension (or press <kbd className="rounded border border-line-strong px-1 text-[0.8em]">Alt</kbd>+<kbd className="rounded border border-line-strong px-1 text-[0.8em]">Shift</kbd>+<kbd className="rounded border border-line-strong px-1 text-[0.8em]">J</kbd>), check the title, employer and location, and press <strong>Save to Jobs</strong>. On busy pages, highlight the advert text first.
          </li>
          <li>
            On an application form, click the extension and choose <strong>Fill this application</strong>. Contact details and eligibility questions come straight from your profile. Open questions are answered from your CV facts by your form-answer model and checked like your documents. You review every answer before it goes into the form, and you submit it yourself.
          </li>
        </ol>
        <p className="mt-4 text-[0.84rem] text-muted">
          Saving and filling work when you click the extension. Optional <a href="/settings?tab=auto-apply" className="font-medium text-accent underline">auto-apply on NIJobs and NIJobFinder</a> opens its own tabs and needs separate permission. Your device must be on your tailnet to reach this app.
        </p>
      </Section>

      <Section id="connect" title="Connect a browser" className="border-t border-line">
        <ExtensionConnect connections={tokens.map(({ id, autofill }) => ({ id, autofill }))} />
      </Section>

      <Section id="browsers" title="Connected browsers" description="Every code can add jobs. Form filling allows contact details and answers from your CV. Only the browser you select for automatic submissions can also collect the generated files for a qualifying application." className="border-t border-line">
        {tokens.length ? (
          <ul className="divide-y divide-line rounded-[8px] border border-line bg-surface">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[0.94rem] font-medium">{t.name}</div>
                  <div className="text-[0.8rem] text-muted">
                    Connected {formatDate(t.createdAt)} · {t.lastUsedAt ? `last used ${relativeDays(t.lastUsedAt)}` : "not used yet"}
                  </div>
                  <div className="mt-1">{t.autofill ? <Badge tone="accent">Saves jobs · fills forms</Badge> : <Badge tone="outline">Saves jobs only</Badge>}</div>
                  {autoApply.mode !== "off" && autoApply.browserId === t.id && <Badge tone="warn">{autoApply.mode === "check" ? "Checks forms on " : "Submits applications on "}{autoApply.sites.join(" and ")}</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                <form action={setExtensionAutofillAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="on" value={t.autofill ? "0" : "1"} />
                  <SubmitButton variant="ghost" size="sm" pendingText="Saving…">
                    {t.autofill ? "Turn off form filling" : "Allow form filling"}
                  </SubmitButton>
                </form>
                <form action={revokeExtensionTokenAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton variant="danger" size="sm" pendingText="Disconnecting…">
                    Disconnect
                  </SubmitButton>
                </form>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.9rem] text-muted">No browsers connected yet.</p>
        )}
      </Section>
    </>
  );
}
