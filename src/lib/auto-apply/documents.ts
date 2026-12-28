import "server-only";
import { statementsOf, warningCount } from "../cv/doc-types";
import { toDocx, toPdf } from "../cv/export";
import { tailorCv, writeCoverLetter } from "../cv/generate";
import { fileBaseName, renderPlainText } from "../cv/render";
import { now, run, tx } from "../db";
import { getDocument, type DocumentRecord } from "../documents";
import { chooseDocuments, type LetterField } from "../matching/documents";
import { activeAttempt, documentHash, documentsFor, forReview } from "./queue";

function verified(doc: DocumentRecord, advert: string) {
  const content = doc.content;
  if (content.kind === "cover_letter" && content.recipient !== "Hiring Manager" &&
      !advert.toLowerCase().includes(content.recipient.toLowerCase())) return false;
  const { deterministic, aiModel, aiError } = content.verification;
  if (!deterministic || !aiModel || aiError || warningCount(content)) return false;
  const statements = statementsOf(content);
  return statements.length > 0 && statements.every(s => s.text.trim() && s.origin !== "user" && !s.flags.length && s.sourceIds.length);
}

/** Runs after the short extension request. No browser token survives into this work. */
export async function prepareDocuments(browser: string, id: string) {
  try {
    const valid = tx(() => activeAttempt(browser, id, "writing"));
    if (!valid || valid.rule.mode !== "send") return;
    const jobId = valid.candidate.job.id;
    const docs: DocumentRecord[] = [];
    for (const write of valid.a.letter ? [tailorCv, writeCoverLetter] : [tailorCv]) {
      // Nobody is waiting for these, so never pay for fast mode, even when it's on in Settings.
      const docId = await write(jobId, { fast: false });
      const doc = getDocument(docId);
      if (!doc || !verified(doc, valid.candidate.job.description)) {
        forReview(id, "The draft needs review. Check all statements and fact-check results on the job.");
        return;
      }
      docs.push(doc);
      if (!tx(() => activeAttempt(browser, id, "writing"))) return;
    }
    run(`UPDATE auto_apply_attempts SET state = 'ready', cv_id = ?, letter_id = ?, documents_hash = ?, updated_at = ?
      WHERE id = ? AND state = 'writing'`, docs[0]!.id, docs[1]?.id ?? null, documentHash(docs), now(), id);
  } catch {
    // Don't expose raw provider errors, contact details or advert text to a browser or activity log.
    forReview(id, "Couldn’t prepare the documents. Check your profile, AI models and budget.");
  }
}

type FileFormat = "pdf" | "docx";
async function attachment(doc: DocumentRecord, format: FileFormat, company: string | null) {
  const buffer = format === "pdf" ? await toPdf(doc.content) : await toDocx(doc.content);
  const type = format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return { name: fileBaseName(doc.content, company) + "." + format, type, data: buffer.toString("base64") };
}

export interface FormSpec {
  field: LetterField;
  cv: FileFormat;
  letter: FileFormat | "text" | null;
}

/** Rendering may take a few seconds. Recheck both authority and the exact
 * drafts afterwards. A ready package can be collected at most once. */
export async function collectDocuments(browser: string, id: string, form: FormSpec) {
  const valid = tx(() => activeAttempt(browser, id, "editing"));
  if (!valid || valid.rule.mode !== "send") return null;
  const docs = documentsFor(valid.a);
  if (!docs || (valid.a.letter && !form.letter) ||
      chooseDocuments(valid.candidate.documents, form.field) !== (valid.a.letter ? "both" : "cv") ||
      (valid.candidate.site === "NIJobFinder" && (form.field !== "required" || form.letter !== "text"))) {
    forReview(id, "The form or the prepared documents changed.");
    return null;
  }
  const [cv, letter] = docs;
  const company = valid.candidate.job.company;
  try {
    const files = {
      cv: await attachment(cv!, form.cv, company),
      letter: !letter || !form.letter ? null : form.letter === "text" ? renderPlainText(letter.content) : await attachment(letter, form.letter, company),
    };
    return tx(() => {
      const updated = activeAttempt(browser, id, "editing");
      if (!updated) return null;
      if (!documentsFor(updated.a)) {
        forReview(id, "The prepared documents changed.");
        return null;
      }
      run("UPDATE auto_apply_attempts SET state = 'staging', updated_at = ? WHERE id = ?", now(), id);
      return files;
    });
  } catch {
    tx(() => {
      if (activeAttempt(browser, id, "editing")) forReview(id, "Couldn’t export the prepared documents.");
    });
    return null;
  }
}
