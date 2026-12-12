import { expect, login, shot, test } from "./helpers";

// Visual pass over every main screen (runs on desktop and mobile).
for (const [name, path, heading] of [
  ["overview", "/", /Good (morning|afternoon|evening)/],
  ["jobs", "/jobs?view=all", "Jobs"],
  ["skipped-jobs", "/jobs/skipped", "Review skipped vacancies"],
  ["add-job", "/jobs/new", "Add a job"],
  ["applications", "/applications", "Applications"],
  ["profile", "/profile?tab=preferences", "Profile"],
  ["profile-cv", "/profile?tab=cv", "Profile"],
  ["profile-details", "/profile?tab=details", "Profile"],
  ["profile-export", "/profile?tab=export", "Profile"],
  ["settings", "/settings", "Settings"],
  ["settings-sources", "/settings?tab=sources", "Settings"],
  ["settings-security", "/settings?tab=security", "Settings"],
  ["settings-extension", "/settings?tab=extension", "Settings"],
  ["settings-auto-apply", "/settings?tab=auto-apply", "Settings"],
] as const) {
  test(`screen: ${name}`, async ({ page }, info) => {
    await login(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    // No horizontal overflow on any viewport.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await shot(page, `screen-${name}`, info.project.name);
  });
}

// The tailored CV from the flow test, including the "tell the writer" form.
test("screen: tailored-cv", async ({ page }, info) => {
  await login(page);
  await page.goto("/jobs?view=all");
  await page.getByRole("link", { name: "Data Analyst" }).first().click();
  await page.getByRole("link", { name: /Tailored CV · draft 2/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tailored CV · draft 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Write draft 3" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, "screen-tailored-cv", info.project.name);
});
