import fs from "node:fs";
import path from "node:path";
import { authOr401 } from "@/lib/auth";
import { zip } from "@/lib/zip";

export const dynamic = "force-dynamic";

/** The unpacked Chrome extension (the repo's extension/ folder) as a zip, for "Load unpacked". */
export async function GET() {
  const denied = await authOr401();
  if (denied) return denied;
  const root = path.join(/*turbopackIgnore: true*/ process.cwd(), "extension");
  const files: { name: string; data: Buffer; mtime: Date }[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) files.push({ name: `jobs-extension/${path.relative(root, full).split(path.sep).join("/")}`, data: fs.readFileSync(/*turbopackIgnore: true*/ full), mtime: fs.statSync(/*turbopackIgnore: true*/ full).mtime });
    }
  };
  if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "manifest.json"))) return new Response("Extension files not found on the server.", { status: 404 });
  walk(root);
  const version = (JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(root, "manifest.json"), "utf8")) as { version: string }).version;
  return new Response(new Uint8Array(zip(files)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="jobs-extension-${version}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
