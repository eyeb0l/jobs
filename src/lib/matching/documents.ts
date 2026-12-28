/** Both workers always attach a CV. A writing hint alone cannot settle what
 * the advert permits, or whether the form can take that combination. */
type Constraint = "unclear" | "delivery" | "format";
export type AdvertDocuments =
  | { requested: true; packets: "both" }
  | { requested: false; packets: "cv" | "either" }
  | { requested: boolean; packets: "review"; reason: Constraint | "conflict" | "assessment" | "incomplete" };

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
  if (plan.reason === "conflict") return "The advert gives conflicting cover letter instructions.";
  if (plan.reason === "delivery") return "Check how and where the employer accepts applications.";
  if (plan.reason === "format") return "Check the length or format the employer asks for.";
  if (plan.reason === "assessment") return "Check the original advert for a possible letter or statement request.";
  return plan.requested ? "Check the requested letter or statement against the advert before applying."
    : "Check the advert’s document instructions before applying.";
}

// Introduce tokens only after lowercasing, preserving subjects and negation.
// Line wrapping does not delimit a condition or separate it from its subject.
function normalise(description: string) {
  return description.normalize("NFKD").toLowerCase().replace(/[\p{M}\u00ad\u200b]/gu, "")
    .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-").replace(/\s+/g, " ")
    .replace(/\bc\.v\.(?:'s|s)?(?=\W|$)|\b(?:cv'?s?|curricul(?:um|a) vitae|resumes?)\b/g, "CV")
    .replace(/\b(?:cover(?:ing)?[ -]?(?:letters?|notes?|messages?)|letters? of (?:application|interest|intent|introduction|motivation)|(?:application|motivation(?:al)?) letters?)\b/g, "LETTER")
    .replace(/\b(?:(?:application|supporting|personal|cover(?:ing)?|motivation(?:al)?)[ -]statements?|statements? (?:of (?:interest|suitability|motivation|support)|in support))\b/g, "STATEMENT")
    .replace(/\b(?:send|submit|upload|provide|attach|include|enclose|supply|add)\b/g, "SEND")
    .replace(/\b(?:do not|don't|must not|mustn't|should not|shouldn't|cannot|can't)\b/g, "DONOT")
    .replace(/\b(?:up[- ]to[- ]date|current|updated) (?=CV)/g, "")
    .replace(/\b(?:brief|short) (?=LETTER|STATEMENT)/g, "")
    .replace(/\b(?:a|an|any|your|their|the) (?=(?:optional )?(?:CV|LETTER|STATEMENT)\b)/g, "");
}

const applicantPrefix = /^(?:you|your application|(?:all )?(?:applicants|candidates|applications)) (?:must |should |are (?:asked|required) to |(?=SEND |DONOT |may |apply with ))/;
const writtenAction = /^(?:write|answer|explain|describe|outline|tell us|set out|state|specify|indicate)\b/;
const responseSubject = /\b(?:us|your|their|(?:why|how|what) (?:you|they)|criteria|suitability|(?:brief|short|written) (?:account|summary|answer|response)|(?:the|these|our|following|screening|application) questions?)\b/;
const material = /\b(?:documents?|forms?|questionnaires?|statements?|references?|portfolios?|videos?|samples?|showreels?|certificates?|transcripts?|written (?:answers?|responses?)|screening questions?)\b/;
const delivery = /\b(?:e-?mail|by post|in person|address|portal|website|link|directly|via|through|elsewhere|careers (?:site|page)|qr code)\b/;
const applying = /\b(?:apply|applying|applications?|submissions?)\b/;
const restriction = /\b(?:no|DONOT|not|unable|without|reject\w*|disqualif\w*|ignor\w*|instead|never|won't|refus\w*|only|forbidden|prohibited|banned)\b/;
const duty = /\b(?:must|should|require[ds]?|request|mandatory|need|expect|bring|complete|essential|ask for|compulsory)\b/;
const format = /\b(?:pdfs?|docx?|file size|word format|(?:word|page|character) (?:limit|count)|maximum length)\b|\b(?:\d+|one|two|a|single)[ -](?:a4 )?(?:words?|pages?|characters?)\b/;

// Leave unresolved references for a person. Ignore numeric durations and
// demonstrative adjectives ("this role") without inferring an antecedent.
function followUp(s: string, obligation: boolean) {
  if (/^(?:unless|except|only if|only for)\b|\b(?:it|one|them) (?:if|unless)\b/.test(s)) return true;
  if (!obligation) return false;
  return /\b(?:one(?![- ](?:years?|months?|weeks?|days?|weekends?|hours?)\b)|them|theirs|others|other (?:applicants|candidates)|do so|everyone else)\b/.test(s)
    || /\b(?:this|it) (?:applies|does|must|should|needs?|will|is(?! \w+ that))\b/.test(s)
    || /\b(?:SEND|without|require|request|need|expect|bring|complete) (?:it|this)\b/.test(s)
    || /\b(?:internal|external) (?:candidates|applicants) only$/.test(s);
}

// Check instructions outside the document sentence too. A familiar action
// is neutral only when the whole sentence describes the supported route.
function otherConstraint(s: string, hasDocument: boolean): Constraint | undefined {
  if (/^(?:please )?(?:apply (?:online|through this site)|complete the online application|use the apply button to SEND your application)$/.test(s)) return;
  // Duties can also start with an imperative. "Write SQL" asks for no submission.
  const directed = /^(?:please(?! note )|kindly|SEND|e-?mail|to apply|how to apply)\b/.test(s)
    || (writtenAction.test(s.replace(applicantPrefix, "")) && responseSubject.test(s));
  const application = applying.test(s);
  const restricted = restriction.test(s);
  const obligation = restricted || duty.test(s) || /\bSEND\b/.test(s);
  const action = /\b(?:must|should|need to|required to|asked to|please|kindly|also) SEND\b/.test(s);
  if ((application || directed || restricted) && delivery.test(s)) return "delivery";
  if (/\b(?:message (?:field|box)|SEND (?:it )?to|DONOT apply|apply at)\b/.test(s)) return "delivery";
  if (format.test(s) || (hasDocument && /\bpage (?:must|should)\b/.test(s))) return "format";
  if (directed || action || /\b(?:letters?|cover(?:ing)? e-?mails?)\b/.test(s)) return "unclear";
  if (application && (obligation || /\b(?:your application|to apply|when applying)\b/.test(s))) return "unclear";
  if (restricted && /\b(?:ai|artificial intelligence|chatgpt|automated|without assistance|attachments?|files?)\b/.test(s)) return "unclear";
  if (obligation && material.test(s)) return "unclear";
  if (/\bbe (?:included|submitted|attached|uploaded)\b/.test(s)) return "unclear";
  if (hasDocument && followUp(s, obligation)) return "unclear";
}

// Only strip framing that cannot change the subject or the scope of a
// refusal. Keep conjunctions until the entire object has been recognised.
function instructionText(sentence: string) {
  return sentence.replace(/^(?:location|closing date|hours|salary): [a-z0-9£-]+, /, "")
    .replace(/^(?:(?:how )?to apply|for this (?:role|post|position))[:,]? /, "")
    .replace(/^(?:please |kindly )?(?:note (?:that )?)?/, "")
    .replace(applicantPrefix, "")
    .replace(/^(?:please |simply )/, "").replace(/(?:,? please| for this (?:role|post|job))$/, "")
    .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
    .replace(/^(?:SEND(?: us)?|apply(?: now)? with|we (?:require|need|request)) (?:both )?/, "ASK ")
    .replace(/\b(?:mandatory|essential)\b/g, "required");
}

// Reduce both voices to the same object. Rejecting a letter, rejecting
// applicants WITH a letter and rejecting those WITHOUT one are distinct.
function rejectedObject(s: string) {
  const refusal = s.match(/^(?:we )?(?:(?:will )?(?:reject|ignore)|(?:DONOT|will not|are unable to) (?:consider|accept|shortlist|review|read)) (.+)$/)
    ?? s.match(/^(.+) (?:will be (?:rejected|ignored)|(?:will not be|(?:is|are) not) (?:accepted|considered|shortlisted|reviewed|read))$/);
  return refusal?.[1] ?? s.match(/^no (applications .+) will be (?:considered|accepted)$/)?.[1];
}

// A ban on postal or agency CVs does not restrict a direct online applicant.
// Strip a route only when the whole remaining instruction rejects that route.
function excludesOtherRoute(s: string) {
  if (/^no (?:recruitment )?agency CV$/.test(s)) return true;
  const plain = s.replace(/ (?:by (?:e-?mail|post)|(?:from|through|via) (?:an? )?(?:recruitment )?agenc(?:y|ies))\b/, "");
  if (plain === s) return false;
  return plain === "DONOT SEND CV" || /^(?:CV|applications)$/.test(rejectedObject(plain) ?? "");
}

function applicationDecision(s: string) {
  const refusal = rejectedObject(s.replace(/ at this stage$/, ""));
  const acceptance = s.match(/^we (?:accept|welcome|consider) (.+)$/)
    ?? s.match(/^(.+) will (?:still )?be (?:accepted|considered)$/);
  const object = refusal ?? acceptance?.[1];
  if (!object) return;
  if (refusal && object === "LETTER") return "refused";
  const group = object.match(/^(?:applications|applicants) (?:that |which |who )?(.+)$/)?.[1];
  if (group && /^(?:without|with no|lacking|missing|lack|DONOT SEND|(?:fail|forget) to SEND|(?:are )?unaccompanied by) LETTER$/.test(group)) {
    return refusal ? "required" : "optional";
  }
  if (refusal && group && /^(?:with|SEND) LETTER$/.test(group)) return "refused";
}

function instruction(sentence: string) {
  const s = instructionText(sentence);
  const outcome = applicationDecision(s);
  if (outcome) return outcome;
  // Only an affirmative request can treat the objects as an unordered pair.
  const request = s.replace(/\b(CV|LETTER) (?:and|with|along with|together with) (CV|LETTER)\b/,
    (phrase, first, second) => first === second ? phrase : "PAIR");
  if (/^(?:ASK CV(?: to apply)?|CV (?:is )?required)$/.test(request)) return "neutral";
  if (/^ASK (?:LETTER|PAIR)(?: to apply)?$/.test(request)
    || /^(?:LETTER|PAIR) (?:(?:is|are) (?:also )?)?required(?: with CV)?$/.test(request)
    || /^(?:only applications with LETTER will be (?:considered|accepted)|applications will only be (?:accepted|considered) (?:if accompanied by|with) LETTER)$/.test(s)
    || /^(?:DONOT SEND CV without LETTER|CV must be accompanied by LETTER|LETTER must accompany CV|no LETTER (?:= )?no (?:application|interview|job))$/.test(s)) return "required";
  if (/^(?:(?:ASK |we accept )?CV only|only (?:SEND )?CV(?: is required)?)$/.test(s)
    || /^(?:ASK )?CV (?:without|not|no|instead of|rather than|in place of) LETTER$/.test(s)) return "refused";

  // A complete CV demand can precede an independent letter instruction.
  // A bare "CV and ..." can share a predicate, so it must stay intact.
  const letter = s.replace(/^(?:ASK CV|CV (?:is )?required) (?:and |but |- )?/, "");
  if (letter !== s && /^(?:we )?(?:will not|DONOT) /.test(letter) && rejectedObject(letter) === "LETTER") return "refused";
  if (/^(?:no LETTER|DONOT SEND LETTER)$/.test(letter)) return "refused";
  if (/^LETTER (?:is |are )?optional(?: for all (?:candidates|applicants))?$/.test(letter)
    || /^(?:may SEND LETTER|optional LETTER|if you wish LETTER)$/.test(letter)
    || /^no LETTER (?:is )?(?:required|needed|necessary)$/.test(letter)
    || /^LETTER (?:(?:is|are) not|isn't|aren't) (?:required|necessary|needed)$/.test(letter)
    || /^LETTER (?:does not|DONOT) need to be (?:included|submitted|attached)$/.test(letter)
    || /^(?:(?:there is )?no need to SEND|(?:we )?DONOT (?:need to SEND|require|need)) LETTER$/.test(letter)) return "optional";
  return "unclear";
}

// A person may need to write a specific response. Reuse the same grammar to
// recognise a statement, but never let that reading authorise an attachment.
function writingHint(sentence: string) {
  const text = sentence.replace(/\bSTATEMENT\b/g, "LETTER");
  return text.split(/\b(?:but|however)\b|, (?=not |no )/).some(part => {
    if (!/\bLETTER\b/.test(part)) return false;
    if (instruction(part.trim()) === "required") return true;
    if (/\b(?:DONOT|no|not|isn't|aren't|may|can|instead|rather|unable|without|if|unless)\b/.test(part)) return false;
    if (/\b(?:optional LETTER|LETTER (?:is |are )?\(?optional|for (?:the |an )?optional)\b/.test(part)) return false;
    return /\b(?:SEND|e-?mail|require|need|apply with|ask for|accompanied by) (?:both )?(?:CV (?:and|with) )?LETTER\b/.test(part)
      || /\bLETTER (?:is |are )?(?:required|mandatory|essential)\b/.test(part);
  });
}

// A complete instruction and a wider writing hint have different authority.
// Combining evidence is order-independent. A later rule cannot cancel a hold.
export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  const text = normalise(description);
  const named = /\b(?:LETTER|STATEMENT)\b/.test(text);
  const hasDocument = named || /\bCV\b/.test(text);
  const rules = new Set<ReturnType<typeof instruction> | Constraint>();
  let suggestion = false;
  for (const part of text.split(/[.!;]+/)) {
    const sentence = part.trim();
    if (!sentence || excludesOtherRoute(sentence)) continue;
    if (/\b(?:CV|LETTER|STATEMENT)\b/.test(sentence)) {
      const rule = instruction(sentence);
      rules.add(rule);
      if (rule !== "unclear") continue;
      suggestion ||= writingHint(sentence);
    }
    const limit = otherConstraint(sentence, hasDocument);
    if (limit) rules.add(limit);
  }
  const required = rules.has("required");
  const refused = rules.has("refused");
  if (required && (refused || rules.has("optional"))) return { requested: true, packets: "review", reason: "conflict" };
  const requested = required || suggestion || (!named && !refused && assessment === true);
  for (const reason of ["delivery", "format", "unclear"] as const) {
    if (rules.has(reason)) return { requested, packets: "review", reason };
  }
  if (required) return { requested: true, packets: "both" };
  if (requested) return { requested: true, packets: "review", reason: "assessment" };
  return { requested: false, packets: refused ? "cv" : "either" };
}
