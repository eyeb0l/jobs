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
    sources/      JobApplyNI, NICS, HSCNI, Adzuna, Reed, Greenhouse, Lever, Ashby, Remotive, Himalayas, fetch orchestrator
    ai/           model catalogue, provider-neutral structured calls, prompts
    cv/           CV parsing, tailoring/cover letters, verification, HTML/PDF/DOCX rendering
    import.ts     add-a-job from URL (ATS APIs → JSON-LD → AI extraction), SSRF-guarded
    capture.ts    add-a-job from a page captured by the browser extension
    auto-apply/   NIJobs and NIJobFinder eligibility, attempt history, documents and submission grants
    autofill.ts   application-form answers for the extension (profile by code, open questions grounded)
    api-tokens.ts per-browser extension tokens          job-url.ts  canonical advert URLs, board and advert number
    dedupe.ts     shared rules for "is this the same vacancy?"    duplicate-review.ts  groups, best copy, safe dismissal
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
- **Browser extension.** Each connected browser has its own token (`jobs_ext_…`, shown once, stored as a SHA-256 hash, revocable in Settings). Tokens work only on `/api/extension/status`, `/api/extension/capture`, `/api/extension/autofill` and `/api/extension/auto-apply`, which `proxy.ts` exempts from the cookie check. The Tailscale identity check still applies, and the route handlers require the bearer token. Every token can add a job and say whether a URL is already saved. Only a token with **form filling** on (`api_tokens.autofill`, ticked by default when creating a code, off for codes made before it existed, switchable per browser in Settings) can call `/api/extension/autofill`. That returns your contact details and answers written from your CV for the form fields the extension sends. It also lists your saved jobs' titles so you can pick one. Automatic submissions require a separate opt-in for one form-filling connection. That connection can collect only the newly prepared documents for its active attempt. It cannot browse arbitrary documents, notes or settings. CORS is offered only to `chrome-extension://` origins, and no cookie is involved, so web pages can't use these endpoints. Manual actions use `activeTab`, `scripting` and `storage`. Background checks use `alarms` and a separate, optional host grant for each site. The extension asks for access to the app’s own origin when you connect. If you decline, requests fall back to CORS. Captured page content is untrusted and goes through the same fenced extraction prompt as pasted adverts. Request bodies are capped at 2 MB (512 KB for form descriptions).
- **Form filling** (`autofill.ts`). The extension sends each field's label, type, attributes and options, never what's typed in it. Fields your profile answers (name, email, phone, town, postcode, country, links, right to work, sponsorship, driving licence, relocation, notice period, current role) are filled by code, so contact details still never reach a model. Equal-opportunities and monitoring questions, date and place of birth, convictions, salary, identity numbers, other people's details, right to work outside the UK (the profile only records the UK) and consent boxes are never filled. Open questions go to the `form_answer` task with the fact base, preferences (no contact details), goals and the advert. Form labels are fenced as untrusted page text. Answers must cite fact ids and go through `verifyStatements` (deterministic checks plus the AI fact-check). Answers with errors, or ones longer than the field allows, start unticked. You review and edit everything in the popup. The popup fills only ticked fields and never submits the form. Nothing is stored server-side. The popup keeps prepared answers in `chrome.storage.session` for that tab.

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

## Duplicate listings

`dedupe.ts` compares two listings for fetching, capture, the duplicate review and auto-apply. `compareListings` returns one of three answers:

- **duplicate**: importing returns the stored job unchanged and doesn't add a copy. This needs definite evidence, because the import is discarded.
- **possible**: both are stored and shown for review.
- **distinct**: both are stored and nothing is shown.

**Links.** `jobListing` (`job-url.ts`) reads the board and advert number from LinkedIn, Indeed, Greenhouse, Lever, Ashby, Reed, Adzuna, JobApplyNI, HSCNI, NICS, NIJobs and NIJobFinder links, including application pages and embedded Greenhouse and Ashby forms. Hosts are matched exactly. The same advert on a known board is a duplicate, whether a listing is that advert or applies through it. Any other shared link, such as a careers page, proves nothing. This identity never authorises navigation: auto-apply still uses the stricter `directListing`, and a rejected NIJobFinder link keeps its query.

Each job stores `linkKey` of its advert and application links in the indexed `url_identity` and `apply_identity` columns, so lookups never scan the table. `insertJob` and `updateJobDetails` maintain them. Changing `linkKey` or `fingerprintOf` needs a migration that recalculates the stored values.

**Details.** Without a shared advert, the employer and role must match, with compatible places, contracts, hours and contract lengths. Then:

- Different labelled references mean distinct vacancies. Equal ones mean a duplicate at any age.
- Matching text means a duplicate if the listings were added within 60 days, or a possible one after that. At least 12 three-word sequences must match and cover 70% of the longer text. A truncated snippet needs 40, covering 80% of it, so that an employer's standard paragraph isn't enough.
- Two full adverts with little in common are distinct.
- Anything else within 60 days is only possible. That includes empty descriptions and snippets with no words in common.

HSCNI, NICS and JobApplyNI posts with different numbers on the same board are always distinct. On other boards, different numbers are possible duplicates at most, unless a reference matches. Copies on NIJobs and NIJobFinder with different headings are kept for review, because auto-apply checks them against each other.

Pasted adverts without a link go through the same check. Recruiter introductions with no advert don't.

**Review.** `/jobs/duplicates` groups the copies in your lists, and a job's page shows its own. Every copy in a group must match every other. The suggested copy is the first to win on: tracked or possibly sent, drafted documents, full advert, assessed fit, score, saved, most details, added first. Dismissing and undoing are all-or-nothing transactions. Both stop if a job has changed, has an application or may have been sent. Every dismissed job must also leave a matching copy that isn't dismissed, so two tabs can't dismiss both. Tracking a dismissed copy doesn't restore it, so it doesn't count and is never the suggested one. Nothing is merged or deleted.

## Data model (SQLite)

`auth`, `sessions`, `settings` (config JSON + sealed secrets), `profile`, `cv`, `jobs` (listing + triage + screen + match), `applications` + `application_events`, `auto_apply_attempts`, `submitted_documents`, `documents` (sealed content incl. verification), `fetch_runs`, `ai_usage` (spend ledger and monthly budget).

## Direct applications

**Authorisation.** Auto-apply is off by default. The authenticated settings page selects one form-filling connection, one or both sites, a strict fit threshold, a shared daily limit and a mode. Sending requires explicit confirmation. Saving changes the rule revision, cancels unfinished work before the submit grant and invalidates stale settings tabs. Revoking the connection or disabling form filling switches the rule off. The extension needs local opt-in and optional host access for each site. The queue intersects those sites with the saved rule. Older rules and workers default to NIJobs only. Jobs never holds job board passwords or session cookies. The selected bearer token is sensitive. Anyone with it could impersonate that browser, report a form or receipt and retrieve an eligible packet while automatic mode is enabled.

**Selection.** `eligibility.ts` considers untracked saved adverts, highest full fit score first. The default requires a score above 80. A quick screen, keyword score or adaptive rank cannot qualify. `jobs.match_basis` binds a full assessment to the original advert URL, text, preferences and CV facts. Older scores need reassessment. Exclusions include closed or incomplete adverts, external destinations, skipped-vacancy review records, hard blockers, location or keyword exclusions, existing final documents and applications for the same site and listing number. NIJobs keeps its existing numeric keys. NIJobFinder uses `nijobfinder:<id>` so its numbers cannot collide with NIJobs history.

**Possible duplicates.** Auto-apply uses the rules in [Duplicate listings](#duplicate-listings) but needs stronger evidence. It checks retained vacancies in Applications (including preparation) and attempts in `sending`, `unknown` or `sent`, regardless of age, source or selected sites. A saved copy or a dry check alone gives no evidence of submission. Only one attempt can run at a time. The queue rechecks the history before each sensitive step, including the final grant, so a new tracker entry can stop work already in progress.

The employer, role, places, hours and contract types must be compatible as above. Improving the shared rules can add a hold but never remove one, because `auto-apply/duplicates.ts` also accepts any match from its original comparison of employers, headings and text. That one keeps accents, which decides where a word ends: only it treats “CaféNI” and “Café NI” as the same. When both adverts give a labelled reference, it must match. Otherwise the text must pass the same overlap test. Missing or merely similar text never holds an application, and neither a shared link nor the 60-day limit is considered. The saved listing links to the possible match for manual review. Jobs neither merges the records nor infers an application. Changing the URL on a job with a possible submission also blocks a new attempt. After deletion only the original listing key remains available for duplicate checks.

**Browser.** A Manifest V3 worker checks one job per two-minute alarm while Chrome is running. It opens its own inactive tab and injects only in the top frame. The advert must match the listing number, employer, title and normalised advert text. The numeric URL and longer named URL identify the same vacancy on each board. The canonical link and structured advert URL must agree with the listing number.

**NIJobFinder.** The guest form must be on the direct advert, with **Apply now** pointing to `#application-form`. It must submit to the same listing at `/job/<id>` using multipart POST. The worker matches the visible wording, standard terms and four unchecked opt-ins. It fills first name, surname and email, attaches a verified CV up to 1 MB and uses the plain-text cover letter for the required message. It rechecks the file object and visible filename, form, choices and contact details after site handlers and immediately before the single **Send application** click. It leaves site checks to the page. An interactive challenge cannot be completed automatically. Confirmation requires an acknowledged click followed by the **You have successfully applied for this job** success banner on the matching listing.

**NIJobs.** A native form may be on the advert or at an explicit same-site form link. It needs a single listing-bound NIJobs POST destination, identifiable contact details and a CV uploader or replaceable attachment.

**Smart Apply.** On a signed-in advert marked for direct applications, the worker recognises the NIJobs navigation control labelled **Continue application** or **Apply** with an arrow. It rejects ambiguous buttons. Opening this page may save a draft, so check mode records **Form not opened** and spends no document budget. Automatic mode revalidates the rule and the advert before the single navigation. The signed-in application URL uses a UUID. The worker checks the referring advert, the job link back to the same listing, employer and title. Subsequent actions use the same Chrome document and matching UUID. The new confirmation page must retain that UUID and show **Application sent!** and a matching **Applied** job summary.

**Additional questions.** Up to two unambiguous Yes/No prompts in the additional questions section can use the profile's UK work eligibility, visa sponsorship and full driving licence choices. The extension sends only the recognised keys to Jobs. Unknown or negated questions, missing facts, declarations, conflicting selections and controls without a readable checked state require review. The extension verifies the pre-filled contact fields and the selected answers again before submission.

**Documents.** Only a supported inspection in automatic mode starts the shared tailoring, letter and verification tasks. Each draft set started counts towards the daily limit, including held drafts. Days use Europe/London time. The usual monthly AI budget applies to each call and a single call may cross that budget. Missing or duplicated verdicts, errors and flags block automatic hand-off. The extension can resume a ready packet after a delay, but only one worker may begin editing.

If the browser loses access to a site, the next poll for another active site holds the inaccessible ready draft for review and lets the queue continue. A one-off check of a single site preserves ready work on any other site the browser can still access.

On Smart Apply the worker exports and checks the file types and sizes before changing the page. Deleting the attached CV needs a separate setting, off by default. The worker checks the file menu, its exact confirmation prompt and current authorisation before choosing **Yes, delete**. Only the verified CV control may select a CV. A requested letter goes in **Supporting files** after the CV upload completes. Both must have fresh matching upload cards and the form must be ready. A native form instead uses the original file selection or a fresh attachment ID with the expected filename. NIJobs may receive answers or files before the final click. A failed replacement may leave the form without a CV.

**Recovery.** `auto_apply_attempts` serialises claims in SQLite. Each step checks the owner, rule revision, current job and evidence. The single submit grant freezes encrypted copies of the exact drafts. Only a positive receipt or explicit manual confirmation records an application, with its site-specific method, date, timeline, reminder and pinned copies. Manual tracker edits take precedence. Interruptions before the grant require review. A lost grant response, timeout or missing receipt is uncertain and cannot be requeued. Deleting a job clears the pending copies and retains the listing key for confirmed or uncertain submissions, preventing another automatic attempt after re-import.

The browser tests use synthetic pages with DNS blocked. Live forms may have different markup. Unsupported forms stay in review. See [Testing](TESTING.md#nijobs-and-nijobfinder-auto-apply-no-spend) and the [extension guide](../extension/README.md#auto-apply).
