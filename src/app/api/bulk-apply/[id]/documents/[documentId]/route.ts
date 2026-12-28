import { authOr401 } from "@/lib/auth";
import { packCv } from "@/lib/bulk-apply";
import { toDocx, toPdf } from "@/lib/cv/export";
import { fileBaseName } from "@/lib/cv/render";

export const dynamic = "force-dynamic";

/** One CV from a pack. Unlike the editor's export, this refuses a CV with unresolved errors or a version the page wasn't showing. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const denied = await authOr401();
  if (denied) return denied;
  const query = new URL(req.url).searchParams;
  const format = query.get("format") ?? "pdf";
  if (format !== "pdf" && format !== "docx") return new Response("Unknown format", { status: 400 });
  const { id, documentId } = await params;
  const cv = packCv(id, documentId, query.get("rev"));
  if ("status" in cv) return new Response(cv.message, { status: cv.status, headers: { "Cache-Control": "no-store" } });
  try {
    const data = await (format === "pdf" ? toPdf : toDocx)(cv.content);
    const current = packCv(id, documentId, cv.version);
    if ("status" in current) return new Response(current.message, { status: current.status, headers: { "Cache-Control": "no-store" } });
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${fileBaseName(current.content, current.company)}.${format}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[bulk-export]", err);
    return new Response(`Export failed: ${err instanceof Error ? err.message : String(err)}`, { status: 500 });
  }
}
