import { authOr401 } from "@/lib/auth";
import { toDocx, toPdf } from "@/lib/cv/export";
import { fileBaseName, renderPlainText } from "@/lib/cv/render";
import { getDocument } from "@/lib/documents";
import { getJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authOr401();
  if (denied) return denied;
  const doc = getDocument((await params).id);
  if (!doc) return new Response("Not found", { status: 404 });
  const job = getJob(doc.jobId);
  const base = fileBaseName(doc.content, job?.company ?? null);
  const format = new URL(req.url).searchParams.get("format") ?? "pdf";
  const headers = (type: string, ext: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${base}.${ext}"`,
    "Cache-Control": "no-store",
  });
  try {
    if (format === "docx") {
      const buf = await toDocx(doc.content);
      return new Response(new Uint8Array(buf), { headers: headers("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx") });
    }
    if (format === "txt") return new Response(renderPlainText(doc.content), { headers: headers("text/plain; charset=utf-8", "txt") });
    const buf = await toPdf(doc.content);
    return new Response(new Uint8Array(buf), { headers: headers("application/pdf", "pdf") });
  } catch (err) {
    console.error("[export]", err);
    return new Response(`Export failed: ${err instanceof Error ? err.message : String(err)}`, { status: 500 });
  }
}
