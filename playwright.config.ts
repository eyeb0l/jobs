import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3247);
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${port}`;
const dataDir = `.data/e2e-${port}`;
const noKeys = process.env.E2E_NO_KEYS === "1";
// The development server compiles every route on demand and needs several times the CPU and memory of a built app.
const dev = process.env.E2E_DEV === "1";
const build = !dev && process.env.E2E_BUILT !== "1";
if (noKeys && (process.env.E2E_BASE_URL || process.env.E2E_LIVE)) {
  throw new Error("The no-keys check requires the Playwright-managed local server.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: 0,
  outputDir: process.env.E2E_ARTIFACT_DIR || "test-results",
  reporter: [["list"]],
  use: {
    baseURL,
    // Every test is recorded in case it fails. Leave out the screencast, which is a fifth of a run's CPU.
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: true },
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: noKeys
    ? [{ name: "no-keys", testMatch: /no-keys\.spec\.ts$/, use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" } }]
    : process.env.E2E_LIVE
    ? [{ name: "live", testMatch: /live\.spec\.ts$/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } }]
    : [
    { name: "desktop-chromium", testMatch: /(^|[\\/])\d-[^\\/]*\.spec\.ts$/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    {
      name: "mobile-chromium",
      testMatch: /screens\.spec\.ts/,
      dependencies: ["desktop-chromium"],
      use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // Fresh local data, no scheduling or real credentials. Simulate AI except when testing missing keys.
        command: `${build ? "pnpm exec next build && " : ""}rm -rf ${dataDir} && pnpm exec next ${dev ? "dev" : "start"} --hostname 127.0.0.1 --port ${port}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        // Show why a build failed. The time limit includes a cold build on a busy machine.
        stdout: build ? "pipe" : "ignore",
        timeout: build ? 300_000 : 120_000,
        env: {
          JOBS_DEV_CACHE: "off",
          // Never rebuild the running service's directory.
          JOBS_DIST_DIR: "",
          JOBS_DATA_DIR: dataDir,
          JOBS_KEY_FILE: "",
          JOBS_AI_PROVIDER: noKeys ? "" : "mock",
          // Only the managed, isolated suite may exercise the send path with synthetic documents.
          JOBS_AUTO_APPLY_FIXTURE: noKeys || process.env.E2E_LIVE ? "" : "1",
          JOBS_SCHEDULER: "off",
          JOBS_TAILSCALE_USERS: "",
          OPENAI_API_KEY: "",
          ANTHROPIC_API_KEY: "",
          ADZUNA_APP_KEY: "",
          REED_API_KEY: "",
        },
      },
});
