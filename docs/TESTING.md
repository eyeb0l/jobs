# Testing

Node 24 and pnpm (pinned in `package.json`). Playwright is pinned to **1.64.1**, which matches Chromium revision 1248 already in `~/.cache/ms-playwright` on squiggle. Don't install a different Playwright version.

```sh
pnpm install
PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install chromium   # retain browsers used by other releases
```

## Unit tests, typecheck, build

```sh
pnpm test        # node:test: verification rules, general CV export grounding, form-filling rules, quick screening, location and relocation rules, prescoring, parsing, crypto
pnpm typecheck
pnpm build       # writes .next/ — does not touch the production .next-prod/
```

## Sharing squiggle

Several agents share 6 cores and 14 GB of RAM. When too many suites overlap, tests time out and get run again, which adds more load.

- **Run the smallest check that covers the change.** Use the focused recipes below while working. CI runs the full suite on every pull request, so run it locally only to debug a CI failure or when the change affects the whole app.
- **Build once per change.** Run `pnpm build`, then set `E2E_BUILT=1` for each browser run. The built app needs about a third of the CPU and memory of `next dev`.
- **Check the load before starting a full suite.** Run `uptime` and `free -h`. If the load is above 6, wait or run it under `nice -n 10`.
- **Keep checkouts, builds and logs out of `/tmp`.** It is held in RAM, has a quota and is shared, so a full one makes builds fail with "Disk quota exceeded". Use `/var/tmp`, which is on disk, and point temporary files there too:

  ```sh
  export TMPDIR=$(mktemp -d /var/tmp/jobs-XXXXXX)   # delete it when you finish
  ```

- **Compare with `main` once.** If a test also fails there in the same conditions, find the cause before repeating it. More runs only measure how often it fails. Share one `main` checkout between agents instead of building one each.
- **Check one screen without running the desktop suite.** `pnpm test:screens` runs first-run setup once, then the main screens on both devices. The tailored CV needs draft 2 from the full flow, so use `pnpm test:e2e` for that screen. Keep dependencies enabled so the isolated app has a profile. With a matching build, check just the Jobs page on a phone with

  ```sh
  E2E_BUILT=1 E2E_PORT=3281 E2E_ARTIFACT_DIR=artifacts/screens pnpm test:screens --project=mobile-chromium --grep 'screen: jobs$'
  ```

## Browser tests (headless Chromium)

```sh
E2E_ARTIFACT_DIR=artifacts/e2e pnpm test:e2e
```

- By default Playwright runs `next build`, then tests the built app. This needs about a third of the CPU and memory of `next dev`. Set `E2E_BUILT=1` to reuse the build already in `.next/`, which must match the code under test. Build once and set it for repeated or parallel runs in one checkout, because a second build would replace files the first server is using.
- `E2E_DEV=1` tests `next dev` instead. Use it for warnings React reports only in development, such as missing keys. CI does this for first-run setup and the main screens. `JOBS_DEV_CACHE=off` stops isolated servers sharing Turbopack development caches.
- Playwright starts its own server on `127.0.0.1:3247` (override with `E2E_PORT`) with a fresh `.data/e2e-<port>` directory, `JOBS_AI_PROVIDER=mock` (no API spend), `JOBS_SCHEDULER=off`, and all real keys cleared. It never touches production data.
- Projects: `desktop-chromium` (1440×1000) runs the full flow (`1-flow.spec.ts`: setup → CV → profile → general CV export from the profile (preview, PDF/DOCX/TXT) → add job → assess → tailor CV → PDF/DOCX export → answer a gap and write draft 2 → cover letter → application pipeline → settings → sign-out/in) and the screen pass. `mobile-chromium` (Pixel 7) runs the screen pass (`2-screens.spec.ts`, including the tailored CV page, which also asserts no horizontal overflow).
- Each context starts signed out. Call `login(page)` before navigating to your own URL or using `page.request`. It reuses just the session cookie from a real sign-in in the same worker on the managed app. Use `signIn(page)` to exercise the form, land on the overview or sign out without invalidating another test's session.
- `3-extension.spec.ts` (desktop) downloads the extension zip from `/api/extension/download`, unzips it, and loads it into a separate headless persistent context with `channel: "chromium"` (the full Chromium build; the headless shell can't load extensions). Before loading, it patches the manifest with a generated `key` (for a predictable extension ID) and `host_permissions: ["<all_urls>"]`, standing in for the `activeTab` grant a real toolbar click gives. It opens `popup.html?tab=<id>` against fake job sites served with `context.route`, and covers connect, structured data, selection capture, duplicate detection, application-form filling and revocation. Popup and options screenshots are saved as `desktop-chromium-extension-*.png`.
- Form filling uses `tests/e2e/fixtures/application-form.html`, served at the saved advert's `/apply` URL. The test checks that the job is matched and that profile fields, an open question (mock answer) and a right-to-work radio are prepared. Gender, consent, cover letter and "how did you hear" must be left for the user. It unticks one answer, fills, and then asserts the page values. The page's own script must have seen every value through `input`/`change` events, and the form must not have been submitted. It also checks that reopening the popup reuses the prepared answers and that turning form filling off in Settings removes the option. Screenshots: `desktop-chromium-extension-popup-fill.png`, `-popup-review.png`, `-application-filled.png`. Unit coverage of the field matcher, sensitive-field rules, grounding and token scope is in `tests/unit/autofill.test.ts`.
- Selection regressions use `tests/e2e/fixtures/mixed-job-page.html`: the first JSON-LD, document title and visible heading describe Acme's vacancy, while the highlighted advert belongs to Harbour Labs. Tests run the shipped capture script in Chromium (full advert, text-node endpoints, description only, partial heading and partial location), then save a selection with text-node endpoints through the loaded extension without correcting any fields. Extraction uses the deterministic mock, so this verifies capture and persistence rather than real model quality. `extension-browser-health.json` records console, page and network errors in the extension context.
- The desktop project matches only `N-name.spec.ts` file names. The regex is anchored to the file name, because worktree paths such as `t3-…` used to make it pick up `live.spec.ts`.
- App and extension contexts observe every tab. The app reports console errors, page errors, failed requests and 5xx responses to the test’s `browser-health.json`. The sandboxed document preview blocks Playwright’s own injected script, so the observer ignores that message.
- Expected Chromium cancellations are logged separately. These include superseded navigations, downloads, prefetches and Next.js component streams after a successful response starts. A reported abort of an ordinary fetch fails the test. Both observers also flag writes that never received response headers by teardown, even when Chromium omits the failure event on navigation. Pending reads alone do not fail a test. Assert the outcome of every action in the UI or saved records. Run `pnpm test:fixtures tests/e2e/2-health.spec.ts` to check the observer across tabs and redirects.
- Screenshots go to `$E2E_ARTIFACT_DIR/screens/`, with traces retained on failure: `pnpm exec playwright show-trace <dir>/trace.zip`. Traces hold the actions, page snapshots, console and network log, but not the screencast. To record that too, add `--trace retain-on-failure`. Inspect the PNGs before making visual claims.

For the five standalone health and capture checks, use `pnpm test:fixtures`. Its default output directory is `artifacts/fixtures` so it leaves the main suite’s traces alone. Set a distinct `E2E_ARTIFACT_DIR` for each concurrent fixture run. These checks run Chromium against intercepted pages and temporary loopback servers. They need no Next.js build, app server, credentials or database. Only tag a test `@standalone` if it runs without the app. The normal desktop suite still runs all five.

To run just the capture regression and the real extension flow on an isolated port (including the first-run setup it needs):

```sh
E2E_PORT=3279 E2E_ARTIFACT_DIR=artifacts/selection-capture pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|selection identity|browser extension:'
```

Playwright starts the server, waits for `/api/health`, and stops its own server after the run. Artifacts for that command go to `artifacts/selection-capture/`, with popup screenshots in its `screens/` subdirectory. The capture-only regression can also run independently with `pnpm test:fixtures --grep 'selection identity'`.

Check saved selections in the visible **The advert** region. The collapsed CV evidence panel and edit form can contain copies of the same text.

### NIJobs and NIJobFinder auto-apply (no spend)

Check advert instructions against the absent, optional and required letter fields with `node --import tsx --test tests/unit/{advert-documents,advert-scope,advert-context,advert-access,application-tasks}.test.ts`. When adding a rule, pair it with a similar advert that needs a different decision. Try both orders of conflicting instructions and check that folding bullets into spaces leaves the result unchanged. Check the writing hint separately from the files allowed on the form.

Run `pnpm eval:adverts` to compare a restriction with its closest ordinary counterpart. Add `--joins` to simulate boards that lose an intervening sentence break. The variants reuse the same synthetic examples. They are development checks and cannot estimate accuracy on new adverts. The command runs each version’s `chooseDocuments` against the three letter fields in the [document table](ARCHITECTURE.md#direct-applications). It fails on a missed restriction, a missed drafting block, a wrong document policy or an unsafe form choice. It counts unnecessary pauses separately for adverts and forms. Use `--misses` to inspect the examples and see which form choices differed.

To compare with the shipped parser, export the relevant sources from a trusted local commit into a fresh directory. For example, the following runs both parsers on identical inputs.

```sh
mkdir -p artifacts
reference=$(mktemp -d artifacts/advert-reference-XXXXXX)
git archive edee1d7 src/lib/matching src/lib/text.ts src/lib/places.ts extension/advert.js | tar -x -C "$reference"
pnpm eval:adverts --baseline "$reference/src/lib/matching/documents.ts" --joins
```

For an independent test, freeze both implementations and the reference decisions before scoring. Keep ambiguous examples separate. Check for newly allowed actions on every form type, even when overall accuracy rises. Record any disagreement with a label without changing it.

The December 2026 comparison with `edee1d7` illustrates why these checks are separate. Unnecessary pauses fell from 1,476 to 48 on the 2,810 eligible development variants. On four independently written synthetic sets, missed application holds fell from 19 to 10 out of 288, but unnecessary holds only fell from 273 to 268 out of 459. The two public samples gave 43 then 41 correct document decisions out of 105. Only three public descriptions had a non-default policy. These last six samples were local evaluations, outside the command above. They do not establish accuracy on live forms.

Use the managed loopback server and a free port. The first-run test sets up the isolated profile. The extension ZIP comes from the local app.

```sh
node --conditions=react-server --import tsx --test tests/unit/{advert-documents,advert-scope,advert-context,advert-access,advert-notices,application-tasks,auto-apply,bulk-apply,capture,preparation}.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3689 E2E_ARTIFACT_DIR=artifacts/nijobs pnpm test:e2e --workers=1 --project=desktop-chromium --grep 'first-run setup|8-advert-|NIJobs auto-apply|NIJobFinder auto-apply|cross-board duplicate review|a clipped advert|an older extension capture|a stale job editor|bulk apply:'
```

Check the job and pack warnings in `artifacts/nijobs/screens` and the browser health files. The tests cover replacing a clipped advert, confirming an older capture, keeping an unsaved draft across a page refresh, preventing stale edits from overwriting a new instruction, following highlighted instructions, holding restricted drafts, stale application forms, a change during ZIP rendering and both sites’ final document checks. Run the full mock suite for changes spanning capture, drafting and submission.

For just the duplicate review after the build, leave auto-apply off and run

```sh
E2E_BUILT=1 E2E_PORT=43349 E2E_ARTIFACT_DIR=artifacts/duplicate-review pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|cross-board duplicate review'
```

The test captures two synthetic adverts through the local API, tracks one as Preparing, and follows the other’s review link. It checks the warning at 1440 and 390 pixels and saves screenshots under `artifacts/duplicate-review/screens/`. No job board is opened. The unit suite above covers changed advert details, distinct vacancies, records outside the capture window, lost receipts and a tracker change immediately before the submit grant.

The isolated unit tests and Playwright-managed mock server set `JOBS_AUTO_APPLY_FIXTURE=1` to exercise the send path with synthetic documents. Leave it unset elsewhere. Normal mock servers allow check mode only. Unit tests use DOCX and text exports so they run without a browser installed. The Chromium suite checks actual PDF generation and uploads for both the CV and letter. The browser tests reject external app URLs, load the extension in a temporary Chromium profile and intercept each job site. Chromium also blocks DNS for the tested board and the simulated external application site. No live account, employer or AI provider is involved.

`8-auto-apply.spec.ts` checks the actual extension alarm, settings and stop controls, a preselected CV with a three-dot removal menu, PDF and DOCX fields, a required letter, optional omission, receipt handling and the application tracker. Negative cases include changed adverts, an immediate Apply button, profile deletion, unrelated menus, wrong identities, extra questions, modified files, external destinations and a missing receipt. Playwright normally emulates focus in every tab. The fixture disables that emulation after each NIJobs navigation so Chromium can test taking over the background tab, leaving it open and explicitly retrying. These fixtures model the interaction and do not establish that the current signed-in site matches the selectors.

Board capture, native application and Smart Apply tests include instructions outside the saved description. When testing a page step directly, run `advertNotices` from `extension/advert.js` in the same isolated document first. Include that module in isolated URL import tests too. Check each new notice in both capture and import, with nested inline markup, a line break and an ordinary form label as a control. The browser tests also change field names and accessible help after filling and check that an older app or extension cannot claim a job.

`8-advert-notices.spec.ts` covers help outside the description, shadow roots and conflicting letter fields. `8-advert-changes.spec.ts` changes the page between edits, chooser clicks and file handoffs. Test both an ordinary form and a late restriction. Check which input and change events the page actually received before the stop. Include a focus change during a queued edit. For a full-page board capture, send both the current `ADVERT_CHECKS` value and the boolean `incomplete` from the capture. Omit either in a separate test and check that the new job needs review.

The first check keeps the new tab in the loading state for one extra poll. The worker must see it finish loading before navigating to the advert. The test restores the native tab methods at that first navigation.

The numeric partner-link regression captures a `/job/<id>?cid=…` URL, checks the same vacancy by its longer URL and verifies that the worker opens the clean advert. Simulated public and signed-in pages both show a footer login link. The public page has a registration menu, while the signed-in page has a profile menu. A conflicting listing number in a canonical link or structured data must stop inspection. The packaged script compares escaped, doubly escaped and mixed HTML with the importer's text and rejects edits to each. A worker tab can already have loaded when Playwright reports it, so the fixture restores real focus on discovery and on subsequent page loads.

The Smart Apply fixture in `tests/e2e/fixtures/nijobs.ts` models the observed signed-in page and uses entirely synthetic contact details, adverts and application identifiers. Opening the page can autosave an incomplete application, so check mode must leave both advert buttons untouched. Automatic mode covers **Continue application** and **Apply**, a UUID-based application page, a CV-only application, another with two profile-backed questions and a requested letter, **Delete → Yes, delete**, separate CV and supporting-file actions sharing a hidden picker, and the **Application sent!** page. Only a matching receipt can add a tracker entry. The observer records the simulated requests and action order.

The Smart Apply safety test exercises the packaged extension without a token. It checks file sizes, the opt-in for deletion, the link back to the advert, foreign and negated questions, conflicting answers, unrelated menus, changed confirmations, tab takeover and wrong receipts. It also changes the allowed file types before deletion and the answers, phone number and both file cards after upload. Run it independently with the same command and `--grep 'first-run setup|Smart Apply validates'`.

`9-nijobfinder.spec.ts` runs the packaged worker against a synthetic guest form with a CV widget that hides the picker once a file is selected. It checks site opt-in, tracked and rejected links, the save warning, zero writes or drafts in check mode, a native multipart POST with a PDF and plain-text message, untouched sharing and marketing controls and the matching success banner. A generic status message or a navigation that interrupts the click must leave the attempt unconfirmed.

The consent tests add declarations inside and beside the form and change the terms link while keeping its original destination on another link. Each variant must stop both before drafting and immediately before submission. Other cases cover changed adverts, saved data, modified uploads and sign-in or interactive challenges. The unit suite also covers revoking access while a draft is ready. Use `--grep 'first-run setup|NIJobFinder auto-apply'` to run the guest flow alone. A simulated receipt cannot prove how the live site will respond.

Inspect `artifacts/nijobs/screens/desktop-chromium-{auto-apply,finder}-*.png`, including the narrow dark views, the NIJobFinder test's `mobile-sites.png` and the per-test `browser-health.json` and `extension-browser-health.json`. The full suite also covers the settings tab on Pixel 7. For live read-only checks use [Check forms only](../extension/README.md#auto-apply) on a saved, assessed listing. This stops on the advert for Smart Apply. Saving or reassessing a real advert may itself use AI credit.

### Duplicate listings (no spend)

The unit tests cover link identity for each board, text and snippet matching, references, sparse listings, the 60-day window, protected records, competing tabs and stale or damaged dismissals. They also check the query plans of the link lookups. Run them with the auto-apply tests, which share the matching rules.

```sh
node --conditions=react-server --import tsx --test tests/unit/dedupe.test.ts tests/unit/auto-apply.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3511 E2E_ARTIFACT_DIR=artifacts/dedupe pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|dedupe:|cross-board duplicate review|browser extension:'
```

`7-dedupe.spec.ts` seeds synthetic listings in the managed test database and removes them afterwards. It dismisses single and extra copies, undoes both, opens the second page of the review, tracks or dismisses the other copy in another tab, and pastes an advert that is already stored. Inspect `artifacts/dedupe/screens/desktop-chromium-duplicate*.png`, taken at 1440 and 390 pixels in light and dark, and each test’s `browser-health.json`.

### Bulk apply (no spend)

```sh
node --conditions=react-server --import tsx --test tests/unit/bulk-apply.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3513 E2E_ARTIFACT_DIR=artifacts/bulk-apply pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|bulk apply'
```

The unit tests cover limits, concurrency, partial failure, budget and key errors from the writer or a separate fact-check model, a fact-check key that is missing at launch or removed part-way, restarts, retries, shared jobs, reused CVs, recruiter calls, flagged or outdated downloads, automatic applications and the submitted copy, including earlier submissions that mustn't be replaced. Provider calls are intercepted, and ZIPs are checked with Word files so no browser is needed. `tests/fixtures/unzip.ts` reads archives back and verifies their checksums.

The free review covers selection across pages and filters, removing an expired vacancy and detecting a CV deleted in another tab. Unit cases cover stale jobs, changed settings, review expiry and replay, reuse without a key, document revisions with equal timestamps, missing receipts on reimport and upgrading a version 13 pack with both completed and queued items. The no-keys run below also checks the live estimate for a new CV without launching a paid job.

`7-bulk-apply.spec.ts` checks selection against the row link, Save, Dismiss and Undo, then launches a batch, downloads one PDF and both ZIPs, marks a job as applied, checks that old links to a flagged CV are refused, fixes it and retries a failure. The deleted-CV test cancels a retry from a reuse-only pack, checks that no writing started and confirms a new review on a phone. Inspect both `bulk-retry` screenshots. The phone test also covers a recruiter call, an earlier submission and an uncertain automatic application. Mock CVs finish almost instantly, so its fixture holds an entry in progress to prove the page updates without reloading. Inspect `artifacts/bulk-apply/screens/` and the `*-selected*.png` files in the phone test's own folder. Those show the visible screen, because a full-page capture misplaces fixed bars.

### Search, editing and mobile usability (no spend)

Use a free port and the matching isolated data directory. The first-run test supplies the profile used by the editor checks. The focused suite runs at desktop, 393px and 320px widths in headless Chromium, including a dark-mode check.

```sh
node --conditions=react-server --import tsx --test --test-concurrency=2 tests/unit/{job-browsing,assessment-batch,adaptive,followups,preparation,fetch-health,fast-mode}.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3766 E2E_ARTIFACT_DIR=artifacts/usability pnpm test:e2e --project=desktop-chromium --workers=1 --grep 'first-run setup|usability:|a clipped advert|closing soon and saved searches|bulk assessments:|compare jobs:|follow-ups:|tracker status:|tracker details:|fetch health:|AI spend:|fact-check:|browser extension:'
```

Playwright starts the built app on loopback, waits for the health endpoint and stops it afterwards. It clears only the test directory for the selected port. The browsing fixture requires the managed test database and mock AI. It seeds 201 matching jobs to test the last page, filter restoration and Undo, and a document with a warning to test review and editing. The checks also cover confirmation, tracker links, form errors, budget validation, clipboard failure, delayed editor scripts and two tabs editing the same CV or document.

The title filter test hides a stored job from **To review**, checks that a saved match stays put, follows the hidden count back to the profile and clears the list. Inspect `titles-{profile,jobs}-{1440,390}.png` in its output directory.

The deadline fixture exercises UK dates, advert excerpts, the saved shortlist, return navigation, saved searches, local match counts, renaming, optional filter replacement, a conflicting edit in a second tab and removal. The comparison test selects four jobs with two previous mock assessments. It checks that an edited advert hides stale advice, switches columns on a phone, checks the 320px selection bar and verifies that opening a job and returning to results uses no additional AI credits. It also reopens comparisons after one or more vacancies have disappeared. Both calendar tests check unauthenticated access, download a real `.ics` file and inspect which records and fields are present. The assessment test confirms that preview and cancellation cost nothing and only the selected vacancy receives a score. The tracker tests cover a stale second tab, a delayed save and follow-up undo. AI spend, its previous 12 months and fetch history use synthetic ledger and feed records. They must never query a provider or job board.

The tracker tests hold a save response while you edit another field and verify that a second tab still conflicts. They also edit a suggested CV elsewhere before a note refresh and check that an unseen version cannot be recorded.

Inspect the 1440px and 390px captures for saved searches, the shortlist, comparison, the assessment review, follow-ups, spending and fetch status. Also inspect the 320px comparison selection bar. Use the viewport PNGs inside the individual test folders for fixed controls. A full-page shot can place the mobile navigation in the middle of the image.

Inspect `artifacts/usability/screens/` for narrow dark job results, the mobile security page, warning review, document preview and the extension. Check each test’s `browser-health.json` and inspect the trace and screenshot on failure. For the full suite, including the Pixel 7 project, use the same command without `--project` or `--grep` and its pattern.

Use the same build to check the first-run experience when no provider is available. This separate Pixel 7 run clears all keys, skips the mock provider and uses a fresh local database. It exercises manual CV entry, saving a pasted advert and tracking a job as Preparing without recording an application date. It opens the free CV review, checks that a missing key blocks new writing and verifies that a connected browser cannot enable automatic submissions without the required models. It then saves a placeholder writer key, checks the separate fact-checker requirement and inspects the estimated cost with fact-checking off. The test cancels the review without launching a batch or sending the placeholder. It refuses an external server or live-source mode.

```sh
E2E_NO_KEYS=1 E2E_BUILT=1 E2E_PORT=3767 E2E_ARTIFACT_DIR=artifacts/no-keys pnpm test:e2e
```

### Shared CV, cover-letter and form-answer fact-checking (no spend)

The contact-free fixture in `tests/fixtures/cv-grounding.ts` uses the candidate's
actual Leicester LLB and YMCA voluntary experience. It is separate from the
synthetic Queen's University Belfast qualification in the original regression.
`docs/FACT_CHECK_VALIDATION.md` records what these checks establish and their limits.

```sh
node --conditions=react-server --import tsx --test tests/unit/cv-grounding.test.ts tests/unit/fact-check-paths.test.ts
E2E_PORT=3319 E2E_ARTIFACT_DIR=artifacts/fact-check-focused pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|fact-check:'
pnpm exec tsx scripts/estimate-fact-check.ts  # estimate only; no database, keys or network
```

The browser command starts and stops its own server, waits for `/api/health`,
uses only `.data/e2e-3319` with mock AI and cleared keys, and runs Chromium with
one worker. Its fixture refuses other data directories, temporarily installs the
contact-free CV in that test database and restores the preceding test profile/CV
in `finally`. It never points at production. It checks the supported first-class
award in the rendered CV, errors for graduation in the study start year and paid
YMCA employment, the disabled **Mark final** button, citation expansion and saving
corrected wording. It exercises desktop and phone widths. Screenshots are
`artifacts/fact-check-focused/screens/desktop-chromium-fact-check-{supported,errors,errors-mobile}.png`;
browser-health logs and failure traces use the standard recipe above.
It also verifies that a cover-letter aspiration for a paid role, citing voluntary
experience, has no automatic employment error and keeps **Mark final** enabled;
its screenshot is `desktop-chromium-fact-check-aspiration.png` in the same directory.
The same regression verifies a completed degree with an enrolment-year clause
and a paragraph combining salaried Acme work with YMCA volunteering. The Acme role
and salary are explicitly synthetic data in `syntheticMixedEmploymentCv` and are
never added to the actual candidate fixture or production records. It expands the
salary citation and checks Mark final at desktop and phone widths; screenshots
are `desktop-chromium-fact-check-context{,-mobile}.png`.

The provider-adapter unit tests intercept every `fetch` and return fixed writer
outputs and checker verdicts. They exercise all three real generation paths,
including persistence and form-answer flags, without contacting a provider.
These canned verdicts prove propagation, not model judgement. Automatic checks
also run independently, including with the built-in all-supported mock checker.
The estimator reports the proposed checker-only evaluation cost from the repository
model catalogue; it cannot run an evaluation or spend money.

To evaluate the configured verifier after explicit approval for paid calls:

```sh
# Free preflight: only reads verifier settings, credential presence and monthly spend.
node --conditions=react-server --import tsx scripts/eval-fact-check.ts --from ~/.local/share/jobs --key ~/.config/jobs/master.key --out artifacts/fact-check-live-NEW
# Paid: run only after reviewing the estimate; choose a fresh artifact directory.
node --conditions=react-server --import tsx scripts/eval-fact-check.ts --from ~/.local/share/jobs --key ~/.config/jobs/master.key --out artifacts/fact-check-live-NEW --live
```

The evaluator reads the chosen database through a read-only SQLite connection. SQLite may manage the usual sidecar files. Only a live run reads the existing key. The verifier records usage in a private temporary database and leaves the original usage ledger unchanged. The estimate includes retries. Mock mode, missing credentials, an existing output directory, insufficient remaining budget or an estimate above US$1 prevent a live run.

Nine calls check 20 contact-free statements each. Three use the CV facts alone. The three letter and three form-labelled runs add the same advert. The evaluator shuffles statements, sends opaque IDs without expected answers and never calls a writer or submits an application.

Keep `results.json` private. Compare the temporary ledger charges with the standard-rate calculation from provider-reported tokens. A reply that fails SDK parsing can still cost money. Check `missingUsage` for successful HTTP responses without usable token counts. The totals exclude any such missing usage. Only unique valid verdicts for the requested IDs enter the accuracy totals. Check `complete`, missing answers, duplicates and invalid verdicts before interpreting them. Run `node --conditions=react-server --import tsx --test tests/unit/eval-fact-check-cli.test.ts` for isolated checks with intercepted provider responses and synthetic credentials.

### Fast mode (no spend)

```sh
node --conditions=react-server --import tsx --test tests/unit/fast-mode.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3514 E2E_ARTIFACT_DIR=artifacts/fast-mode pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|fast mode'
```

The unit tests answer every `fetch` locally. They check the exact OpenAI and Anthropic parameters and beta headers, the explicit standard tier when fast mode is off, the cost and label for each served tier or speed (including fast when nobody asked for it), the saved default against per-run overrides, rejected settings, the `ai_usage` migration, and that saving a document can't change its fast mode label. They run the real server actions, with only `next/cache`, `next/headers` and `next/navigation` stubbed through `registerHooks`. The auto-apply suite checks that background drafts ask for standard speed.

In mock mode a run still records whether fast mode was chosen, at zero cost. `7-fast-mode.spec.ts` uses this to cover the settings toggle for each kind of model, repeated saves without a reload, switching to an unsupported model and back after a save or a rejected save, the per-run toggle on the job and revision forms, the document header and the spend table. It restores the default models and deletes its job afterwards. Inspect `artifacts/fast-mode/screens/desktop-chromium-fast-mode-*.png`, which include 390px and dark views, and each test's `browser-health.json`. None of this measures real speed or shows that an account has fast mode access.

### Screening calls and interview preparation

Use the pinned install above and an available worktree-local port.

```sh
node --conditions=react-server --import tsx --test tests/unit/preparation.test.ts
JOBS_DATA_DIR=.data/build JOBS_SCHEDULER=off JOBS_AI_PROVIDER=mock pnpm build
E2E_BUILT=1 E2E_PORT=3387 E2E_ARTIFACT_DIR=artifacts/preparation-focused pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|conversation preparation:|application defaults:'
```

`E2E_BUILT=1` lets Playwright start and stop the built app with mock AI and fresh data in `.data/e2e-3387`, including on machines where the development server repeatedly reloads. The test checks the suggested CV, cover letter and recruitment agency, saves the suggested CV with a pasted letter and employer override, and verifies an explicit document removal after reload. It also changes stage from the board, refreshes after correspondence, and prepares an unsolicited recruiter call at phone width. The expanded application form is captured at desktop and phone widths in the same screenshots directory. The desktop interview and phone recruiter screenshots are in `artifacts/preparation-focused/screens/`. Each test writes its browser health log to the artifact directory.

### Northern Ireland vacancy sources

Run the isolated parser and fetch tests, then check opt-in, persistence, source filters and layout in Chromium. The JobApplyNI fixture refuses a thirteenth request with HTTP 403. Check that scheduled fetches count searches and adverts together and resume deferred adverts on the next run. Use free ports and the managed mock server.

```sh
node --conditions=react-server --import tsx --test tests/unit/ni-sources.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=43951 E2E_ARTIFACT_DIR=artifacts/ni pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|NI sources:'
```

For a read-only live check, run the following after the build. This sends the test term `officer` to JobApplyNI and reads the public Civil Service and HSCNI vacancy pages. AI stays mocked. Inspect the counts in Recent fetches, the test’s `ni-1440.png`, `ni-390.png`, `ni-live.png` and `browser-health.json` under `artifacts/ni-live/`. The number of open vacancies varies. The test checks the original JobApplyNI link when there are new matches, without opening an application.

```sh
E2E_BUILT=1 E2E_PORT=43952 E2E_NI_LIVE=1 E2E_ARTIFACT_DIR=artifacts/ni-live pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|NI sources:'
```

### Relocation (no spend)

```sh
node --conditions=react-server --import tsx --test tests/unit/relocation.test.ts tests/unit/location.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=3512 E2E_ARTIFACT_DIR=artifacts/relocation pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|relocat'
```

The unit tests intercept every request, so Adzuna, Reed and the AI providers are never contacted. They cover place matching and namesakes, remote jobs limited to a country, advert wording about help with relocating, search limits, overlapping searches, Reed detail limits, partial failures, the location filter, prompt contents, cover-letter citations and their stored evidence, and which form questions are answered or left. The browser test sets preferences on the profile, checks the searched places in Settings, filters `/jobs`, and writes a cover letter that cites the preferences, can be marked final and keeps its evidence after the profile changes. Its fixture requires the managed test database and mock AI, and it removes its jobs and preferences afterwards. Inspect `artifacts/relocation/screens/desktop-chromium-relocation-{profile,profile-local,sources,jobs,jobs-filtered,job,letter}{,-mobile}.png` (1440 and 390 pixels) and `browser-health.json`.

### Live sources (opt-in, real network)

Run against a production build. Under a Playwright-managed `next dev`, the first page sometimes reloads in a loop on cold start.

```sh
pnpm build
JOBS_DATA_DIR=.data/e2e-prod-3251 JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm exec next start --hostname 127.0.0.1 --port 3251 &
E2E_LIVE=1 E2E_BASE_URL=http://127.0.0.1:3251 E2E_ARTIFACT_DIR=artifacts/e2e-live pnpm test:e2e
# then stop that server (kill its PID only) and rm -rf .data/e2e-prod-3251
```

This fetches from Greenhouse (`monzo` by default; set `E2E_LIVE_GREENHOUSE`), Remotive and Himalayas, and imports a real Greenhouse job link. AI stays mocked. A mock pass is not evidence of live model quality: test real models manually once keys are added.

## Quick-screen evaluation (opt-in, real API spend)

### Reviewing skipped vacancies in the app

Jobs → **Review skipped vacancies** (`/jobs/skipped`) uses stored keyword scores below the current keyword gate as a proxy for historical skips; historical gate settings were not recorded. It includes fetched jobs still marked new, within the stored location filter, with no assessment or application. Jobs discarded before storage cannot be recovered. Past closing dates are excluded unless explicitly included; unknown dates never establish availability.

Choose 1–25 jobs, optionally search title/employer/location, then **Estimate batch cost**. This makes no AI calls. Review the exact jobs and uncached USD estimate (complete prompts and questions, 3 characters/token, per-request overhead and a 25% margin), then tick confirmation and submit. Estimates expire after 15 minutes, are single-use, and are rejected if jobs, CV, preferences or relevant settings change before confirmation. Once confirmed, every request uses the validated CV, preferences and advert snapshots, even if another tab saves edits while screening runs. Prices use the app's configured Decisions rate, not a live provider quote; the estimate is not a spending cap. The remaining monthly budget is checked before starting; the existing AI client checks it again before each serial call and records actual usage. An individual call can cross the monthly limit.

Results persist on the existing encrypted screen records. Batch history retains job IDs, estimate and completion counts; no duplicate assessment engine is introduced. The promising view uses the current screen threshold and blocker cutoff; **All batch jobs, failures and flags** includes lower scores and unsuccessful attempts. Original links, stored advert text, location, dates and eligibility warnings are available alongside links to the existing job detail and manual assessment flow. Screening neither verifies qualifications nor checks live availability. It never applies, creates application records, or enables automatic screening. Jobs confirmed through this workflow are excluded from later automatic screening/assessment, including failed or interrupted attempts; a new estimate can explicitly retry an unscreened job. Startup marks unfinished batches interrupted without retrying paid calls.

Focused no-spend regression (reuse the pinned install above):

```sh
node --conditions=react-server --import tsx --test tests/unit/backlog.test.ts
E2E_PORT=3293 E2E_ARTIFACT_DIR=artifacts/backlog pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|skipped vacancies:'
```

Playwright starts and stops its own server on `127.0.0.1:3293`, waits for `/api/health`, clears only `.data/e2e-3293`, uses mock AI with no real keys, and seeds synthetic adverts only into that worktree's isolated directory. The focused test checks auth, free estimates, consent, bounded selection, persistence, saving and original adverts; it also interacts with the result page at desktop and phone widths and checks overflow. Unit tests cover stale/replayed/overlapping confirmations, price/budget checks, partial failures, interruption and exclusion from automatic assessment; provider-response tests intercept `fetch` and never contact OpenAI. Screenshots: `artifacts/backlog/screens/desktop-chromium-backlog-{estimate,results,job-detail,results-mobile}.png`; browser errors and failure traces use the standard artifact recipe above. These fixtures verify workflow behaviour, not real model quality or vacancy suitability.

### Offline comparison script

`scripts/eval-screening.ts` checks whether the Decisions quick screen would pick the right jobs to assess. It screens every job with a full AI assessment, every saved, applied or dismissed job and a sample of the unassessed backlog (`--backlog`, default 100). It then reports:

- agreement with the full assessment: rank correlation, and AUC for finding jobs rated 50+;
- a threshold table against that reference, next to today's keyword gate;
- how many of the jobs you applied to each threshold would still send for assessment;
- hard-blocker flags;
- your own triage labels, once there are at least 5 dismissed jobs;
- backlog jobs the screen would newly send for assessment;
- the biggest disagreements.

The reference is the assessment model's judgement, not yours. Assessed jobs mostly passed the keyword gate first, so the prescore comparison on them is biased; the backlog section covers the jobs that gate skipped.

```sh
pnpm eval:screening --from ~/.local/share/jobs --key ~/.config/jobs/master.key --dry-run   # token/cost estimate, no calls
pnpm eval:screening --from ~/.local/share/jobs --key ~/.config/jobs/master.key --limit 300
```

- It snapshots `jobs.db` with `VACUUM INTO` (read-only connection) into a private temp directory, runs everything against the copy and deletes it on exit. The source directory is never written. The key file is only read, and the script refuses to start if it is missing, so it can never create one.
- Real runs call `/v1/decisions` with the OpenAI key saved in that data directory (or `OPENAI_API_KEY`) and respect its monthly budget. The spend is printed but isn't added to the app's own ledger.
- For a no-spend check of the script itself, point `--from` at a dev or e2e data directory with `JOBS_AI_PROVIDER=mock`.
- The dry-run estimate leaves out the questions and runs about a quarter low: the first real run on production estimated 189k tokens and used 242k (≈ $0.024 for 189 jobs).

## CI (GitHub Actions)

`.github/workflows/ci.yml` runs on every pull request. It doesn't repeat the run after a merge, because `main` only accepts branches that are up to date with it, so the merged code is identical to what the pull request tested. If you turn off **Require branches to be up to date before merging**, add the `push` trigger for `main` back. To check `main` by hand, use `gh workflow run ci.yml --ref main`. It has two jobs:

- **Typecheck, unit tests, build**: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- **Browser tests (headless Chromium)**: `pnpm exec playwright install --with-deps chromium`, then `pnpm test:e2e`, which builds the app and runs the full suite, then a short `E2E_DEV=1` pass over first-run setup and the main screens. This uses the same mock-AI, no-key setup as locally. Artifacts are uploaded only when it fails (`e2e-artifacts`, kept 7 days).

Both are required status checks on `main`, enforced for admins too, so merge through a pull request once they pass. Neither job uses secrets or spends API credits. Third-party actions are pinned to commit SHAs; bump the SHA and its version comment together.

## Release checks

Run `node --import tsx --test tests/unit/deploy.test.ts` for simulated build failures, interruptions and rollback. The test uses a temporary home and stubs the service manager and HTTP requests. Run `pnpm exec node --conditions=react-server --import tsx ops/check-pdf.ts` to verify PDF export with the installed browser. Neither command deploys the app.

## Production smoke check

```sh
curl -s https://squiggle.spaniel-delta.ts.net:4850/api/health          # {"ok":true,"release":"build-…"}
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:4850/login   # 403: no Tailscale identity
```

## CV discovery

Use the pinned installation above. Choose a free port and an isolated artifact directory. Reuse the build if it already matches the checkout.

```sh
node --conditions=react-server --import tsx --test --test-concurrency=2 tests/unit/{cv-discovery,adaptive,heuristic,job-browsing,ni-sources,relocation,backlog,fast-mode,cv-grounding,master-cv,screen,location}.test.ts
JOBS_DATA_DIR=.data/build JOBS_KEY_FILE= JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm build
E2E_BUILT=1 E2E_PORT=43969 E2E_ARTIFACT_DIR=artifacts/cv-final pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|add a job, assess|CV discovery|transferable skills|semantic matching|adaptive fit|NI sources:|relocat|skipped vacancies:'
```

The CV tests intercept board requests and cover ordered approvals, edits, broad feeds with no queries, scheduled fetching, filtering, ranking before pagination and application feedback. Playwright uses the managed mock server and synthetic adverts. It checks the unfamiliar role ranks first, inspects the evidence, saves and reverses the source setting, and verifies the selected terms. Inspect `cv-{results,evidence,sources}-{1440,390}.png` and `browser-health.json` under the CV test’s output directory. The transferable skills test generates mock phrases, checks approval, independent board selection and revocation, then compares the CV bullet with the highlighted advert. Inspect `cv-transfer-{review,evidence}-{1440,390}.png` and its browser health report. Unit tests also intercept a synthetic provider response to check stale CV handling and budget checks. This verifies the workflow without measuring live model quality, spending credits or contacting job boards.

Semantic matching tests use the real local embedding weights installed by pnpm, with synthetic CVs, intercepted board requests and mock paid assessments. They cover paraphrase evidence, cache separation, minimum pay, title-free pagination, resuming deferred JobApplyNI details, duplicate suppression and automatic selection. Inspect `semantic-{sources,evidence,assessment}-{1440,390}.png` and `browser-health.json` in the semantic matching test output. Regression cases withdraw board permissions during a fetch, intercept errors echoing synthetic credentials, turn off automatic AI checks while a board is responding and exhaust the JobApplyNI detail allowance with rejected adverts. The local matching threshold and the detailed assessment score are different scales.

## Adaptive fit

Run `node --conditions=react-server --import tsx --test tests/unit/adaptive.test.ts` for history, weighting, sample thresholds and ranking before pagination.
For the browser regression use the pinned install above and run:

```sh
E2E_PORT=3461 E2E_ARTIFACT_DIR=artifacts/adaptive pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|adaptive fit'
```

Playwright starts and stops the app with isolated synthetic records. The test switches sorts, inspects the evidence at desktop and phone widths, and records contact through the application tracker. Screenshots are in `artifacts/adaptive/screens/` and browser health logs are in the test output.
