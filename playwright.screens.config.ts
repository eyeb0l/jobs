import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const desktop = config.projects?.find(project => project.name === "desktop-chromium");
if (!desktop || process.env.E2E_BASE_URL) {
  throw new Error("Screen checks need the Playwright-managed mock app.");
}

// Playwright runs dependency projects in full, even when --grep selects one screen.
// Seed just the profile once. The tailored CV also needs draft 2 from the full flow.
export default defineConfig({
  ...config,
  projects: [
    { ...desktop, name: "setup", testMatch: /[\\/]1-flow\.spec\.ts$/, grep: /first-run setup/ },
    ...config.projects!.map(project => ({
      ...project,
      dependencies: ["setup"],
      testMatch: /[\\/]2-screens\.spec\.ts$/,
      grepInvert: /screen: tailored-cv/,
    })),
  ],
});
