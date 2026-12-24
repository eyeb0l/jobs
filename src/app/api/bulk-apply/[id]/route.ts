import { authOr401 } from "@/lib/auth";
import { getBulkPack } from "@/lib/bulk-apply";

export const dynamic = "force-dynamic";

/** Live status of a bulk-apply pack, polled by its page while CVs are being written. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authOr401();
  if (denied) return denied;
  const pack = getBulkPack((await params).id);
  if (!pack) return new Response("Not found", { status: 404 });
  return Response.json(pack, { headers: { "Cache-Control": "no-store" } });
}
