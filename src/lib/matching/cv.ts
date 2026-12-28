import type { Cv } from "../types";

export interface CvHit {
  section: string;
  term: string;
  advert: string;
  offset: number;
  transferEvidence?: string;
  semanticEvidence?: string;
}
export interface CvMatch {
  score: number;
  hits: CvHit[];
}

const generic = new Set((
  "about able across after also and are based been being both can candidate company day days deliver delivering " +
  "each effective excellent for from full good great have high including job knowledge level new offer our part " +
  "people position professional provide providing quality relevant required responsible role skills strong such " +
  "support team teams their the this through time using well will with within work worked working years you your experience"
).split(" "));

// Lower-case occurrences are often ordinary prose ("give it a go", "excel at").
const ambiguous = new Set(["excel", "word", "access", "outlook", "go", "it", "r", "c", "teams"]);
// Match whole words, preserving distinctions such as C++, C# and .NET.
const word = /\.net\b|[\p{L}\d]+(?:\.[\p{L}\d]+)*(?:\+\+|#)?/giu;
function key(value: string) {
  const lower = value.toLowerCase();
  if (lower.length < 5 || !/(s|ing|ed)$/.test(lower)) return lower;
  return lower.replace(/ies$/, "y").replace(/(?<![siu])s$/, "")
    .replace(/^([a-z]{4,}?)(ing|ed)$/, "$1");
}

interface Signal {
  section: string;
  term: string;
  words: string[];
  weight: number;
  factId: string;
  transferEvidence?: string;
}

/** Build once per search. Only named skills and credentials can match on a single
 * word. Look for contiguous phrases in prose so isolated words like "client"
 * in unrelated parts of an advert cannot add up to experience. */
export function cvMatcher(cv: Cv, transfers: { factId: string; phrase: string; evidence: string }[] = []) {
  const byFirst = new Map<string, Map<string, Signal>>();
  function index(section: string, text: string, factId: string, named = false, transferEvidence?: string) {
    const parts = [...text.matchAll(word)];
    const words = parts.map(part => key(part[0]));
    function add(start: number, end: number, weight: number) {
      const span = words.slice(start, end);
      const first = span[0];
      const group = byFirst.get(first) ?? new Map<string, Signal>();
      const phrase = span.join(" ");
      if ((transferEvidence && group.has(phrase)) || (group.get(phrase)?.weight ?? 0) >= weight) return;
      const last = parts[end - 1];
      const term = text.slice(parts[start].index, last.index + last[0].length);
      group.set(phrase, { section, term, words: span, weight, factId, transferEvidence });
      byFirst.set(first, group);
    }
    if (transferEvidence) {
      if (words.length >= 2 && words.length <= 6) add(0, words.length, 20);
      return;
    }
    if (named && words.length && words.length <= 10) {
      const weak = section === "Languages" || /^(teamwork|communication|organisation|leadership|time management|attention to detail|problem solving|customer service skills)$/i.test(text);
      add(0, words.length, weak ? 8 : words.length > 1 ? 28 : 20);
      return;
    }
    for (let i = 0; i < parts.length; i++) {
      if (parts[i][0].length < 3 || generic.has(parts[i][0].toLowerCase()) || !/\p{L}/u.test(words[i])) continue;
      for (let j = i + 1; j < Math.min(i + 3, parts.length); j++) {
        if (!/^[ \t–-]+$/.test(text.slice(parts[j - 1].index + parts[j - 1][0].length, parts[j].index))) break;
        if (parts[j][0].length < 3 || generic.has(parts[j][0].toLowerCase()) || !/\p{L}/u.test(words[j])) continue;
        add(i, j + 1, j === i + 1 ? 22 : 26);
      }
    }
  }
  for (const s of cv.skills) index("Skills", s.name, s.id, true);
  for (const s of cv.certifications) index("Certifications", s.name, s.id, true);
  for (const s of cv.languages) index("Languages", s.name, s.id, true);
  for (const e of cv.experience) for (const b of e.bullets) index("Experience", b.text, b.id);
  for (const p of cv.projects) for (const b of p.bullets) index("Projects", b.text, b.id);
  for (const e of cv.education) {
    index("Education", e.qualification, e.id);
    index("Education", e.details, e.id);
  }
  for (const f of cv.facts) index("Extra facts", f.text, f.id);
  index("Summary", cv.summary, "summary");
  for (const t of transfers) index("Transferable skill", t.phrase, t.factId, false, t.evidence);

  function match(description: string): CvMatch {
    if (!byFirst.size) return { score: 0, hits: [] };
    const found = new Map<Signal, CvHit>();
    const tokens = [...description.matchAll(word)];
    for (let i = 0; i < tokens.length; i++) {
      const group = byFirst.get(key(tokens[i][0]));
      if (!group) continue;
      for (const signal of group.values()) {
        if (found.has(signal) || i + signal.words.length > tokens.length) continue;
        if (!signal.words.every((w, j) => j === 0 || key(tokens[i + j][0]) === w)) continue;
        const last = tokens[i + signal.words.length - 1];
        const offset = tokens[i].index;
        const advert = description.slice(offset, last.index + last[0].length);
        if (signal.words.length === 1 && ambiguous.has(advert.toLowerCase()) &&
            (advert.toLowerCase() === "it" ? advert !== "IT" : advert === advert.toLowerCase())) continue;
        if (/[;!?\n•]/.test(advert) || /\.\s/.test(advert)) continue;
        found.set(signal, { section: signal.section, term: signal.term, advert, offset, transferEvidence: signal.transferEvidence });
      }
    }
    // One contribution per concept, even if a bullet repeats a skill or an
    // advert repeats the same sentence. Prefer explicit, longer matches.
    const used = new Set<string>();
    const matchedFacts = new Set<string>();
    const hits: CvHit[] = [];
    let points = 0;
    // A paraphrase can uncover a job, but it cannot inflate a direct match
    // or score multiple variants of the same CV fact.
    for (const [signal, hit] of [...found].sort(([a], [b]) =>
      Number(!!a.transferEvidence) - Number(!!b.transferEvidence) || b.weight - a.weight)) {
      if (signal.transferEvidence && matchedFacts.has(signal.factId)) continue;
      if (signal.words.some(w => used.has(w))) continue;
      for (const w of signal.words) used.add(w);
      matchedFacts.add(signal.factId);
      hits.push(hit);
      points += signal.weight;
    }
    // Diminishing returns for longer adverts. This is a keyword estimate.
    return { score: Math.round(100 * points / (80 + points)), hits };
  }
  return { ready: byFirst.size > 0, match };
}
