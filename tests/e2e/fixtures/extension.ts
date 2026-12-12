import { chromium, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Playwright emulates focus even in worker-created inactive tabs.
export async function useTabFocus(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setFocusEmulationEnabled", { enabled: false });
  await session.detach();
}

/** Chrome derives an unpacked extension's ID from the manifest "key", so the test can predict it. */
function extensionKey() {
  const { publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const der = publicKey.export({ type: "spki", format: "der" });
  const id = [...crypto.createHash("sha256").update(der).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
  return { key: der.toString("base64"), id };
}

export function watch(p: Page, errors: string[], allow: RegExp[] = []) {
  p.on("console", (m) => {
    if (m.type() === "error" && !allow.some((a) => a.test(m.text()))) errors.push(`console: ${m.text()}`);
  });
  p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  p.on("requestfailed", (r) => {
    const failure = r.failure()?.errorText ?? "";
    if (!failure.includes("ERR_ABORTED")) errors.push(`requestfailed: ${r.method()} ${r.url()} ${failure}`);
  });
  p.on("response", (r) => {
    if (r.status() >= 500) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
}

export async function launchExtension(download: Buffer, hosts = ["<all_urls>"], args: string[] = []) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jobs-ext-e2e-"));
  fs.writeFileSync(path.join(tmp, "ext.zip"), download);
  execFileSync("unzip", ["-q", path.join(tmp, "ext.zip"), "-d", tmp]);
  const extDir = path.join(tmp, "jobs-extension");
  // Test-only manifest changes: a fixed ID, and up-front host access standing in for the
  // activeTab grant a real toolbar click gives (headless tests can't click the toolbar).
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  const { key, id } = extensionKey();
  fs.writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify({ ...manifest, key, host_permissions: hosts }));

  try {
    const ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), {
      channel: "chromium",
      headless: true,
      viewport: { width: 1280, height: 900 },
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, ...args],
    });
    return {
      ctx, ext: `chrome-extension://${id}`,
      close: async () => {
        await ctx.close();
        fs.rmSync(tmp, { recursive: true, force: true });
      },
    };
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}
