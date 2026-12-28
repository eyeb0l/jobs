import "server-only";
import { sha256 } from "../crypto";
import { transferReview } from "../matching/transfer";
import type { Cv } from "../types";

/** Bind approval to the exact skill name, not a mutable CV row or its position.
 * An approved paraphrase still needs its own explicit board selection. */
export function cvTerms(cv: Cv) {
  const seen = new Set<string>();
  const skills = cv.skills.flatMap(({ name }) => {
    const term = name.trim();
    if (term.length < 2 || term.length > 60 || /[@\r\n]|https?:|www\.|\d{5}/i.test(term) || seen.has(term.toLowerCase())) return [];
    seen.add(term.toLowerCase());
    return [{ term, id: sha256(term) }];
  });
  const phrases = transferReview(cv).items.flatMap(t =>
    t.boardId && !seen.has(t.phrase.toLowerCase()) ? [{ term: t.phrase, id: t.boardId, transferable: true }] : []);
  return [...skills, ...phrases];
}
