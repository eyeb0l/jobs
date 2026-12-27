# Jobs — agent notes

Personal job-search app (Next.js 16 + node:sqlite), UK/Northern Ireland focus. Read `node_modules/next/dist/docs/` before using Next.js APIs (v16: `proxy.ts`, async params).

- Testing recipe (install, unit, headless Playwright, artifacts, live-source run, CI): **docs/TESTING.md**. `main` is protected: changes land through PRs with green CI.
- Production service, Tailscale route, data/key locations, deploy: **docs/HOSTING.md** (`pnpm release`)
- Browser extension: `extension/` (plain MV3 JS, no build). App side: `src/lib/capture.ts`, `src/lib/api-tokens.ts`, `src/app/api/extension/*`. Bump `manifest.json` `version` when changing it.
- Design: **docs/ARCHITECTURE.md** (security model, how "never invent" is enforced)
- Several agents share this machine. Before running full suites, copying checkouts or comparing with `main`, read **Sharing squiggle** in docs/TESTING.md.

Rules:
- Never point dev/tests at `~/.local/share/jobs` (production). `pnpm dev` defaults to `.data/dev`; e2e uses `.data/e2e-<port>`.
- Never overwrite or delete `~/.config/jobs/master.key`.
- AI calls go through `src/lib/ai/client.ts` (`generateStructured`, or `decide` for OpenAI Decisions probabilities/scores) with a `mock` for tests. Don't spend API credits in automated tests. `decide` returns no text, so never use it for anything written or that must cite facts.
- Generated documents must stay grounded: model output cites fact ids; metadata comes from the fact base; keep `cv/verify.ts` checks passing.
