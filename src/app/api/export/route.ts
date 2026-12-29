import { listApplications, getApplication } from "@/lib/applications";
import { authOr401 } from "@/lib/auth";
import { all } from "@/lib/db";
import { listDocuments } from "@/lib/documents";
import { getJob } from "@/lib/jobs";
import { getCv, getProfile } from "@/lib/profile";
import { listPreparations } from "@/lib/preparation";
import { savedSearches } from "@/lib/saved-searches";
import { submittedDocuments } from "@/lib/submissions";
import { getConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await authOr401();
  if (denied) return denied;
  const ids = all<{ id: string }>("SELECT id FROM jobs ORDER BY created_at");
  const { cv, rawText } = getCv();
  const data = {
    exportedAt: new Date().toISOString(),
    profile: getProfile(),
    cv,
    cvText: rawText,
    config: getConfig(),
    savedSearches: savedSearches(),
    jobs: ids.map(({ id }) => ({ ...getJob(id), application: getApplication(id), documents: listDocuments(id),
      submittedDocuments: submittedDocuments(id), preparations: listPreparations(id) })),
    applications: listApplications().length,
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="jobs-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
