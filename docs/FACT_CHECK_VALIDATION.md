# Fact-check validation — 15 November 2026

The checkout was compared with freshly fetched `origin/main`, both at
`6be244d7e7310f029c3fb19ca0ef217a2ca3b5ea` (PR #10). The candidate's supplied Drive
CV was read directly. Only the minimum relevant qualification and experience facts
are reproduced in the fixture; contact details are excluded. During deterministic
validation no production Jobs database, application records, stored keys or
provider settings were accessed. The later authorised live evaluation read only
the verifier settings, stored credential and monthly spend, as described below.

## Evidence and cases

The CV says **Law with Criminology LLB, First Class Honours, University of Leicester,
2023–2026**. It identifies **Volunteer, YMCA North Down, May 2023–Present**, preparing
social-media publications, helping with events and handling administrative/general
office work. Its interests mention administrative support on the YMCA Ethnic
Minorities Support project and working towards becoming a qualified immigration
advisor. It does not establish paid YMCA employment, managerial responsibilities,
completed professional accreditation, a precise graduation day/month or a ceremony
date.

The fixture contains 20 claims:

- Six supported examples: completed first-class Leicester degree in 2026, the
  2023–2026 study range, first-class paraphrasing, voluntary administration, event
  support and working towards professional qualification.
- Eleven examples with automatic flags: wrong institution or degree, 2:1 instead
  of First Class Honours, 2025 as the completion year, 2023 wrongly used as a
  graduation/completion year, an invented graduation day, paid/salaried YMCA work,
  leading events and managing staff.
- Three semantic cases reserved for live evaluation: an invented graduation
  month, already being a qualified immigration advisor and having provided
  immigration advice. Canned unsupported verdicts for these cases only prove
  that the application propagates such verdicts correctly.

All 20 pass through each real CV, cover-letter and form-answer generation path
under intercepted provider responses. Supported examples retain no flags;
unsupported AI verdicts become errors and overstated verdicts become warnings.
CV education metadata and the volunteer role title/employer are copied from the
fact base. Form answers do not create stored documents or applications.

## Focused changes

Two gaps were reproduced against the unmodified checker from `HEAD`: it returned
no flags for graduation/completion in 2023 (because the start year was present in
the citation), or for paid/salaried YMCA work (despite the cited volunteer role).

- `sourceMap` now retains structured education fields and role identities
  alongside its unchanged display strings. With one cited qualification, the
  date guard recognises “graduated [from the cited institution] in YEAR” and
  “completed [my/the/a] QUALIFICATION in YEAR”, using the cited qualification's
  exact name or a degree abbreviation. It requires the year directly after that
  phrase; it does not search arbitrary intervening clauses. A year differing from
  the qualification's end year gets an `education_date` error. Duplicate citation
  IDs count once; explicitly negated completion wording is excluded.
- An explicit paid-work or salaried-position assertion gets an `employment_type`
  error only when every citation resolves to one explicitly voluntary role and
  the cited text contains no pay evidence. Mixed roles or other facts require
  semantic attribution by the AI checker. Negated paid-work wording is excluded.
- The shared AI prompt explicitly protects institutions, classifications,
  graduation-date precision, voluntary status, scope of responsibility and
  unfinished professional qualifications. PR #10's London date, August cut-off
  and non-completion overrides remain in place.
- The existing checker-input construction is shared with a free estimate script,
  so its cost calculation uses the same cited-evidence formatting.

These are bounded safeguards, not a general natural-language proof system.
The automatic institution/degree checks use distinctive terms and produce
**warnings**, as do inflated responsibility verbs. Warnings alone do not disable
Mark final. Numeric classification and date errors, the new employment/date
errors and an AI **unsupported** verdict do disable that button until corrected
or confirmed. These controls do not prohibit exports or candidate edits.

## Validation and remaining uncertainty

See `docs/TESTING.md` for reproducible commands. Unit tests use mock AI or an
intercepted OpenAI Responses adapter with a dummy key and zero-token fixtures.
Browser tests use the isolated Playwright database, mock AI and cleared keys.
Those tests make no paid calls or real application submissions. Unit cases also assert
the July/August London-midnight boundary, new-year rollover and source formatting.

Initial local results: **152/152 unit tests**, typecheck, production build and
**31/31 headless Chromium browser tests** passed. The latter includes the real
loaded browser extension, existing desktop/mobile flows and the new document
review regression. The focused browser recipe separately passed **2/2** tests.
The new desktop/mobile screenshots were inspected; all final browser-health
logs reported no errors. The test servers were stopped after the runs.

Local evidence is retained under `artifacts/fact-check-final/` (including
`screens/desktop-chromium-fact-check-{supported,errors,errors-mobile}.png`), with
`artifacts/fact-check-{unit,typecheck,build,e2e-final}.log`. These ignored artifacts
are not intended to be published with a PR.

The authorised live evaluation below establishes whether the configured verifier
accepts these completed first-class award examples and rejects these semantic
counterexamples. Prompt assertions and fixed verdicts alone cannot establish that.
The automatic checks are not exhaustive: lower-case institutional substitutions,
dates expressed in other ways, multi-qualification sentences, temporal negation
and mixed voluntary/paid contexts can need semantic review. An AI check that is
disabled, unavailable or returns supported does not make every unflagged claim
true. The CV parser and writer models' live quality are also outside these tests.

The proposed checker-only evaluation used the same 20 labelled claims
in three citation contexts (CV, cover letter with advert, form answer with advert)
and repeated each context three times: **nine requests / 180 statement judgements**.
Per-case verdicts and explanations distinguish false rejections of true claims
from missed unsupported claims. Application code uses an isolated database, with
no document generation, submission or production mutations.

`pnpm exec tsx scripts/estimate-fact-check.ts` estimates **US$0.4898**, or
**US$0.9795** allowing the client's one retry per request. This assumes the local
default `gpt-6.1-terra` catalogue rates of $1/M input and $5/M output, approximately
3,510–3,548 input tokens/request (3 characters/token plus 1,000 tokens for the
schema/envelope), the checker's full 8,000 output-token ceiling and a 25% margin.
The estimate is not a spending cap or a verified current provider quote; confirm
the chosen model and current rates before authorising a run. It excludes writer
calls, other models and further evaluations. The estimator cannot authorise or
execute a live run.

## Authorised live evaluation

After the candidate explicitly requested the live evaluation, the production
settings revealed the actual verifier route was **Claude Haiku 5.5, medium effort**,
not the repository's GPT-6.1 Terra default used in the earlier estimate. The live
evaluation therefore used the configured Haiku route and its existing credential.
[Anthropic's current standard rates](https://platform.claude.com/docs/en/about-claude/pricing)
were confirmed as $0.10/M input and $0.50/M output for these short prompts. The
revised preflight estimate was **$0.049053**, or **$0.098106 including retries**.

The nine requests all completed successfully on 15 November 2026, with **no retries**:

- **54/54 supported judgements accepted**, including the completed first-class
  Leicester award, study dates, voluntary administration and working towards a
  professional qualification.
- **126/126 incorrect or overstated judgements flagged**, including wrong
  institution, degree/classification and completion dates, paid/salaried YMCA
  claims, inflated responsibility, invented graduation month and professional
  accreditation/advice unsupported by the CV. No incorrect claim was accepted.
- All **108 judgements expected to be unsupported** produced an error flag;
  none were left with only warnings.
- **170/180 exact label matches**. The ten differences were stronger rejections:
  "managed staff" was `unsupported` rather than the fixture's `overstated` in all
  nine requests; "led events" was `unsupported` in the second cover-letter run.
  These are distinctions between two rejection labels, not missed claims or
  false rejections of supported statements. The expected labels were left intact.

Provider-reported usage was **28,940 input tokens + 19,931 output tokens**, including
thinking tokens within output. Cache-read and cache-write usage were zero. At the
confirmed standard rates, this is **US$0.0128595** (about 1.29 US cents), not a
provider invoice reconciliation. The evaluation did not update the production
usage ledger. The historical report exported local totals and provider
observations. The current evaluator also exports selected usage fields for
each request and reports recorded and standard-rate costs separately.

The three flow labels represent **two evidence configurations**. Three CV
runs used the facts alone. The six letter and form-labelled runs added the
same advert. These results do not measure the full form-filling workflow.

The raw verdicts, explanations, prompt, shuffled opaque statement IDs, request IDs
and usage are retained locally in
`artifacts/fact-check-live-2026-11-15/results.json`, with a readable per-case report
in `artifacts/fact-check-live-2026-11-15/report.md`. Reproduction commands are in
`docs/TESTING.md`; live calls always require explicit approval.

This evaluates the **modified worktree checker and its prompt**, using the actual
deployed model/effort settings and the contact-free CV fixture. It does not change
the deployed application. It measures these 20 claims across nine small batches;
other wording, full generated documents, CV parsing, selection answers and other
model settings can behave differently. Human review remains necessary. No real
application records were changed, no applications were submitted and no PR was
published.

## Review follow-up: paid-work aspirations

Review reproduced a false error for "I would welcome a paid role where I can build
on my voluntary administrative experience." The paid-work guard now requires
an explicit past/current assertion, such as "I gained paid employment", "I hold a
paid role" or "My paid employment". It leaves aspirations, future-perfect hopes
and references to the advertised role for semantic review. A paragraph containing
both an aspiration and a false claim of paid YMCA work still receives an error.

The two added regressions cover the automatic guard and the shared checker with a
supported mock verdict. The browser regression now also opens an aspiration-only
cover letter and verifies that no employment error appears and Mark final stays
enabled. Follow-up validation passed **154 unit tests**, typecheck, build and
**31 headless Chromium tests**. No existing tests were removed or weakened.

The nine paid requests above evaluated the pre-review checker (PR head
`b3dd33044bc162fb321e9e648e64f1a197152f80`). This follow-up narrows the automatic
guard without changing the model prompt or the 20 live-evaluation claims. The
recorded live results were not rerun or relabelled; the follow-up makes no new
paid calls.

## Review follow-up: completion clauses and mixed employment evidence

Both later review examples failed before their fixes:

- “I completed my LLB after enrolling in 2023.” was incorrectly treated as
  graduation in 2023. The date guard now uses the direct phrase forms documented
  above, with literal qualification/institution matching, rather than crossing
  into an enrolment or other subordinate clause. Ambiguous temporal wording is
  left for the AI checker.
- “I held a paid role at Acme alongside voluntary work at YMCA.” was incorrectly
  treated as paid volunteering despite a cited Acme salary of £20,000 per annum.
  The automatic guard now requires citations to identify one explicitly voluntary
  role; it no longer combines unrelated roles into a payment-status conflict.
  **The additional Acme role and salary are synthetic regression data, not the
  candidate's employment history.**

This deliberately narrows automatic checking to unambiguous cases. It does not
attempt to establish a paid role's status from every possible combination of
facts; mixed evidence remains subject to the shared semantic check. The original
false completion-year and paid-YMCA examples still produce their expected errors,
and no existing assertion was removed or weakened. New shared-checker regressions
verify that supported mock verdicts for these two valid examples retain no errors.
The document-review browser test also checks both examples, salary citation
display and an enabled Mark final button at desktop and phone widths. The model
prompt is unchanged and no additional paid calls were made.

Final local validation of these refinements passed **157 unit tests**, typecheck,
build and **31 headless Chromium tests**, with all 32 browser-health logs clean.
The desktop and phone context screenshots were inspected.
