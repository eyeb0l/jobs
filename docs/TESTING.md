# Testing

Node 24 and pnpm (pinned in `package.json`). Playwright is pinned to **1.64.1**, which matches Chromium revision 1248 already in `~/.cache/ms-playwright` on squiggle. Don't install a different Playwright version.

```sh
pnpm install
pnpm exec playwright install chromium   # no-op on squiggle (browser already present)
```

## Unit tests, typecheck, build

```sh
pnpm test        # node:test: verification rules, general CV export grounding, form-filling rules, location rules, prescoring, parsing, crypto
pnpm typecheck
pnpm build       # writes .next/ — does not touch the production .next-prod/
```

## Browser tests (headless Chromium)

```sh
E2E_ARTIFACT_DIR=artifacts/e2e pnpm test:e2e
```

- Playwright starts its own `next dev` on `127.0.0.1:3247` (override with `E2E_PORT`) with a fresh `.data/e2e-<port>` directory, `JOBS_AI_PROVIDER=mock` (no API spend), `JOBS_SCHEDULER=off`, and all real keys cleared. It never touches production data.
- Projects: `desktop-chromium` (1440×1000) runs the full flow (`1-flow.spec.ts`: setup → CV → profile → general CV export from the profile (preview, PDF/DOCX/TXT) → add job → assess → tailor CV → PDF/DOCX export → answer a gap and write draft 2 → cover letter → application pipeline → settings → sign-out/in) and the screen pass. `mobile-chromium` (Pixel 7) runs the screen pass (`2-screens.spec.ts`, including the tailored CV page, which also asserts no horizontal overflow).
- `3-extension.spec.ts` (desktop) downloads the extension zip from `/api/extension/download`, unzips it, and loads it into a separate headless persistent context with `channel: "chromium"` (the full Chromium build; the headless shell can't load extensions). Before loading, it patches the manifest with a generated `key` (for a predictable extension ID) and `host_permissions: ["<all_urls>"]`, standing in for the `activeTab` grant a real toolbar click gives. It opens `popup.html?tab=<id>` against fake job sites served with `context.route`, and covers connect, structured data, selection capture, duplicate detection, application-form filling and revocation. Popup and options screenshots are saved as `desktop-chromium-extension-*.png`.
- Form filling uses `tests/e2e/fixtures/application-form.html`, served at the saved advert's `/apply` URL. The test checks that the job is matched and that profile fields, an open question (mock answer) and a right-to-work radio are prepared. Gender, consent, cover letter and "how did you hear" must be left for the user. It unticks one answer, fills, and then asserts the page values. The page's own script must have seen every value through `input`/`change` events, and the form must not have been submitted. It also checks that reopening the popup reuses the prepared answers and that turning form filling off in Settings removes the option. Screenshots: `desktop-chromium-extension-popup-fill.png`, `-popup-review.png`, `-application-filled.png`. Unit coverage of the field matcher, sensitive-field rules, grounding and token scope is in `tests/unit/autofill.test.ts`.
- Selection regressions use `tests/e2e/fixtures/mixed-job-page.html`: the first JSON-LD, document title and visible heading describe Acme's vacancy, while the highlighted advert belongs to Harbour Labs. Tests run the shipped capture script in Chromium (full advert, text-node endpoints, description only, partial heading and partial location), then save a selection with text-node endpoints through the loaded extension without correcting any fields. Extraction uses the deterministic mock, so this verifies capture and persistence rather than real model quality. `extension-browser-health.json` records console, page and network errors in the extension context.
- The desktop project matches only `N-name.spec.ts` file names. The regex is anchored to the file name, because worktree paths such as `t3-…` used to make it pick up `live.spec.ts`.
- One worker. Each test fails on browser console errors, page errors, failed requests or 5xx responses (`browser-health.json` is written per test). The one ignored message is Playwright's own injected script being blocked inside the sandboxed, script-free document preview iframe.
- Screenshots go to `$E2E_ARTIFACT_DIR/screens/`, with traces retained on failure: `pnpm exec playwright show-trace <dir>/trace.zip`. Inspect the PNGs before making visual claims.

To run just the capture regression and the real extension flow on an isolated port (including the first-run setup it needs):

```sh
E2E_PORT=3279 E2E_ARTIFACT_DIR=artifacts/selection-capture pnpm test:e2e --project=desktop-chromium --grep 'first-run setup|selection identity|browser extension:'
```

Playwright starts the server, waits for `/api/health`, and stops its own server after the run. Artifacts for that command go to `artifacts/selection-capture/`, with popup screenshots in its `screens/` subdirectory. The capture-only regression can also run independently with `--grep 'selection identity'`.

### Live sources (opt-in, real network)

Run against a production build. Under a Playwright-managed `next dev`, the first page sometimes reloads in a loop on cold start.

```sh
pnpm build
JOBS_DATA_DIR=.data/e2e-prod-3251 JOBS_AI_PROVIDER=mock JOBS_SCHEDULER=off pnpm exec next start --hostname 127.0.0.1 --port 3251 &
E2E_LIVE=1 E2E_BASE_URL=http://127.0.0.1:3251 E2E_ARTIFACT_DIR=artifacts/e2e-live pnpm test:e2e
# then stop that server (kill its PID only) and rm -rf .data/e2e-prod-3251
```

This fetches from Greenhouse (`monzo` by default; set `E2E_LIVE_GREENHOUSE`), Remotive and Himalayas, and imports a real Greenhouse job link. AI stays mocked. A mock pass is not evidence of live model quality: test real models manually once keys are added.

## Production smoke check

```sh
curl -s https://squiggle.spaniel-delta.ts.net:4850/api/health          # {"ok":true}
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:4850/login   # 403: no Tailscale identity
```
