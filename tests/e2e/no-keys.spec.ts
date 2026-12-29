import { expect, PASSPHRASE, shot, test } from "./helpers";

test("first run without API keys: save CV facts and a pasted advert, then track preparation", async ({ page }, info) => {
  await page.goto("/setup");
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/Add an API key in Settings to read it automatically/)).toBeVisible();
  await page.getByText("…or paste the text").click();
  await page.getByLabel("Paste CV text").fill("Software quality specialist. Tested a new service with keyboard users and recorded which tasks they could complete.");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText(/CV stored securely/)).toBeVisible();
  await page.getByLabel("Add skills").fill("Usability testing");
  await page.getByRole("button", { name: "Save facts" }).click();
  await expect(page.getByText("Fact base saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Usability testing" })).toBeVisible();

  await page.goto("/jobs/new?method=paste");
  await expect(page.getByText(/Enter the title yourself/)).toBeVisible();
  await page.getByLabel("Job title").fill("Service designer");
  await page.getByLabel("Employer (optional)").fill("Civic Studio");
  const advert = "Design a service with the public. Test the prototype with keyboard users.";
  await page.getByLabel("Advert text").fill(advert);
  await shot(page, "paste", info.project.name);
  await page.getByRole("button", { name: "Add job", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Service designer" })).toBeVisible();
  await expect(page.getByText(advert, { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByText("Edit details", { exact: true }).click();
  await expect(page.getByLabel("Advert text")).toHaveValue(advert);
  await expect(page.getByLabel("Employer", { exact: true })).toHaveValue("Civic Studio");
  await page.getByText("Edit details", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Tailor my CV" })).toBeDisabled();
  await page.getByRole("link", { name: "track your progress" }).click();
  await expect(page).toHaveURL(/#application-settings$/);
  const status = page.getByLabel("Status", { exact: true });
  await expect(status).toBeInViewport();
  await expect(status).toHaveAccessibleDescription(/Choose Preparing if you haven’t applied/);
  await status.selectOption("preparing");
  await page.getByRole("button", { name: "Track this application" }).click();
  await expect(page.getByText("Marked as preparing.")).toBeVisible();
  await expect(page.getByLabel("Applied on")).toHaveValue("");
  await page.goto("/applications");
  await expect(page.getByRole("link", { name: "Service designer" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Status for Service designer", exact: true })).toHaveValue("preparing");

  // Even with profile facts and a connected browser, no writing/checking
  // credentials means the server must decline automatic submissions.
  await page.goto("/profile?tab=details");
  await page.getByLabel("Full name").fill("Alex Example");
  await page.getByLabel("Email").fill("alex@example.com");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  // Free review stays available, but a new CV still requires the configured models.
  await page.goto("/jobs?view=all");
  await page.getByRole("checkbox", { name: "Select Service designer", exact: true }).check();
  const bulk = page.getByRole("region", { name: "Bulk apply" });
  const launch = bulk.getByRole("button", { name: "Bulk apply — review jobs" });
  await expect(launch).toBeEnabled();
  await expect(launch).toHaveAccessibleDescription(/CV-tailoring model has no API key/);
  await expect(bulk).toHaveCSS("opacity", "1");
  await page.screenshot({ path: (process.env.E2E_ARTIFACT_DIR || "test-results") + "/screens/no-keys-bulk-apply-no-keys.png", scale: "css" });
  await launch.click();
  const review = page.getByRole("dialog", { name: "Review CV pack" });
  const create = review.getByRole("button", { name: "Create pack" });
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription(/CV-tailoring model has no API key/);
  await expect(review).toBeInViewport();
  await page.screenshot({ path: info.outputPath("review-missing-key.png"), scale: "css" });
  await review.getByRole("link", { name: "Add a key" }).click();
  await expect(page).toHaveURL(/\/settings\?tab=ai$/);

  await page.goto("/settings?tab=extension");
  await page.getByLabel("Name this browser").fill("No keys");
  await page.getByRole("button", { name: "Create connection code" }).click();
  await expect(page.getByLabel("Connection code")).toBeVisible();
  await page.goto("/settings?tab=auto-apply");
  await page.getByLabel("Connected browser", { exact: true }).selectOption({ label: "No keys" });
  await page.getByRole("radio", { name: /Apply automatically/ }).check();
  await page.getByRole("checkbox", { name: /I authorise/ }).check();
  await page.getByRole("button", { name: "Save auto-apply settings" }).click();
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("Set up CV tailoring");
  await expect(page.getByRole("radio", { name: /Apply automatically/ })).toBeChecked();
  expect((await (await page.request.get("/api/export")).json()).config.autoApply.mode).toBe("off");
  await alert.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(alert).toBeInViewport();
  await page.screenshot({ path: (process.env.E2E_ARTIFACT_DIR || "test-results") + "/screens/no-keys-auto-apply-no-keys.png", scale: "css" });

  // The writer and the fact-checker can use different providers. A placeholder key for one is saved here but never used.
  await page.goto("/settings?tab=ai");
  await page.getByLabel("Model for Fact-check generated documents").selectOption("claude-haiku-5-5");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await page.getByRole("textbox", { name: /^OpenAI/ }).fill("sk-placeholder");
  await page.getByRole("button", { name: "Save keys" }).click();
  await expect(page.getByText("Keys saved (encrypted).")).toBeVisible();
  await page.goto("/jobs?view=all");
  await page.getByRole("checkbox", { name: "Select Service designer", exact: true }).check();
  await expect(launch).toBeEnabled();
  await expect(launch).toHaveAccessibleDescription(/fact-check model has no API key/);
  await expect(bulk).toHaveCSS("opacity", "1");
  await page.screenshot({ path: (process.env.E2E_ARTIFACT_DIR || "test-results") + "/screens/no-keys-bulk-apply-no-fact-check-key.png", scale: "css" });
  await launch.click();
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription(/fact-check model has no API key/);
  await review.getByRole("link", { name: "Add a key or turn off fact-checking" }).click();
  await page.getByRole("checkbox", { name: /Fact-check generated documents/ }).uncheck();
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await page.goto("/jobs?view=all");
  await page.getByRole("checkbox", { name: "Select Service designer", exact: true }).check();
  await expect(launch).toBeEnabled();
  await expect(launch).toHaveAccessibleDescription("");
  await launch.click();
  await expect(create).toBeEnabled();
  await expect(review).toContainText("AI fact-checking is off.");
  await expect(review).toContainText(/Estimated cost US \$0\.\d{4}/);
  await expect(review).toContainText("left this month");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await expect(create).toBeInViewport();
    expect(await review.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath(`review-ai-cost-${width}.png`), scale: "css" });
  }
  await review.getByRole("button", { name: "Cancel" }).click();
});
