import { authOr401 } from "@/lib/auth";
import { toDocx, toPdf } from "@/lib/cv/export";
import { masterCv, masterCvBlocker } from "@/lib/cv/master";
import { fileBaseName, renderPlainText } from "@/lib/cv/render";
import { getCv, getProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

/** Download a general CV built from the saved fact base and profile (no AI, nothing stored). */
export async function GET(req: Request) {
  const denied = await authOr401();
  if (denied) return denied;
  const { cv } = getCv();
  const profile = getProfile();
  const blocker = masterCvBlocker(cv, profile);
  if (blocker) return new Response(blocker, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const doc = masterCv(cv, profile);
  const base = fileBaseName(doc, null);
  const format = new URL(req.url).searchParams.get("format") ?? "pdf";
  const headers = (type: string, ext: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${base}.${ext}"`,
    "Cache-Control": "no-store",
  });
  try {
    if (format === "docx") {
      const buf = await toDocx(doc);
      return new Response(new Uint8Array(buf), { headers: headers("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx") });
    }
    if (format === "txt") return new Response(renderPlainText(doc), { headers: headers("text/plain; charset=utf-8", "txt") });
    if (format !== "pdf") return new Response("Unknown format", { status: 400 });
    const buf = await toPdf(doc);
    return new Response(new Uint8Array(buf), { headers: headers("application/pdf", "pdf") });
  } catch (err) {
    console.error("[profile-cv-export]", err);
    return new Response(`Export failed: ${err instanceof Error ? err.message : String(err)}`, { status: 500 });
  }
}
