import "server-only";
import { all, run } from "./db";
import { newId, openJSON, sealJSON } from "./crypto";
import type { DocContent } from "./cv/doc-types";
import { getDocument } from "./documents";

export type DocumentKind = DocContent["kind"];
export type SubmissionSelection = Partial<Record<DocumentKind, { choice: string; text?: string }>>;
export type SubmittedDocument = { kind: DocumentKind; revision: string } & (
  | { source: "document"; id: string; version: string; content: DocContent }
  | { source: "pasted"; text: string }
);

const context = (jobId: string, kind: DocumentKind) => `submitted:${jobId}:${kind}`;

export function submittedDocuments(jobId: string): SubmittedDocument[] {
  return all<{ kind: DocumentKind; snapshot: string }>("SELECT kind, snapshot FROM submitted_documents WHERE job_id = ? ORDER BY kind", jobId)
    .map(row => openJSON<SubmittedDocument>(row.snapshot, context(jobId, row.kind))!);
}

// Called in the same transaction as the status change. Blank choices preserve pinned copies.
export function recordSubmittedDocuments(jobId: string, selection: SubmissionSelection) {
  for (const kind of ["cv", "cover_letter"] as const) {
    const selected = selection[kind];
    if (!selected?.choice) continue;
    if (selected.choice === "remove") {
      run("DELETE FROM submitted_documents WHERE job_id = ? AND kind = ?", jobId, kind);
      continue;
    }
    let snapshot: SubmittedDocument;
    if (selected.choice === "paste") {
      const text = selected.text?.trim();
      if (!text || text.length > 60000) throw new Error("Paste the submitted document text (up to 60,000 characters).");
      snapshot = { kind, revision: newId(), source: "pasted", text };
    } else {
      const [id, version] = selected.choice.split("|");
      const doc = getDocument(id);
      if (!doc || doc.jobId !== jobId || doc.kind !== kind || doc.updatedAt !== version)
        throw new Error("The selected document has changed or is unavailable. Reload and select the copy you sent.");
      snapshot = { kind, revision: newId(), source: "document", id, version, content: doc.content };
    }
    run("INSERT OR REPLACE INTO submitted_documents (job_id, kind, snapshot) VALUES (?, ?, ?)", jobId, kind,
      sealJSON(snapshot, context(jobId, kind)));
  }
}
