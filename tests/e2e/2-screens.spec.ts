import { expect, login, shot, test } from "./helpers";

// Visual pass over every main screen (runs on desktop and mobile).
for (const [name, path, heading] of [
  ["overview", "/", /Good (morning|afternoon|evening)/],
  ["jobs", "/jobs?view=all", "Jobs"],
  ["add-job", "/jobs/new", "Add a job"],
  ["applications", "/applications", "Applications"],
  ["profile", "/profile?tab=preferences", "Profile"],
  ["settings", "/settings", "Settings"],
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
