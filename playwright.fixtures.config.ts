import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const desktop = config.projects?.find(project => project.name === "desktop-chromium");
if (!desktop || process.env.E2E_BASE_URL) {
  throw new Error("Standalone fixtures cannot use a live, no-keys or external server.");
}

export default defineConfig({
  ...config,
  outputDir: process.env.E2E_ARTIFACT_DIR || "artifacts/fixtures",
  webServer: undefined,
  use: { ...config.use, baseURL: undefined },
  projects: [{ ...desktop, testMatch: /[\\/](2-health|3-extension)\.spec\.ts$/, grep: /@standalone\b/ }],
});
