import "server-only";
import { all, get, run } from "./db";
import { getJob } from "./jobs";
import { newId, openJSON, sealJSON } from "./crypto";
import type { DocContent } from "./cv/doc-types";
import { getDocument, listDocuments, type DocumentRecord } from "./documents";

export type DocumentKind = DocContent["kind"];
export type SubmissionSelection = Partial<Record<DocumentKind, { choice: string; text?: string }>>;
export type SubmittedDocument = { kind: DocumentKind; revision: string } & (
  | { source: "document"; id: string; version: string; content: DocContent }
  | { source: "pasted"; text: string }
);

const context = (jobId: string, kind: DocumentKind) => `submitted:${jobId}:${kind}`;

type SubmissionRecord = SubmittedDocument | { kind: DocumentKind; source: "none" };

export function submittedCopy(doc: DocumentRecord): SubmittedDocument {
  return { kind: doc.kind, revision: newId(), source: "document", id: doc.id, version: doc.updatedAt, content: doc.content };
}

export function storeSubmission(jobId: string, snapshot: SubmissionRecord) {
  run("INSERT OR REPLACE INTO submitted_documents (job_id, kind, snapshot) VALUES (?, ?, ?)", jobId, snapshot.kind,
    sealJSON(snapshot, context(jobId, snapshot.kind)));
}

export function submissionRecords(jobId: string): SubmissionRecord[] {
  return all<{ kind: DocumentKind; snapshot: string }>("SELECT kind, snapshot FROM submitted_documents WHERE job_id = ? ORDER BY kind", jobId)
    .map(row => openJSON<SubmissionRecord>(row.snapshot, context(jobId, row.kind))!);
}

export function submittedDocuments(jobId: string): SubmittedDocument[] {
  return submissionRecords(jobId).filter(record => record.source !== "none");
}

// listDocuments supplies newest first.
export function suggestedDocument<T extends Pick<DocumentRecord, "status">>(documents: T[]) {
  return documents.find(doc => doc.status === "final") ?? documents[0];
}

export function suggestedSelections(jobId: string): SubmissionSelection {
  const documents = listDocuments(jobId);
  const selection: SubmissionSelection = {};
  for (const kind of ["cv", "cover_letter"] as const) {
    const doc = suggestedDocument(documents.filter(d => d.kind === kind));
    if (doc) selection[kind] = { choice: `auto|${doc.id}|${doc.updatedAt}` };
  }
  return selection;
}

// Called in the same transaction as the status change. Blank choices preserve pinned copies.
export function recordSubmittedDocuments(jobId: string, selection: SubmissionSelection, firstApplication: boolean) {
  for (const kind of ["cv", "cover_letter"] as const) {
    const selected = selection[kind];
    if (!selected?.choice) continue;
    let snapshot: SubmissionRecord;
    if (selected.choice === "remove") {
      snapshot = { kind, source: "none" };
    } else if (selected.choice === "paste") {
      const text = selected.text?.trim();
      if (!text || text.length > 60000) throw new Error("Paste the submitted document text (up to 60,000 characters).");
      snapshot = { kind, revision: newId(), source: "pasted", text };
    } else {
      const automatic = selected.choice.startsWith("auto|");
      // Another tab may already have saved a copy or explicitly opted out.
      if (automatic && (!firstApplication || get("SELECT 1 FROM submitted_documents WHERE job_id = ? AND kind = ?", jobId, kind))) continue;
      // The advert can change after the form suggested a letter. Explicit choices still record what was sent.
      if (automatic && kind === "cover_letter" && getJob(jobId)?.documentPolicy.packets === "cv") continue;
      const [id, version] = (automatic ? selected.choice.slice(5) : selected.choice).split("|");
      const doc = getDocument(id);
      if (!doc || doc.jobId !== jobId || doc.kind !== kind || doc.updatedAt !== version)
        throw new Error("The selected document has changed or is unavailable. Reload and select the copy you sent.");
      snapshot = submittedCopy(doc);
    }
    storeSubmission(jobId, snapshot);
  }
}
