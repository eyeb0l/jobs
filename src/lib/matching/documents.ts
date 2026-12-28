import { advertText, documentsIn, applicantPrefix, background, deadline, otherConstraint, submissionVerbs, type Constraint } from "./advert-clauses";

/** Both workers always attach a CV. A writing hint alone cannot settle what
 * the advert permits, or whether the form can take that combination. */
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
  if (plan.reason === "response" && !plan.requested) return "Check for a specific answer or declaration before applying.";
  if (plan.reason === "authorship") return "Check the employer’s rules on AI and outside help before drafting anything.";
  if (plan.reason === "format") return "Check the length or format the employer asks for.";
  if (plan.reason === "assessment") return "Check the original advert for a possible letter or statement request.";
  return plan.requested ? "Check the requested letter or statement against the advert before applying."
    : "Check the advert’s document instructions before applying.";
}

// Only strip framing that cannot change the subject or the scope of a
// refusal. Keep conjunctions until the entire object has been recognised.
function instructionText(sentence: string) {
  return sentence.replace(submissionVerbs, "SEND")
    .replace(/^interested\? /, "").replace(/^(?:location|closing date|hours|salary): [a-z0-9£-]+, /, "")
    .replace(/^(?:(?:how )?to apply(?: in confidence)?|for this (?:role|post|position)|what to SEND|what do i need to SEND\?|closing date)[:,]? /, "")
    .replace(/^(?:please |kindly )?(?:note (?:that )?)?/, "")
    .replace(/^(?:use the link below and |we ask that )/, "").replace(applicantPrefix, "")
    .replace(/^(?:please |simply )/, "").replace(/(?:,? please| for this (?:role|post|job))$/, "")
    .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
    .replace(/^(?:click|use) (?:the )?apply(?: now)?(?: button)?(?: below)? to (?:e-?mail|SEND) /, "SEND ")
    .replace(/^we (?:suggest|recommend) (?:sending|attaching|uploading|submitting) CV$/, "SEND CV")
    .replace(/^(?:SEND(?: us)?|apply(?: now| online)? (?:with|using)|we (?:require|need|request|ask for)) (?:both )?/, "ASK ")
    .replace(/ or (?:ring|call|contact|phone) (?:the (?:office|team)|us) for (?:a )?(?:confidential|informal) (?:chat|discussion)(?: about the (?:role|post))?$/, "")
    .replace(/^ASK (.+) (?:using|via) (?:the )?(?:apply(?: now)?(?: button)?|button|link)(?: below)?$/, "ASK $1")
    .replace(/ (?:when you apply|to apply|in the first instance)$/, "")
    .replace(/\b(?:mandatory|essential|compulsory)\b/g, "required")
    .replace(/ (?:entirely|completely|strictly) optional\b/g, " optional")
    .replace(/ (required|optional) for all (?:applicants|candidates)$/, " $1");
}

// Reduce both voices to the same object. Rejecting a letter, rejecting
// applicants WITH a letter and rejecting those WITHOUT one are distinct.
function rejectedObject(s: string) {
  const refusal = s.match(/^(?:(?:we|the (?:selection |hiring )?panel) )?(?:(?:will )?(?:reject|ignore)|(?:DONOT|will not|won't|are unable to) (?:consider|accept|shortlist|review|read)) (.+)$/)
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
  if (refusal && group && /^(?:with|containing|including|SEND) LETTER$/.test(group)) return "refused";
}

function instruction(sentence: string) {
  const raw = instructionText(sentence);
  const outcome = applicationDecision(raw);
  const s = /^(?:ASK |(?:CV|LETTER).+ must (?:reach|be))/.test(raw) ? raw.replace(deadline, "") : raw;
  if (outcome) return outcome;
  // Only an affirmative request can treat the objects as an unordered pair.
  const request = s.replace(/\b(CV|LETTER) (?:and|&|plus|with|along with|together with) (CV|LETTER)\b/,
    (phrase, first, second) => first === second ? phrase : "PAIR");
  if (/^(?:ASK CV|CV (?:is )?required)$/.test(request)) return "neutral";
  if (/^CV is (?:sufficient|enough)(?: to get (?:started|things moving))?$/.test(s)) return "neutral";
  if (/^ASK CV to be considered(?: for (?:one of )?(?:our|the) (?:roles|vacancies|position))?$/.test(s)) return "neutral";
  if (/^ASK (?:LETTER|PAIR)$/.test(request)
    || /^(?:LETTER|PAIR) must (?:reach us|be (?:received|submitted|uploaded|attached|included))$/.test(request)
    || /^(?:LETTER|PAIR) (?:(?:is|are) (?:also )?)?required(?: with CV)?$/.test(request)
    || /^(?:only applications with LETTER will be (?:considered|accepted)|applications will only be (?:accepted|considered) (?:if accompanied by|with) LETTER)$/.test(s)
    || /^(?:DONOT SEND CV without LETTER|CV must be accompanied by LETTER|LETTER must accompany CV|no LETTER(?:\?| =)? no (?:application|interview|job)(?: for you)?)$/.test(s)) return "required";
  if (/^(?:(?:ASK |we accept )?CV only|(?:ASK )?only (?:SEND )?CV(?: is required)?)$/.test(s)
    || /^(?:ASK )?CV (?:without|not|no|instead of|rather than|in place of) LETTER$/.test(s)) return "refused";

  // A complete CV demand can precede an independent letter instruction.
  // A bare "CV and ..." can share a predicate, so it must stay intact.
  const letter = s.replace(/^(?:ASK CV|CV (?:is )?required) (?:and |but |- )?/, "");
  if (letter !== s && /^(?:we )?(?:will not|DONOT) /.test(letter) && rejectedObject(letter) === "LETTER") return "refused";
  if (/^(?:no LETTER|DONOT SEND LETTER|leave LETTER blank)$/.test(letter)
    || /^LETTER (?:DONOT|must not) be (?:submitted|included|attached)(?: with (?:this|your) application)?$/.test(letter)) return "refused";
  if (/^LETTER (?:is |are )?optional(?: and will not affect (?:shortlisting|your application))?$/.test(letter)
    || /^LETTER is (?:(?:very )?welcome but |purely )optional$/.test(letter)
    || /^no LETTER\? no problem$/.test(letter)
    || /^LETTER can be (?:helpful|useful)(?: when \w+ \w+)? but (?:including|sending|attaching) one is optional$/.test(letter)
    || /^(?:may SEND LETTER|optional LETTER|if you wish LETTER|LETTER is up to you)$/.test(letter)
    || /^there is no requirement for LETTER$/.test(letter)
    || /^no LETTER (?:is )?(?:required|needed|necessary)$/.test(letter)
    || /^LETTER (?:(?:is|are) not|isn't|aren't) (?:required|necessary|needed)$/.test(letter)
    || /^LETTER (?:does not|DONOT) need to be (?:included|submitted|attached)$/.test(letter)
    || /^(?:(?:there is )?no need to SEND|(?:we )?DONOT (?:need to SEND|require|need)) LETTER$/.test(letter)) return "optional";
  return "unclear";
}

// A person may need to write a specific response. Reuse the same grammar to
// recognise a statement, but never let that reading authorise an attachment.
function writingHint(sentence: string) {
  const text = sentence.replace(submissionVerbs, "SEND").replace(/\b(?:STATEMENT|EMAIL)\b/g, "LETTER");
  return text.split(/\b(?:but|however)\b|, (?=not |no )/).some(part => {
    if (!/\bLETTER\b/.test(part)) return false;
    if (instruction(part.trim()) === "required") return true;
    if (/\b(?:optional LETTER|LETTER (?:is |are )?\(?optional|for (?:the |an )?optional)\b/.test(part)) return false;
    const before = part.slice(0, part.indexOf("LETTER"));
    if (/\b(?:DONOT|no|not|isn't|aren't|may|can|rather|unable|without|if|unless)\b/.test(before)) return false;
    return /\b(?:SEND|e-?mail|return|require|need|apply(?: \S+){0,5} with|ask for|accompanied by|application is by)\b/.test(before)
      || /\b(?:use|assess|score|mark) LETTER to\b/.test(part)
      || /\bLETTER (?:is |are )?(?:required|mandatory|essential|must|application)\b/.test(part);
  });
}

// A complete instruction and a wider writing hint have different authority.
// Combining evidence is order-independent. A later rule cannot cancel a hold.
export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  const parts = advertText(description).split(/[.!;]+/);
  const sentences = parts.map(documentsIn);
  const hasDocument = sentences.some(sentence => /\b(?:LETTER|STATEMENT|EMAIL|CV)\b/.test(sentence));
  let named = false;
  const rules = new Set<ReturnType<typeof instruction> | Constraint>();
  let suggestion = false;
  for (const [index, sentence] of sentences.entries()) {
    if (!sentence || excludesOtherRoute(sentence.replace(submissionVerbs, "SEND"))) continue;
    if (/\b(?:LETTER|STATEMENT|EMAIL|CV)\b/.test(sentence) && background(sentence)) continue;
    const writing = /\b(?:LETTER|STATEMENT|EMAIL)\b/.test(sentence);
    named ||= writing;
    if (hasDocument && /^(?:you )?DONOT need to SEND one$/.test(sentence.replace(submissionVerbs, "SEND"))) {
      rules.add("optional");
      continue;
    }
    if (writing || /\bCV\b/.test(sentence)) {
      const rule = instruction(sentence);
      rules.add(rule);
      if (rule !== "unclear") continue;
      suggestion ||= writingHint(sentence);
    }
    // A bullet can introduce an extra instruction. It cannot give permission
    // by separating a condition or a refusal from what follows it.
    if (parts[index].includes("•")) {
      for (const fragment of parts[index].split("•")) {
        if (!fragment.trim()) continue;
        const bullet = documentsIn(fragment);
        if (bullet === sentence || /\b(?:CV|LETTER|STATEMENT|EMAIL)\b/.test(bullet)) continue;
        const limit = otherConstraint(bullet, hasDocument);
        if (limit) rules.add(limit);
      }
    }
    const limit = otherConstraint(sentence, hasDocument);
    if (limit) rules.add(limit);
  }
  const required = rules.has("required");
  const refused = rules.has("refused");
  if (required && (refused || rules.has("optional"))) return { requested: true, packets: "review", reason: "conflict" };
  const requested = required || suggestion || (!named && !refused && assessment === true);
  for (const reason of ["authorship", "delivery", "format", "response", "unclear"] as const) {
    if (rules.has(reason)) return { requested, packets: "review", reason };
  }
  if (required) return { requested: true, packets: "both" };
  if (requested) return { requested: true, packets: "review", reason: "assessment" };
  return { requested: false, packets: refused ? "cv" : "either" };
}
