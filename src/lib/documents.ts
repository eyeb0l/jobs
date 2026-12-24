import "server-only";
import { newId, openJSON, sealJSON } from "./crypto";
import { all, get, now, run } from "./db";
import type { DocContent } from "./cv/doc-types";

export interface DocumentRecord {
  id: string;
  jobId: string;
  kind: "cv" | "cover_letter";
  content: DocContent;
  model: string | null;
  status: "draft" | "final";
  createdAt: string;
  updatedAt: string;
}

interface DocRow {
  id: string;
  job_id: string;
  kind: "cv" | "cover_letter";
  content: string;
  model: string | null;
  status: "draft" | "final";
  created_at: string;
  updated_at: string;
}

const toDoc = (r: DocRow): DocumentRecord => ({
  id: r.id,
  jobId: r.job_id,
  kind: r.kind,
  content: openJSON<DocContent>(r.content, `doc:${r.id}`)!,
  model: r.model,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function createDocument(jobId: string, content: DocContent, model: string | null): string {
  const id = newId();
  const ts = now();
  run(
    "INSERT INTO documents (id, job_id, kind, content, model, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)",
    id,
    jobId,
    content.kind,
    sealJSON(content, `doc:${id}`),
    model,
    ts,
    ts,
  );
  return id;
}

export function getDocument(id: string): DocumentRecord | null {
  const r = get<DocRow>("SELECT * FROM documents WHERE id = ?", id);
  return r ? toDoc(r) : null;
}

/** Atomically reject a save from an editor that opened an older version. */
export function updateDocument(id: string, content: DocContent, status?: "draft" | "final", expected?: string) {
  return get<{ updated_at: string }>(
    `UPDATE documents SET content = ?, status = COALESCE(?, status), updated_at = ?
     WHERE id = ? AND (? IS NULL OR updated_at = ?) RETURNING updated_at`,
    sealJSON(content, `doc:${id}`), status ?? null, now(), id, expected ?? null, expected ?? null,
  )?.updated_at;
}

export function listDocuments(jobId: string): DocumentRecord[] {
  return all<DocRow>("SELECT * FROM documents WHERE job_id = ? ORDER BY created_at DESC", jobId).map(toDoc);
}

/** Which of these jobs already have a tailored CV. */
export function jobsWithCv(jobIds: string[]): Set<string> {
  return new Set(all<{ job_id: string }>(
    "SELECT DISTINCT job_id FROM documents WHERE kind = 'cv' AND job_id IN (SELECT value FROM json_each(?))", JSON.stringify(jobIds),
  ).map((r) => r.job_id));
}

export function deleteDocument(id: string) {
  run("DELETE FROM documents WHERE id = ?", id);
}
