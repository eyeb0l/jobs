import { authOr401 } from "@/lib/auth";
import { bulkPackFiles, getBulkPack } from "@/lib/bulk-apply";
import { ukDate } from "@/lib/text";
import { zip } from "@/lib/zip";

export const dynamic = "force-dynamic";

/** Every CV in a pack that is ready to send, as one ZIP of PDF or Word files. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authOr401();
  if (denied) return denied;
  const format = new URL(req.url).searchParams.get("format") ?? "pdf";
  if (format !== "pdf" && format !== "docx") return new Response("Unknown format", { status: 400 });
  const pack = getBulkPack((await params).id);
  if (!pack) return new Response("Not found", { status: 404 });
  try {
    const files = await bulkPackFiles(pack, format);
    if (!files.length) return new Response("No CVs in this pack are ready to download yet.", { status: 409 });
    return new Response(new Uint8Array(zip(files)), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="Tailored-CVs-${ukDate(new Date(pack.createdAt))}-${format === "pdf" ? "PDF" : "Word"}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[bulk-export]", err);
    return new Response(`Export failed: ${err instanceof Error ? err.message : String(err)}`, { status: 500 });
  }
}
