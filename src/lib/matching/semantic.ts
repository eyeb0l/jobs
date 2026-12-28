import "server-only";
import { sha256 } from "../crypto";
import type { Cv } from "../types";
import { cvMatcher, type CvHit, type CvMatch } from "./cv";
import { embed, similarity } from "./embedding";

type Phrase = { phrase: string; evidence: string; factId: string };

// Compare duties, not greetings, benefits or instructions to submit documents.
// Keep original offsets so the UI can always show the actual source passage.
function passages(text: string, limit: number) {
  const out = [];
  for (const part of text.matchAll(/[^.!?;•\n]+/gu)) {
    const line = part[0].trim();
    if (/\b(?:how to apply|your (?:application|cv|résumé|resume)|(?:send|submit|upload) (?:an? )?(?:cv|application)|equal opportunit\w*|we offer|closing date|recruitment process|employee benefits)\b/i.test(line)) continue;
    for (const chunk of line.matchAll(/\S+(?:\s+\S+){0,39}/gu)) {
      const words = chunk[0].match(/[a-z]{3,}/gi);
      if (!words || words.length < 4 || chunk[0].length > 600) continue;
      out.push({ text: chunk[0], offset: part.index + part[0].indexOf(line) + chunk.index, vector: embed(chunk[0]) });
      if (out.length === limit) return out;
    }
  }
  return out;
}

// Browsing and automatic selection score the same archive repeatedly. Cache
// only numbers and digests, never the underlying CV or vacancy passages.
const scores = new Map<string, number>();

export function semanticMatcher(cv: Cv, approved: Phrase[] = []) {
  const literal = cvMatcher(cv, approved);
  // Short skill names, qualifications and licences stay in the literal matcher.
  const facts = [
    ...cv.experience.flatMap(e => e.bullets), ...cv.projects.flatMap(p => p.bullets),
    { id: "summary", text: cv.summary }, ...cv.facts,
  ].flatMap(fact => {
    const parts = passages(fact.text, 6);
    if (!parts.length) return [];
    const vectors = parts.map(p => p.vector);
    if (parts.length > 1) vectors.push(embed(fact.text.slice(0, 1200)));
    return [{ text: fact.text, vectors, aliases: approved.filter(p => p.factId === fact.id).map(p => embed(p.phrase)) }];
  });

  function match(description: string): CvMatch {
    const direct = literal.match(description);
    if (!facts.length || direct.score >= 50) return direct;
    let best = 0;
    let hit: CvHit | undefined;
    const lonePhrase = direct.hits.length === 1 ? direct.hits[0].transferEvidence : undefined;
    let transferSupport: number | undefined;
    for (const part of passages(description, 48)) {
      for (const fact of facts) {
        let affinity = 0;
        for (const v of fact.vectors) affinity = Math.max(affinity, similarity(part.vector, v));
        if (lonePhrase === fact.text) {
          transferSupport = Math.max(transferSupport ?? 0, affinity);
        }
        // A reviewed paraphrase can corroborate a borderline similarity, but
        // cannot qualify on its own as semantic evidence.
        if (affinity < 0.4) continue;
        let alias = 0;
        for (const v of fact.aliases) alias = Math.max(alias, similarity(part.vector, v));
        const strength = Math.max(affinity - 0.5, alias ? 0.7 * affinity + 0.3 * alias - 0.43 : -1);
        if (strength < 0) continue;
        const score = Math.min(50, 20 + Math.round(strength * 100));
        if (score <= best) continue;
        best = score;
        hit = { section: "Similar responsibility", term: part.text, advert: part.text, offset: part.offset, semanticEvidence: fact.text };
      }
    }
    // Take the stronger estimate, never add points twice for the same duty.
    // A lone alternative phrase in a different context is a weak lead.
    if (best > direct.score && hit) {
      return { score: best, hits: [hit, ...direct.hits.filter(h => h.transferEvidence !== hit.semanticEvidence)] };
    }
    if (!best && transferSupport !== undefined && transferSupport < 0.3 &&
        (description.match(/\S+/g)?.length ?? 0) >= 12) return { ...direct, score: 10 };
    return direct;
  }
  const basis = sha256(JSON.stringify([cv, approved]));
  function score(description: string) {
    const key = sha256(basis + description);
    const cached = scores.get(key);
    if (cached !== undefined) return cached;
    const value = match(description).score;
    if (scores.size >= 10000) scores.delete(scores.keys().next().value!);
    scores.set(key, value);
    return value;
  }
  return { ready: literal.ready || !!facts.length, match, score };
}
