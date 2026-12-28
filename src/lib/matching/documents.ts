import { excludesOtherRoute, instruction, writingHint } from "./document-instructions";
import { advertText, documentsIn, background, otherConstraint, submissionVerbs, type Constraint } from "./advert-clauses";

/** Both workers always attach a CV. A writing hint alone cannot settle what
 * the advert permits, or whether the form can take that combination. */
export type AdvertDocuments =
  | { requested: true; packets: "both" }
  | { requested: false; packets: "cv" | "either" }
  | { requested: boolean; packets: "review"; reason: Constraint | "conflict" | "assessment" | "incomplete" | "length" };

export type LetterField = "absent" | "optional" | "required";
const choices = {
  cv:     { absent: "cv",     optional: "cv",     required: "review" },
  both:   { absent: "review", optional: "both",   required: "both" },
  either: { absent: "cv",     optional: "cv",     required: "both" },
  review: { absent: "review", optional: "review", required: "review" },
} as const;

export function chooseDocuments({ packets }: AdvertDocuments, field: LetterField) {
  return choices[packets][field];
}

export function documentWarning(plan: AdvertDocuments) {
  if (plan.packets !== "review") return null;
  if (plan.reason === "incomplete") return "Incomplete advert.";
  if (plan.reason === "length") return "Assessment and drafting only see the start of this long advert. Check the full text before applying.";
  if (plan.reason === "conflict") return "The advert gives conflicting cover letter instructions.";
  if (plan.reason === "delivery") return "Check how and where the employer accepts applications.";
  if (plan.reason === "response" && !plan.requested) return "Check for a specific answer or declaration before applying.";
  if (plan.reason === "authorship") return "Check the employer’s rules on AI and outside help before drafting anything.";
  if (plan.reason === "format") return "Check the length or format the employer asks for.";
  if (plan.reason === "assessment") return "Check the original advert for a possible letter or statement request.";
  return plan.requested ? "Check the requested letter or statement against the advert before applying."
    : "Check the advert’s document instructions before applying.";
}

// A list of pay and working conditions may end with the application step.
// Discard only whole, independent items. A trailing or leading condition
// remains joined to the instruction so it cannot grant permission.
const roleItem = /^(?:requirements|benefits|about the role|(?:full|paid|on-the-job) training|(?:part|full)[ -]time|(?:flexible|weekend|evening|shift) (?:hours|work|shifts)|\d+ hours(?: per week)?)$/;
function listInstruction(raw: string, sentence: string) {
  if (!raw.includes("•")) return sentence;
  const items = raw.split("•").map(t => t.trim()).filter(Boolean);
  if (items.length < 2 || !items.slice(0, -1).every(t => roleItem.test(t))) return sentence;
  return documentsIn(items.at(-1)!);
}

type Signal = ReturnType<typeof instruction> | Constraint;

// Keep offsets in the original text. Normalising accents, spaces or document
// names changes string lengths and would highlight the wrong words.
const boundary = /[!;！；]+|[.．](?<!\bc\.)(?<!\bc\.v\.)(?=[\s•▪●]|$)|$/giu;
function clauses(description: string) {
  const result = [];
  let start = 0;
  for (const end of description.matchAll(boundary)) {
    const raw = advertText(description.slice(start, end.index));
    const after = end.index + end[0].length;
    if (raw) result.push({ start, end: after, raw, sentence: documentsIn(raw) });
    start = after;
  }
  return result;
}

// Preserve the first source of each signal. A later positive instruction
// cannot cancel an earlier restriction, or turn a hint into permission.
function read(description: string) {
  const parts = clauses(description);
  const hasDocument = parts.some(part => /\b(?:LETTER|STATEMENT|EMAIL|CV)\b/.test(part.sentence));
  const rules = new Map<Signal, number>();
  let named = false;
  let suggestion = false;
  for (const [index, part] of parts.entries()) {
    const sentence = hasDocument ? listInstruction(part.raw, part.sentence) : part.sentence;
    if (!sentence) continue;
    const action = sentence.replace(submissionVerbs, "SEND");
    if (/\b(?:CV|applications)\b/.test(action) && excludesOtherRoute(action)) continue;
    const writing = /\b(?:LETTER|STATEMENT|EMAIL)\b/.test(sentence);
    const record = (signal: Signal | undefined) => {
      if (signal && !rules.has(signal)) rules.set(signal, index);
    };
    if (hasDocument && /^(?:you )?DONOT need to SEND one$/.test(action)) {
      record("optional");
      continue;
    }
    if (writing || /\bCV\b/.test(sentence)) {
      if (background(sentence)) continue;
      named ||= writing;
      const rule = instruction(sentence);
      record(rule);
      if (rule !== "unclear") continue;
      suggestion ||= writingHint(sentence);
    }
    // A bullet can introduce a restriction. It cannot detach a condition
    // or a refusal from its object and grant permission on its own.
    if (part.raw.includes("•") && /[^ •] *•.*[^ •]/.test(part.raw)) {
      for (const fragment of part.raw.split("•")) {
        if (!fragment.trim()) continue;
        const bullet = documentsIn(fragment);
        if (bullet !== sentence && !/\b(?:CV|LETTER|STATEMENT|EMAIL)\b/.test(bullet)) {
          record(otherConstraint(bullet, hasDocument));
        }
      }
    }
    record(otherConstraint(sentence, hasDocument, action));
  }
  return { rules, named, suggestion, parts };
}

export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  const { rules, named, suggestion } = read(description);
  const required = rules.has("required");
  const refused = rules.has("refused");
  const requested = required || suggestion || (!named && !refused && assessment === true);
  // Bulk writing needs to see authorship restrictions even if the employer
  // also gives conflicting instructions about which files to attach.
  if (rules.has("authorship")) return { requested, packets: "review", reason: "authorship" };
  if (required && (refused || rules.has("optional"))) return { requested, packets: "review", reason: "conflict" };
  for (const reason of ["delivery", "format", "response", "unclear"] as const) {
    if (rules.has(reason)) return { requested, packets: "review", reason };
  }
  if (required) return { requested: true, packets: "both" };
  if (requested) return { requested: true, packets: "review", reason: "assessment" };
  return { requested: false, packets: refused ? "cv" : "either" };
}

/** Only the details page needs the original wording. Never invent textual
 * evidence for an incomplete capture or an assessment-only warning. */
export function documentPassages(description: string, plan: AdvertDocuments) {
  const reason = plan.packets === "cv" ? "refused" : plan.packets === "review" ? plan.reason : null;
  if (!reason || reason === "incomplete" || reason === "length" || reason === "assessment") return [];
  const { parts, rules } = read(description);
  const sources: Signal[] = reason === "conflict" ? ["required", "refused", "optional"] : [reason];
  const wanted = new Set(sources.map(s => rules.get(s)));
  return parts.flatMap(({ start, end }, index) => {
    if (!wanted.has(index)) return [];
    const text = description.slice(start, end);
    return [{ start: start + text.length - text.trimStart().length, end }];
  });
}
