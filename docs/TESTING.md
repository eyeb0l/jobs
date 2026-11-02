# Testing

Node 24 and pnpm (pinned in `package.json`). Playwright is pinned to **1.64.1**, which matches Chromium revision 1248 already in `~/.cache/ms-playwright` on squiggle. Don't install a different Playwright version.

```sh
pnpm install
pnpm exec playwright install chromium   # no-op on squiggle (browser already present)
```

## Unit tests, typecheck, build

```sh
pnpm test        # node:test: verification rules, location rules, prescoring, parsing, crypto
pnpm typecheck
pnpm build       # writes .next/ — does not touch the production .next-prod/
```

## Browser tests (headless Chromium)

```sh
E2E_ARTIFACT_DIR=artifacts/e2e pnpm test:e2e
```

- Playwright starts its own `next dev` on `127.0.0.1:3247` (override with `E2E_PORT`) with a fresh `.data/e2e-<port>` directory, `JOBS_AI_PROVIDER=mock` (no API spend), `JOBS_SCHEDULER=off`, and all real keys cleared. It never touches production data.
- Projects: `desktop-chromium` (1440×1000) runs the full flow (`1-flow.spec.ts`: setup → CV → profile → add job → assess → tailor CV → PDF/DOCX export → answer a gap and write draft 2 → cover letter → application pipeline → settings → sign-out/in) and the screen pass. `mobile-chromium` (Pixel 7) runs the screen pass (`2-screens.spec.ts`, including the tailored CV page, which also asserts no horizontal overflow).
- One worker. Each test fails on browser console errors, page errors, failed requests or 5xx responses (`browser-health.json` is written per test). The one ignored message is Playwright's own injected script being blocked inside the sandboxed, script-free document preview iframe.
- Screenshots go to `$E2E_ARTIFACT_DIR/screens/`, with traces retained on failure: `pnpm exec playwright show-trace <dir>/trace.zip`. Inspect the PNGs before making visual claims.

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
