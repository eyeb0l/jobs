import { changePassphraseAction } from "@/app/actions/auth";
import { revokeExtensionTokenAction, saveAiAction, setExtensionAutofillAction, saveKeysAction, saveSourcesAction, testKeysAction } from "@/app/actions/settings";
import { ExtensionConnect } from "@/components/extension-connect";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Field, Input, Notice, PageHeader, Section, Select, Textarea } from "@/components/ui";
import { monthSpendUsd } from "@/lib/ai/client";
import { DECISION_TASKS, DECISIONS_MODEL, MODELS, TASKS, modelInfo, type DecisionTask, type Task } from "@/lib/ai/models";
import { listApiTokens } from "@/lib/api-tokens";
import { all } from "@/lib/db";
import { dataDir, isMockAI, keyFile } from "@/lib/env";
import { getConfig, secretHint } from "@/lib/settings";
import { recentRuns, searchKeywords, SOURCE_LABELS } from "@/lib/sources";
import { formatDate, relativeDays } from "@/lib/text";

export const metadata = { title: "Settings" };

function Toggle({ name, label, defaultChecked, hint }: { name: string; label: React.ReactNode; defaultChecked: boolean; hint?: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3">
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

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "ai" } = await searchParams;
  const c = getConfig();
  const usage = all<{ task: string; model: string; n: number; cost: number; inp: number; out: number }>(
    `SELECT task, model, COUNT(*) AS n, SUM(cost_usd) AS cost, SUM(input_tokens) AS inp, SUM(output_tokens) AS out
     FROM ai_usage WHERE created_at >= ? GROUP BY task, model ORDER BY cost DESC`,
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
  );
  const spend = monthSpendUsd();
  const runs = recentRuns(6);
  const effectiveKeywords = searchKeywords();

  return (
    <div className="max-w-4xl pb-16">
      <PageHeader eyebrow="Configuration" title="Settings" description="AI models and keys, where jobs come from, the browser extension, and security." />
      <div className="mt-6">
        <Tabs
          active={tab}
          items={[
            { key: "ai", label: "AI models", href: "/settings?tab=ai" },
            { key: "sources", label: "Job sources", href: "/settings?tab=sources" },
            { key: "extension", label: "Browser extension", href: "/settings?tab=extension" },
            { key: "security", label: "Security and data", href: "/settings?tab=security" },
          ]}
        />
      </div>

      {tab === "ai" && (
        <>
          {isMockAI() && <Notice tone="warn" className="mt-6">Test mode: AI calls are simulated (JOBS_AI_PROVIDER=mock).</Notice>}
          <Section title="API keys" description="Encrypted with AES-256-GCM before being stored. Only the last four characters are ever shown.">
            <ActionForm action={saveKeysAction} className="grid gap-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <KeyField name="openai_api_key" label="OpenAI" placeholder="sk-…" />
                <KeyField name="anthropic_api_key" label="Anthropic" placeholder="sk-ant-…" />
              </div>
              <div className="flex flex-wrap gap-2">
                <SubmitButton pendingText="Saving…">Save keys</SubmitButton>
              </div>
            </ActionForm>
            <ActionForm action={testKeysAction} className="mt-4 flex flex-col items-start gap-3">
              <SubmitButton variant="ghost" size="sm" pendingText="Checking…">
                Test keys against the configured models
              </SubmitButton>
            </ActionForm>
          </Section>

          <Section title="Which model does what" description="Defaults to GPT-6.1 Terra everywhere. Mix providers freely — e.g. a cheaper model for matching and a stronger one for writing." className="border-t border-line">
            <ActionForm action={saveAiAction} className="flex flex-col gap-6">
              <div className="overflow-hidden rounded-[8px] border border-line">
                {(Object.keys(TASKS) as Task[]).map((t) => {
                  const route = c.ai.routes[t];
                  const known = MODELS.some((m) => m.id === route.model);
                  const info = modelInfo(route.model);
                  return (
                    <div key={t} className="grid gap-3 border-b border-line bg-surface p-4 last:border-b-0 sm:grid-cols-[1fr_220px_130px] sm:items-center">
                      <div>
                        <div className="text-[0.94rem] font-medium">{TASKS[t].label}</div>
                        {!known && <div className="text-[0.78rem] text-muted">Custom: {route.model}</div>}
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Select name={`model_${t}`} defaultValue={known ? route.model : "__custom"} aria-label={`Model for ${TASKS[t].label}`}>
                          {MODELS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label} · ${m.inputPerM}/${m.outputPerM}
                            </option>
                          ))}
                          <option value="__custom">Other model ID…</option>
                        </Select>
                        <Input name={`custom_${t}`} placeholder="Custom model ID" defaultValue={known ? "" : route.model} aria-label={`Custom model ID for ${TASKS[t].label}`} className="h-8 text-[0.84rem]" />
                      </div>
                      <Select name={`effort_${t}`} defaultValue={route.effort} aria-label={`Reasoning effort for ${TASKS[t].label}`}>
                        {["none", "low", "medium", "high", "xhigh", "max"].map((e) => (
                          <option key={e} value={e} disabled={!info.efforts.includes(e as never)}>
                            {e === "none" ? "No reasoning" : `${e} effort`}
                          </option>
                        ))}
                      </Select>
                    </div>
                  );
                })}
              </div>
              <p className="-mt-3 text-[0.8rem] text-muted">Prices are USD per million input/output tokens, used for the spend estimate below. Custom models are costed conservatively.</p>
              <div className="grid gap-5">
                <Toggle name="autoScore" label="Assess new jobs automatically after each fetch" defaultChecked={c.ai.autoScore} />
                <div className="grid gap-5 sm:grid-cols-3">
                  <Field label="Max auto-assessments per fetch" htmlFor="maxAutoScorePerRun">
                    <Input id="maxAutoScorePerRun" name="maxAutoScorePerRun" inputMode="numeric" defaultValue={c.ai.maxAutoScorePerRun} />
                  </Field>
                  <Field label="Min keyword score to auto-assess" htmlFor="minPrescoreForAI" hint="0–100">
                    <Input id="minPrescoreForAI" name="minPrescoreForAI" inputMode="numeric" defaultValue={c.ai.minPrescoreForAI} />
                  </Field>
                  <Field label="Monthly budget (USD)" htmlFor="monthlyBudgetUsd" hint="AI calls stop when reached. 0 = no limit.">
                    <Input id="monthlyBudgetUsd" name="monthlyBudgetUsd" inputMode="decimal" defaultValue={c.ai.monthlyBudgetUsd} />
                  </Field>
                </div>
                <Toggle
                  name="screenEnabled"
                  label="Screen every new job first with OpenAI Decisions"
                  hint={`A quick fit estimate from ${DECISIONS_MODEL.id} (needs the OpenAI key; about $${DECISIONS_MODEL.inputPerM.toFixed(2)} per million tokens, so a fraction of a penny per job). Screened jobs are then picked for assessment by this estimate instead of the keyword score. It gives no reasons, so the full assessment still explains each fit.`}
                  defaultChecked={c.ai.screen.enabled}
                />
                <div className="grid gap-5 sm:grid-cols-3">
                  <Field label="Min screen score to auto-assess" htmlFor="screenMinScore" hint="0–100, same bands as the fit score">
                    <Input id="screenMinScore" name="screenMinScore" inputMode="numeric" defaultValue={c.ai.screen.minScore} />
                  </Field>
                </div>
                <Toggle
                  name="autoVerify"
                  label="Fact-check generated documents with a second AI pass"
                  hint="Recommended. Adds a small cost per document; automatic checks for numbers, new terms and overstated claims always run."
                  defaultChecked={c.ai.autoVerify}
                />
              </div>
              <div>
                <SubmitButton pendingText="Saving…">Save AI settings</SubmitButton>
              </div>
            </ActionForm>
          </Section>

          <Section title="Spend this month" description={`Estimated from token usage: $${spend.toFixed(2)}${c.ai.monthlyBudgetUsd ? ` of $${c.ai.monthlyBudgetUsd.toFixed(2)}` : ""}.`} className="border-t border-line">
            {usage.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[0.88rem]">
                  <thead className="text-muted">
                    <tr className="border-b border-line">
                      <th className="py-2 pr-4 font-medium">Task</th>
                      <th className="py-2 pr-4 font-medium">Model</th>
                      <th className="py-2 pr-4 text-right font-medium">Calls</th>
                      <th className="py-2 pr-4 text-right font-medium">Tokens in / out</th>
                      <th className="py-2 text-right font-medium">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {usage.map((u) => (
                      <tr key={u.task + u.model} className="border-b border-line">
                        <td className="py-2 pr-4">{TASKS[u.task as Task]?.label ?? DECISION_TASKS[u.task as DecisionTask]?.label ?? u.task}</td>
                        <td className="py-2 pr-4 text-ink-2">{u.model}</td>
                        <td className="py-2 pr-4 text-right">{u.n}</td>
                        <td className="py-2 pr-4 text-right">
                          {u.inp.toLocaleString("en-GB")} / {u.out.toLocaleString("en-GB")}
                        </td>
                        <td className="py-2 text-right">${u.cost.toFixed(3)}</td>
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
          <ActionForm action={saveSourcesAction} className="flex flex-col">
            <Section title="What to search for">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Search keywords" htmlFor="keywords" hint={`One per line. Leave empty to use your target roles${effectiveKeywords.length ? ` (currently: ${effectiveKeywords.join(", ")})` : ""}.`} className="sm:col-span-2">
                  <Textarea id="keywords" name="keywords" rows={3} defaultValue={c.search.keywords.join("\n")} />
                </Field>
                <Field label="Search around" htmlFor="location" hint="Used by Adzuna and Reed.">
                  <Input id="location" name="location" defaultValue={c.search.location} />
                </Field>
                <Field label="Radius (miles)" htmlFor="radiusMiles">
                  <Input id="radiusMiles" name="radiusMiles" inputMode="numeric" defaultValue={c.search.radiusMiles} />
                </Field>
                <Field label="Ignore listings older than (days)" htmlFor="maxAgeDays">
                  <Input id="maxAgeDays" name="maxAgeDays" inputMode="numeric" defaultValue={c.search.maxAgeDays} />
                </Field>
              </div>
              <div className="mt-5 grid gap-4">
                <Toggle name="includeRemote" label="Include remote jobs open to UK residents" defaultChecked={c.search.includeRemote} />
                <Toggle name="includeROI" label="Include jobs in the Republic of Ireland" hint="For cross-border commutes, e.g. Dundalk or Dublin." defaultChecked={c.search.includeROI} />
              </div>
            </Section>

            <Section title="UK job boards" description="Free developer keys. Both search by keyword and location, so they're the best source for Northern Ireland roles." className="border-t border-line">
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

            <Section title="Company career boards" description="Follow specific employers that use these applicant-tracking systems. Enter board names from their careers URL (e.g. jobs.lever.co/acme → acme), one per line." className="border-t border-line">
              <div className="grid gap-4 sm:grid-cols-3">
                {(["greenhouse", "lever", "ashby"] as const).map((k) => (
                  <Card key={k} className="flex flex-col gap-3 p-5">
                    <Toggle name={k} label={SOURCE_LABELS[k]} defaultChecked={c.sources[k].enabled} />
                    <Textarea name={`${k}Boards`} rows={4} defaultValue={c.sources[k].boards.join("\n")} aria-label={`${SOURCE_LABELS[k]} boards`} placeholder={k === "lever" ? "acme\neu:acme-eu" : "acme"} className="text-[0.86rem]" />
                  </Card>
                ))}
              </div>
            </Section>

            <Section title="Remote job boards" description="Only remote roles open to UK residents are kept." className="border-t border-line">
              <div className="grid gap-4">
                <Toggle name="remotive" label="Remotive" hint="Polled at most every 6 hours, as their terms ask. Listings link back to Remotive." defaultChecked={c.sources.remotive.enabled} />
                <Toggle name="himalayas" label="Himalayas" defaultChecked={c.sources.himalayas.enabled} />
              </div>
            </Section>

            <Section title="Schedule" className="border-t border-line">
              <div className="grid gap-5 sm:grid-cols-2 sm:items-end">
                <Toggle name="scheduleEnabled" label="Fetch automatically" defaultChecked={c.schedule.enabled} />
                <Field label="Every (hours)" htmlFor="intervalHours">
                  <Input id="intervalHours" name="intervalHours" inputMode="numeric" defaultValue={c.schedule.intervalHours} />
                </Field>
              </div>
            </Section>
            <div className="sticky bottom-20 md:bottom-4">
              <SubmitButton pendingText="Saving…">Save sources</SubmitButton>
            </div>
          </ActionForm>

          <Section title="Board API keys" className="mt-6 border-t border-line">
            <ActionForm action={saveKeysAction} className="grid gap-5">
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

          <Section title="Recent fetches" className="border-t border-line">
            {runs.length ? (
              <ul className="divide-y divide-line text-[0.88rem]">
                {runs.map((run) => (
                  <li key={run.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{formatDate(run.started_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                      <Badge tone={run.status === "ok" ? "good" : run.status === "running" ? "accent" : "bad"}>{run.status}</Badge>
                      <span className="text-muted">{run.trigger}</span>
                      {run.summary && <span className="text-muted">· {run.summary.added} added · {run.summary.scored} assessed</span>}
                    </div>
                    {run.error && <p className="mt-1 text-bad">{run.error}</p>}
                    {run.summary && (
                      <ul className="mt-1.5 flex flex-col gap-0.5 text-[0.8rem] text-muted">
                        {run.summary.sources.map((s) => (
                          <li key={s.source}>
                            <span className="text-ink-2">{SOURCE_LABELS[s.source] ?? s.source}</span>:{" "}
                            {s.skipped ? `skipped (${s.skipped})` : s.error ? <span className="text-bad">{s.error}</span> : `${s.fetched} found, ${s.added} new, ${s.duplicates} already seen, ${s.outOfArea} outside your area, ${s.irrelevant} not relevant${s.excluded ? `, ${s.excluded} excluded` : ""}${s.tooOld ? `, ${s.tooOld} too old` : ""}`}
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

      {tab === "security" && (
        <>
          <Section title="How your data is protected">
            <ul className="flex list-disc flex-col gap-2 pl-5 text-[0.92rem] text-ink-2">
              <li>The app listens only on this machine (127.0.0.1) and is published to your tailnet with Tailscale Serve over HTTPS. It is not on the public internet.</li>
              <li>Your profile, CV, notes, generated documents, fit assessments and API keys are encrypted with AES-256-GCM before they reach the database.</li>
              <li>Database: <code className="text-[0.85em]">{dataDir()}</code> · encryption key: <code className="text-[0.85em]">{keyFile()}</code>. Both are readable only by your user account. Back up the key separately; without it the data can't be decrypted.</li>
              <li>Your name, email, phone and postcode are never sent to AI providers. Documents get them added locally. OpenAI requests use <code className="text-[0.85em]">store: false</code>.</li>
              <li>Sign-in sessions last 30 days, and passphrase guessing is throttled.</li>
            </ul>
          </Section>
          <Section title="Change passphrase" className="border-t border-line">
            <ActionForm action={changePassphraseAction} className="grid max-w-md gap-4" resetOnSuccess>
              <Field label="Current passphrase" htmlFor="current">
                <Input id="current" name="current" type="password" autoComplete="current-password" required />
              </Field>
              <Field label="New passphrase" htmlFor="next">
                <Input id="next" name="next" type="password" autoComplete="new-password" required />
              </Field>
              <Field label="Confirm new passphrase" htmlFor="confirm">
                <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
              </Field>
              <div>
                <SubmitButton pendingText="Changing…">Change passphrase</SubmitButton>
              </div>
            </ActionForm>
          </Section>
          <Section title="Your data" className="border-t border-line">
            <p className="text-[0.92rem] text-muted">Download everything (decrypted) as JSON, for backup or to move elsewhere.</p>
            <a href="/api/export" className="mt-3 inline-flex text-[0.92rem] font-medium underline">
              Download my data
            </a>
          </Section>
        </>
      )}
    </div>
  );
}

function ExtensionTab() {
  const tokens = listApiTokens();
  return (
    <>
      <Section title="Save jobs from any site" description="A Chrome extension that reads the job advert you're looking at, including on sites that block the link importer (LinkedIn, Indeed and so on), and adds it to your saved jobs.">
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
          The extension only reads a page when you click it. It uses the page&apos;s structured job data where there is any, and otherwise the advert text, read with your extraction model. Your device must be on your tailnet to reach this app.
        </p>
      </Section>

      <Section title="Connect a browser" className="border-t border-line">
        <ExtensionConnect />
      </Section>

      <Section title="Connected browsers" description="Each one has its own code. Every code can add jobs. Only codes with form filling on can also read your contact details and have answers written from your CV. None can read your documents, notes or settings." className="border-t border-line">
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
