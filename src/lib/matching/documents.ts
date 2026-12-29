import { excludesExtras, excludesOtherRoute, instruction, possibleLetter } from "./document-instructions";
import { advertText, documentsIn, background, boardRoute, otherConstraint, informational, submissionVerbs, writingRule, type Constraint } from "./advert-clauses";

/** Both workers always attach a CV. Preserve a ban on letters separately
 * so the tracker cannot infer one even if a different rule stops the form. */
export type AdvertDocuments =
  | { requested: true; letterRefused: false; packets: "both" }
  | { requested: false; letterRefused: true; packets: "cv" }
  | { requested: false; letterRefused: false; packets: "either" }
  | { requested: boolean; letterRefused: boolean; packets: "review"; reason: Constraint | "conflict" | "assessment" | "incomplete" | "length" };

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
  const request = plan.requested ? " Check the requested letter or statement against the original advert." : "";
  if (plan.reason === "incomplete") return "Incomplete advert." + request;
  if (plan.reason === "length") return "Assessment and drafting only see the start of this long advert." +
    (request || " Check the full text before applying.");
  if (plan.reason === "conflict") return "The advert gives conflicting cover letter instructions.";
  if (plan.reason === "delivery") return plan.requested
    ? "Check how to apply and whether you need to write a letter or statement."
    : "Check how and where the employer accepts applications.";
  if (plan.reason === "response" && !plan.requested) return "Check for a specific answer or declaration before applying.";
  if (plan.reason === "authorship") return "Check the employer’s rules on AI and outside help before drafting anything." + request;
  if (plan.reason === "format") return plan.requested
    ? "Check the letter or statement instructions and any length or format limits."
    : "Check the length or format the employer asks for.";
  if (plan.reason === "assessment") return "Check the original advert for a possible letter or statement request.";
  return plan.requested ? "Check the requested letter or statement against the advert before applying."
    : "Check the advert’s document instructions before applying.";
}

// Structured and visible pages can express the same list with bullets,
// line breaks or spaces. Discard only recognised job attributes at the
// start of a sentence. Keep any condition attached to its object.
const rolePrefix = /^(?:(?:requirements|benefits|about the role|(?:full|paid|on-the-job) training|(?:part|full)[ -]time|(?:flexible|weekend|evening|shift) (?:hours|work|shifts)|\d+ hours(?: per week)?) )+/;

type Signal = ReturnType<typeof instruction>["rule"] | Constraint | "writing";
const namedDocument = /\b(?:CV|LETTER|STATEMENT|EMAIL)\b/;
const groupQualifier = /^(?:(?:this(?: rule| instruction)?|the above) (?:(?:only )?applies (?:only )?to|does not apply to|is (?:only )?for) |(?:only )?for |except (?:for )?)?(?:internal|external|existing|returning|new) (?:staff|employees|applicants|candidates)(?: only)?$/;

// Keep offsets in the original text. Normalising accents, spaces or document
// names changes string lengths and would highlight the wrong words.
const boundary = /[!;！；]+|[.．](?=[\s•▪●]|$)|$/gu;
function clauses(description: string) {
  const result = [];
  let start = 0;
  // A board can wrap either initial in C.V. or A.I. Mask the full stops
  // only while locating boundaries, preserving the original UTF-16 offsets.
  const masked = description.replace(/\b(?:c\.\s*v|a\.\s*i)\.?(?=s?\b|\W|$)/gi, match => match.replaceAll(".", " "));
  for (const end of masked.matchAll(boundary)) {
    const raw = advertText(description.slice(start, end.index));
    const after = end.index + end[0].length;
    if (raw) result.push({ start, end: after, source: raw, sentence: documentsIn(raw) });
    start = after;
  }
  return result;
}

// Preserve the first source of each signal. A later positive instruction
// cannot cancel an earlier restriction, or turn a hint into permission.
function parse(description: string) {
  const parts = clauses(description);
  const hasDocument = parts.some(part => namedDocument.test(part.sentence));
  const separateUpload = parts.find(({ sentence }) =>
    /^(?:(?:please |you (?:must|should) )?(?:send|submit|attach|upload) LETTER|LETTER (?:must|should) be (?:sent|submitted|attached|uploaded)) (?:separately|as a separate (?:file|attachment|document|pdf))$/.test(sentence));
  const rules = new Map<Signal, number>();
  let overridesAssessment = false;
  let unclassifiedLetter = false;
  let cvOnlyList: number | undefined;
  let inRequiredList = false;
  for (const [index, part] of parts.entries()) {
    const sentence = namedDocument.test(part.sentence) ? part.sentence.replace(rolePrefix, "") : part.sentence;
    const prior = parts[index - 1]?.sentence;
    if (!sentence || informational(sentence, prior)) continue;
    const action = sentence.replace(/\bdata (?:may )?include\b/g, "data contains").replace(submissionVerbs, "SEND");
    const record = (signal: Signal | undefined) => {
      if (signal && !rules.has(signal)) rules.set(signal, index);
    };
    // An authorship restriction also controls bulk drafting. Evaluate it
    // independently of the document and route recognised in this clause.
    record(writingRule(action, prior));
    // A written answer may be the statement itself. A simple screening
    // question still only triggers the narrower response warning.
    if (/(?:^|\? )(?:please )?write your (?:answer|response) (?:yourself|in your own words)\b/.test(action)) {
      record("writing");
      record("response");
    }
    // In "Attach the following: 1. CV 2. Covering letter" the full
    // stops delimit clauses. Retain the prompt, never authorise the list.
    if (inRequiredList && /^(?:CV|LETTER|STATEMENT|EMAIL)\b/.test(action)) {
      if (/^(?:LETTER|STATEMENT|EMAIL)(?: [2-9])?$/.test(action)) record("writing");
      inRequiredList = / [2-9]$/.test(action);
    } else {
      inRequiredList = /(?:^|to be considered,? )(?:please )?(?:SEND|we require) the following(?: documents| to your (?:online )?application)?:? 1$/.test(action);
      if (inRequiredList) record("unclear");
    }
    if (/\b(?:CV|applications)\b/.test(action) && excludesOtherRoute(action)) continue;
    const scoped = groupQualifier.test(parts[index + 1]?.sentence ?? "");
    if (excludesExtras(action)) {
      record(!scoped && cvOnlyList === index - 1 ? "refused" : "unclear");
      continue;
    }
    // "Send both" is redundant only after a known, compulsory pair.
    if (prior?.includes("CV") && prior.includes("LETTER") &&
        /^(?:click apply(?: now)? to |please )?SEND both(?: documents)?(?: to us| HERE)?$/.test(boardRoute(action))) {
      if (rules.get("required") !== index - 1) {
        record("writing");
        record("unclear");
      }
      continue;
    }
    // A pronoun can carry a writing request across a sentence boundary.
    // It is a prompt to read the instruction, never permission to attach.
    const previous = prior && groupQualifier.test(prior) ? parts[index - 2]?.sentence : prior;
    if (previous && /\b(?:LETTER|STATEMENT)\b/.test(previous) &&
        /^(?:otherwise,? |please |(?:(?:(?:external|new|other) )?(?:applicants|candidates)|others|everyone else) (?:must|should|are (?:required|asked) to) )SEND (?:one|that (?:letter|statement)(?: (?:together )?with CV)?)(?: for the [\w-]+ (?:role|post|scheme))?$/.test(action)) {
      record("writing");
      record("unclear");
      continue;
    }
    if (hasDocument && /^(?:you )?DONOT need to SEND one$/.test(action)) {
      record("optional");
      continue;
    }
    // A background mention explains the document, not every other action
    // on the same line. Still check for delivery, anonymity and extra tasks.
    if (namedDocument.test(sentence) && !background(sentence)) {
      const { rule, writing, suggested, refused } = instruction(sentence, action, part.source);
      if (!scoped && rule === "neutral" && !writing) cvOnlyList = index;
      // A heading can run into a CV-only instruction. A condition or
      // addressee can leave a genuine request for other applicants.
      overridesAssessment ||= writing || (
        parts.length === 1 && /^(?:location|job title): [a-z -]+ please SEND CV (?:only|alone)$/.test(action)
        && !/\b(?:if|unless|for|internal|external|current|existing|returning|staff|applicants?|candidates?)\b/.test(action)
      );
      if (suggested || part === separateUpload || (scoped && rule === "required")) record("writing");
      // A separate upload explains a restriction inside the CV. A ban
      // on the whole application still takes precedence.
      if (!scoped && refused && !(separateUpload && sentence === "CV DONOT include LETTER")) record("refused");
      record(scoped ? "unclear" : rule);
      if (rule !== "unclear") continue;
    }
    const constraint = otherConstraint(sentence, hasDocument, action);
    if (constraint && possibleLetter(action)) unclassifiedLetter = true;
    record(constraint);
  }
  return { rules, overridesAssessment: overridesAssessment && !unclassifiedLetter, parts };
}

// Queue checks repeatedly reload the same advert. Reuse only the text analysis,
// never an assessment, attachment decision or the caller's mutable result.
// Keep at most one ordinary-sized advert, including its original offsets.
let last: { description: string; analysis: ReturnType<typeof parse> } | undefined;

function read(description: string) {
  if (last?.description === description) return last.analysis;
  const analysis = parse(description);
  last = description.length <= 16_384 ? { description, analysis } : undefined;
  return analysis;
}

export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  const { rules, overridesAssessment } = read(description);
  const required = rules.has("required");
  const letterRefused = rules.has("refused");
  const requested = required || rules.has("writing") || (!overridesAssessment && !letterRefused && assessment === true);
  const review = { requested, letterRefused, packets: "review" } as const;
  // Bulk writing needs to see authorship restrictions even if the employer
  // also gives conflicting instructions about which files to attach.
  if (rules.has("authorship")) return { ...review, reason: "authorship" };
  if (required && (letterRefused || rules.has("optional"))) return { ...review, reason: "conflict" };
  for (const reason of ["delivery", "format", "response", "unclear"] as const) {
    if (rules.has(reason)) return { ...review, reason };
  }
  if (required) return { requested: true, letterRefused: false, packets: "both" };
  if (requested) return { ...review, reason: "assessment" };
  if (letterRefused) return { requested: false, letterRefused, packets: "cv" };
  return { requested: false, letterRefused, packets: "either" };
}

/** Only the details page needs the original wording. Never invent textual
 * evidence for an incomplete capture or an assessment-only warning. */
export function documentPassages(description: string, plan: AdvertDocuments) {
  const reason = plan.packets === "cv" ? "refused" : plan.packets === "review" ? plan.reason : null;
  if (!reason || reason === "incomplete" || reason === "length" || reason === "assessment") return [];
  const { parts, rules } = read(description);
  const sources: Signal[] = reason === "conflict" ? ["required", "refused", "optional"] : [reason];
  // The limit or delivery route can be in a different paragraph from
  // the writing task. Link to both so the applicant can check the scope.
  if (reason === "delivery" || reason === "format" || reason === "authorship") sources.push("required", "writing", "refused");
  if (reason === "format") sources.push("response");
  if (reason === "unclear" || reason === "response") sources.push("writing", "refused");
  const wanted = new Set(sources.map(s => rules.get(s)));
  return parts.flatMap(({ start, end }, index) => {
    if (!wanted.has(index)) return [];
    const text = description.slice(start, end);
    return [{ start: start + text.length - text.trimStart().length, end }];
  });
}
