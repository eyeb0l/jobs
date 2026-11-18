import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3247);
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${port}`;
const dataDir = `.data/e2e-${port}`;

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
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: process.env.E2E_LIVE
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
        // Fresh, isolated data directory; simulated AI; no scheduler; no real keys.
        command: `rm -rf ${dataDir} && pnpm exec next ${process.env.E2E_BUILT === "1" ? "start" : "dev"} --hostname 127.0.0.1 --port ${port}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          JOBS_DATA_DIR: dataDir,
          JOBS_KEY_FILE: "",
          JOBS_AI_PROVIDER: "mock",
          JOBS_SCHEDULER: "off",
          JOBS_TAILSCALE_USERS: "",
          OPENAI_API_KEY: "",
          ANTHROPIC_API_KEY: "",
          ADZUNA_APP_KEY: "",
          REED_API_KEY: "",
        },
      },
});
