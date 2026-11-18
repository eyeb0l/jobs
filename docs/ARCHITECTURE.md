# Architecture

Next.js 16 (App Router, Server Actions) + React 19 + Tailwind 4, TypeScript, and Node 24's built-in `node:sqlite`. It is a single process: the UI, server actions, background scheduler and exports all run in one `next start` server.

```
src/
  app/            pages (app)/…, auth pages, server actions, API routes (export, health)
  components/     UI primitives, CV editor, document review editor
  lib/
    db.ts         SQLite + migrations           crypto.ts   AES-256-GCM, scrypt
    auth.ts       passphrase + sessions         settings.ts typed config + encrypted secrets
    profile.ts    profile + CV fact base        jobs.ts / applications.ts / documents.ts
    location.ts   NI/ROI/UK/remote rules        matching/   heuristic prescore, optional Decisions screen, AI assessment
    sources/      Adzuna, Reed, Greenhouse, Lever, Ashby, Remotive, Himalayas, fetch orchestrator
    ai/           model catalogue, provider-neutral structured calls, prompts
    cv/           CV parsing, tailoring/cover letters, verification, HTML/PDF/DOCX rendering
    import.ts     add-a-job from URL (ATS APIs → JSON-LD → AI extraction), SSRF-guarded
    capture.ts    add-a-job from a page captured by the browser extension
    autofill.ts   application-form answers for the extension (profile by code, open questions grounded)
    api-tokens.ts per-browser extension tokens          job-url.ts  canonical advert URLs (dedupe)
    scheduler.ts  periodic fetch (instrumentation.ts)
extension/        Chrome MV3 extension (plain JS, no build step), served zipped at /api/extension/download
```

## Security model

- Loopback-only listener (`127.0.0.1:4850`), published with Tailscale Serve (HTTPS, tailnet only, no Funnel).
- `proxy.ts` requires the `Tailscale-User-Login` header to match `JOBS_TAILSCALE_USERS`, so tagged devices and other tailnet users are rejected. The header can only be forged by processes on squiggle itself.
- App passphrase (scrypt) → 30-day HttpOnly, Secure, SameSite=Lax session cookie stored as a SHA-256 hash. Login is throttled. Every page, action and route re-validates the session.
- Field-level AES-256-GCM, with the field/record name bound as associated data. This covers the profile, CV (text, file and structure), notes, documents, fit assessments and API keys. The key lives in `~/.config/jobs/master.key`, outside the data directory. Job listings themselves are public data and stored in plain text.
- Contact details (name, email, phone, postcode) are never sent to AI providers. Documents get them locally. OpenAI Responses calls use `store: false`. The Decisions endpoint (`/v1/decisions`, used for the optional quick screen) has no `store` option, but OpenAI's data controls list it as keeping no application state, with the same 30-day abuse-monitoring logs and no training use.
- Untrusted text (adverts, pages, CVs) is fenced and labelled as data in prompts. Models have no tools.
- URL import blocks private, loopback and tailnet addresses (including through redirects) and caps response size.
- **Browser extension.** Each connected browser has its own token (`jobs_ext_…`, shown once, stored as a SHA-256 hash, revocable in Settings). Tokens work only on `/api/extension/status`, `/api/extension/capture` and `/api/extension/autofill`, which `proxy.ts` exempts from the cookie check. The Tailscale identity check still applies, and the route handlers require the bearer token. Every token can add a job and say whether a URL is already saved. Only a token with **form filling** on (`api_tokens.autofill`, ticked by default when creating a code, off for codes made before it existed, switchable per browser in Settings) can call `/api/extension/autofill`. That returns your contact details and answers written from your CV for the form fields the extension sends. It also lists your saved jobs' titles so you can pick one. No token can read documents, notes or settings. CORS is offered only to `chrome-extension://` origins, and no cookie is involved, so web pages can't use these endpoints. The extension has `activeTab` + `scripting` + `storage` only. It reads a page only when you click it, and asks for host access to the app's own origin when you connect. If you decline, requests fall back to CORS. Captured page content is untrusted and goes through the same fenced extraction prompt as pasted adverts. Request bodies are capped at 2 MB (512 KB for form descriptions).
- **Form filling** (`autofill.ts`). The extension sends each field's label, type, attributes and options, never what's typed in it. Fields your profile answers (name, email, phone, town, postcode, country, links, right to work, sponsorship, driving licence, relocation, notice period, current role) are filled by code, so contact details still never reach a model. Equal-opportunities and monitoring questions, date and place of birth, convictions, salary, identity numbers, other people's details, right to work outside the UK (the profile only records the UK) and consent boxes are never filled. Open questions go to the `form_answer` task with the fact base, preferences (no contact details), goals and the advert. Form labels are fenced as untrusted page text. Answers must cite fact ids and go through `verifyStatements` (deterministic checks plus the AI fact-check). Answers with errors, or ones longer than the field allows, start unticked. You review and edit everything in the popup. Only ticked fields are filled, and the extension never submits the form. Nothing is stored server-side. The popup keeps prepared answers in `chrome.storage.session` for that tab.

## How "never invent" is enforced

1. **Fact base.** The CV is parsed into stable-id facts (roles, bullets, skills, education, extra facts). Parsed items whose wording isn't found in the uploaded file are flagged for review.
2. **Citations.** The model returns statements with `sourceIds`. Role titles, employers, dates, education and certifications are copied from the fact base by code, never by the model. Skills can only be picked by id.
3. **Deterministic checks** (`cv/verify.ts`): uncited or unknown citations and numbers not in the cited facts are errors. Distinctive terms missing from the fact base, especially ones lifted from the advert, are warnings. So are stronger verbs than the source (led/managed/owned…).
4. **AI fact-check** (separate task/model): it labels each statement supported, overstated or unsupported.
5. **Application forms.** Answers to open form questions follow the same rules: cited fact ids, the deterministic checks and the AI fact-check, with flags shown in the extension before anything is filled. A question the facts can't answer comes back as "needs you" instead of a guess.
6. **Gaps and answers.** The tailoring model lists advert asks the fact base doesn't evidence (`gaps`). On the document page you can answer them ("Do you meet something the CV doesn't show?"). Answers are stored on the next draft as `clarifications` with their own ids. They are added to the fact base for that job only, so the writer cites them and the checks above verify them like any other fact. Each draft keeps the earlier answers, and cover letters for the same job use them too. Ticking "Also add to my CV's additional facts" copies an answer into the profile's fact base under the same id, so other jobs can use it and it isn't repeated in prompts. This only happens after the draft is written. A new skill is only added if you named it in the answer it cites.
7. **General CV export** (`cv/master.ts`, Profile → Export CV, `/api/profile/cv`): no model involved. Every line is a fact quoted under its own id, so it can't say anything the fact base doesn't. Additional facts and the postcode are left out. Nothing is stored; it is rebuilt from the saved profile on each request.
8. **Human review.** Flags are shown inline. You can edit (marked "edited by you"), restore your original wording, or confirm a statement is accurate. "Mark final" is disabled while errors remain.

## Conversation preparation

Moving a job to Screening or Interviewing from the job or Applications board assembles a briefing with the configured preparation model. A recruiter call can also start in Screening with an agency name and optional message, without a vacancy or an application date. The contact type determines whether the briefing focuses on the employer’s role or the recruiter’s search remit.

The prompt uses the saved listing, profile preferences, CV facts, application notes and explicitly recorded submitted copies. Selecting a document freezes that version. Externally written documents can be recorded by pasting their wording. Known contact details are stripped from the prompt, and document headers stay local. The model selects CV fact IDs for experience examples; the app displays their source wording and takes salary and availability directly from the records.

Submitted copies and briefing results are sealed per job. A briefing is reused for the same stage, contact type and source content. Changes to the sources are flagged on the job page. Refreshing uses current records, and model or budget failures leave the stage saved with a retry control.

## Matching

`prescore` (keywords) only rewards positive overlap (title similarity and your skills mentioned) and never penalises long requirement lists. It ranks jobs and gates which ones get an AI assessment (budget-capped per fetch). The AI rubric treats requirements as a wishlist and reserves `hardBlockers` for legal or licensing prerequisites.

**Quick screen (optional, off by default; `matching/screen.ts`).** With Settings → "Screen every new job first with OpenAI Decisions" on and an OpenAI key saved, each fetch screens up to `ai.screen.maxPerRun` new jobs with `decide()` (`ai/client.ts`). That calls `/v1/decisions` with `gpt-6-luna` (about $0.10 per million input tokens; output isn't charged). It asks two typed questions against the same preferences and fact base the assessment sees: a `score` over the five fit bands, which are described with the same wishlist rubric, and a hard-blocker `predicate`. The screen score is the probability-weighted midpoint of the bands, so it sits on the same 0–100 scale as the fit score. Auto-assessment then takes screened jobs at or above `ai.screen.minScore` whose hard-blocker probability is below 0.8, best first. Jobs whose screen failed fall back to the prescore threshold. The endpoint returns probabilities only, with no reasons and no citations, so it is never used for anything written or anything that must be grounded. The full assessment still explains every fit. Screen results are sealed like assessments (`job.screen:<id>`). `pnpm eval:screening` checks how well the screen separates saved or applied jobs from dismissed ones (see TESTING.md).

## Data model (SQLite)

`auth`, `sessions`, `settings` (config JSON + sealed secrets), `profile`, `cv`, `jobs` (listing + triage + screen + match), `applications` + `application_events`, `documents` (sealed content incl. verification), `fetch_runs`, `ai_usage` (spend ledger and monthly budget).

## Roadmap hooks (auto-apply)

The pieces auto-apply will need are already separate:

- `applications.method` records how an application was made.
- Documents are per-job and versioned, with "final" status as the approval gate.
- `jobs.apply_url` is kept separately from the listing URL.
- Model routing is per task, so an "apply agent" task can be added with its own model and budget.
