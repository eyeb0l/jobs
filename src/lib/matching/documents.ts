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

// Consume only recognised framing, anchored to the ends of the instruction.
// A condition, different channel, or third object must survive this step.
const heading = /^(?:(?:how )?to apply(?: in confidence)?|(?:how do i|ready to) apply\?|interested\?|applications(?= CV (?:is |required))|(?:our )?(?:application|recruitment|hiring) (?:process|requirements)|(?:first step|stage (?:one|1))|the first step is to|for your application to go forward|when (?:you apply|applying)(?: below)?|for this (?:role|post|position|vacancy|round of recruitment)|at this stage|to get started|to be considered|what to SEND|what do i need to SEND\?|closing date) (?:(?:-|:) )?/;
const button = /\b(?:the )?(?:online )?(?:(?:apply(?: now)? )?(?:button|link))(?: (?:above|below|provided|on this page))?\b/g;
const requestVerb = /^(?:SEND(?: us| in)?|drop us|apply(?: here| below| now| online)? (?:with|using)|we (?:require|need|request|ask for)|(?:apply|start your application) by (?:sending|uploading|submitting|forwarding|attaching)) (?:both )?/;

function instructionText(sentence: string) {
  return sentence.replace(submissionVerbs, "SEND")
    .replace(/^(?:location|closing date|hours|salary): [a-z0-9£-]+, /, "")
    .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
    .replace(heading, "").replace(heading, "")
    .replace(/^(?:if you (?:want|would like) to (?:apply|be considered)|interested in joining us\?|if this sounds like (?:you|your (?:kind|sort) of (?:role|job))) /, "")
    .replace(/^(?:please |kindly )?(?:note (?:that )?)?/, "")
    .replace(button, "BUTTON")
    .replace(/^(?:click|use) BUTTON to e-?mail /, "SEND ")
    .replace(/^(?:(?:click|use|select) (?:BUTTON|apply(?: now)?)(?: here)? (?:to|and) |we ask that )/, "")
    .replace(/^(?:interested )?(?:applicants|candidates) are asked (not to )/, "$1")
    .replace(applicantPrefix, "").replace(/^(?:please |simply )/, "")
    .replace(/^(?:not to|refrain from) (?:SEND|including|sending|attaching) /, "DONOT SEND ")
    .replace(/^DONOT forget to SEND /, "SEND ")
    .replace(/^we (?:suggest|recommend) (?:sending|attaching|uploading|submitting) CV$/, "SEND CV")
    .replace(requestVerb, "ASK ")
    .replace(/(?: please| for this (?:role|post|job|vacancy))$/, "")
    .replace(/ or (?:ring|call|contact|phone) (?:the (?:office|team)|us) for (?:a )?(?:confidential|informal) (?:chat|discussion)(?: about the (?:role|post))?$/, "")
    .replace(/ (?:when (?:you apply|applying)|to apply|in the first instance)$/, "")
    .replace(/\b(?:mandatory|essential|compulsory)\b/g, "required")
    .replace(/ (?:entirely|completely|strictly) optional\b/g, " optional")
    .replace(/ (required|optional) for all (?:applicants|candidates)$/, " $1");
}

function requestObject(text: string) {
  if (!/^(?:ASK |(?:CV|LETTER).+ must (?:reach|be))/.test(text)) return text;
  return text.replace(/ for (?:consideration|a confidential discussion)$/, "").replace(deadline, "")
    .replace(/ (?:in confidence|here|below|today|too|via this (?:advert|listing)|through this page|(?:using|via|through) (?:BUTTON|apply(?: now)?(?: below)?))$/, "");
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
  if (/^no (?:(?:recruitment )?agency|agencies or third party) CV$/.test(s)) return true;
  if (/\bCV\b/.test(s) && !/\b(?:LETTER|STATEMENT|EMAIL|SEND|only|except|unless|applicants|apply|you|your|must)\b/.test(s)
    && /\b(?:will not accept|not authori[sz]ed to accept) CV\b.{0,100}\bfrom (?:recruiting|recruitment) agencies\b/.test(s)) return true;
  const plain = s.replace(/ (?:by (?:e-?mail|post)|(?:from|through|via) (?:an? )?(?:recruitment )?agenc(?:y|ies))\b/, "");
  if (plain === s) return false;
  return plain === "DONOT SEND CV" || /^(?:CV|applications)$/.test(rejectedObject(plain) ?? "");
}

function applicationDecision(s: string) {
  const refusal = rejectedObject(s.replace(/ (?:at this stage|until (?:the )?(?:second|next) stage)$/, ""));
  const acceptance = s.match(/^we (?:accept|welcome|consider) (.+)$/)
    ?? s.match(/^(.+) will (?:still )?be (?:accepted|considered)$/);
  const object = refusal ?? acceptance?.[1];
  if (!object) return;
  if (refusal && (object === "LETTER" || object === "applications containing anything other than CV")) return "refused";
  const group = object.match(/^(?:applications|applicants) (?:that |which |who )?(.+)$/)?.[1];
  if (group && /^(?:without|with no|lacking|missing|lack|DONOT SEND|(?:fail|forget) to SEND|(?:are )?unaccompanied by) LETTER$/.test(group)) {
    return refusal ? "required" : "optional";
  }
  if (refusal && group && /^(?:with|containing|including|SEND) LETTER$/.test(group)) return "refused";
}

function instruction(sentence: string) {
  const raw = instructionText(sentence);
  const outcome = applicationDecision(raw);
  const s = requestObject(raw);
  if (outcome) return outcome;
  // Only an affirmative request can treat the objects as an unordered pair.
  const request = s.replace(/\b(CV|LETTER) (?:and|&|plus|\+|with|along with|together with|as well as|accompanied by) (CV|LETTER)\b/,
    (phrase, first, second) => first === second ? phrase : "PAIR");
  if (/^(?:ASK CV(?: and complete the required fields)?|CV (?:is )?required)$/.test(request)) return "neutral";
  if (/^CV is (?:sufficient|enough)(?: to get (?:started|things moving))?$/.test(s)) return "neutral";
  if (/^ASK CV to be considered(?: for (?:one of )?(?:our|the) (?:roles|vacancies|position))?$/.test(s)) return "neutral";
  if (/^(?:ASK (?:LETTER|PAIR)|application documents PAIR)$/.test(request)
    || /^(?:LETTER|PAIR) must (?:reach us|be (?:received|submitted|uploaded|attached|included))$/.test(request)
    || /^(?:LETTER|PAIR) (?:(?:is|are) (?:also )?)?required(?: with CV)?$/.test(request)
    || /^(?:only applications with LETTER will be (?:considered|accepted)|applications will only be (?:accepted|considered) (?:if accompanied by|with) LETTER)$/.test(s)
    || /^(?:DONOT SEND CV without LETTER|CV must be accompanied by LETTER|LETTER must accompany CV|no LETTER(?:\?| =)? no (?:application|interview|job)(?: for you)?)$/.test(s)) return "required";
  if (/^(?:(?:ASK |we accept )?CV (?:only|alone|and nothing else)|(?:ASK )?only (?:SEND )?CV(?: is required| will be accepted)?)$/.test(s)
    || /^(?:ASK )?CV (?:without|not|no|instead of|rather than|in place of) LETTER$/.test(s)) return "refused";

  // A complete CV demand can precede an independent letter instruction.
  // A bare "CV and ..." can share a predicate, so it must stay intact.
  const letter = s.replace(/^(?:ASK CV|CV (?:is )?required) (?:and |but |- )?(?:please )?/, "");
  if (letter !== s && /^(?:we )?(?:will not|DONOT) /.test(letter) && rejectedObject(letter) === "LETTER") return "refused";
  if (/^if you see (?:a )?(?:box|field) for LETTER (?:please )?leave it (?:blank|empty)$/.test(letter)
    || /^(?:no LETTER|(?:omit|skip|DONOT SEND) LETTER(?: with CV| section)?|refrain from (?:including|sending|attaching) LETTER|leave LETTER(?: section| box)? (?:blank|empty))$/.test(letter)
    || /^LETTER (?:DONOT|must not) be (?:submitted|included|attached)(?: with (?:this|your) application| to applications)?$/.test(letter)) return "refused";
  if (/^(?:we accept )?CV with or without LETTER$/.test(s)
    || /^(?:you )?can apply with CV alone or SEND LETTER$/.test(s)
    || /^LETTER (?:is |are )?optional(?: and will not affect (?:shortlisting|your application))?$/.test(letter)
    || /^LETTER is (?:(?:very )?welcome but |purely )optional$/.test(letter)
    || /^no LETTER\? no problem$/.test(letter)
    || /^LETTER can be (?:helpful|useful)(?: when \w+ \w+)? but (?:including|sending|attaching) one is optional$/.test(letter)
    || /^(?:you )?(?:can|may) (?:skip|omit) LETTER(?: section)?(?: if you like)?$/.test(letter)
    || /^LETTER (?:is |are )?welcome$/.test(letter)
    || /^(?:(?:if you wish )?(?:you )?(?:may|can) SEND|feel free to SEND) LETTER(?: if you wish)?$/.test(letter)
    || /^(?:(?:you )?may leave LETTER blank|optional LETTER|if you wish LETTER|(?:whether you SEND )?LETTER is up to you)$/.test(letter)
    || /^there is no requirement for LETTER$/.test(letter)
    || /^no LETTER (?:is )?(?:required|needed|necessary)$/.test(letter)
    || /^LETTER (?:(?:(?:is|are) )?not|isn't|aren't) (?:required|necessary|needed)$/.test(letter)
    || /^LETTER (?:does not|DONOT) need to be (?:included|submitted|attached)$/.test(letter)
    || /^(?:(?:there(?: is|'s) )?no need to (?:SEND|write)|(?:we )?DONOT (?:need to SEND|require|need)) LETTER$/.test(letter)) return "optional";
  return "unclear";
}

// A person may need to write a specific response. Reuse the same grammar to
// recognise a statement, but never let that reading authorise an attachment.
function writingHint(sentence: string) {
  const text = instructionText(sentence).replace(/\b(?:STATEMENT|EMAIL)\b/g, "LETTER");
  if (/\b(?:please SEND|would (?:like|love) to see|we(?:'ll| will)? need) (?:the following .{1,90}|CV (?:and )?)?LETTER\b/.test(text)
    && !/\b(?:optional|at your discretion|unless|only if|may|DONOT|not|no|encourage|if you (?:want to|wish))\b/.test(text)) return true;
  if (/\bLETTER (?:please )?(?:tell us|share|describe|explain|outline)\b/.test(text)) return true;
  return text.split(/\b(?:but|however)\b|, (?=not |no )/).some(part => {
    if (!/\bLETTER\b/.test(part)) return false;
    if (instruction(part.trim()) === "required") return true;
    if (/\b(?:chance to|option to|optional LETTER|at your discretion|feel free|if you (?:wish|want to)|encourage you to|we (?:will )?SEND you|omit|skip|refrain from|LETTER (?:is |are )?\(?optional|for (?:the |an )?optional)\b/.test(part)) return false;
    const before = part.slice(0, part.indexOf("LETTER"));
    if (/\b(?:DONOT|no|not|isn't|aren't|may|can|rather|unable|without|if|unless)\b/.test(before)) return false;
    if (/\b(?:when making a referral|the records|from (?:our |the )?archives?)\b/.test(before)) return false;
    if (/\bLETTER (?:please |must |should )?(?:tell us|explain|describe|demonstrate|outline|why|how)\b/.test(part)) return true;
    if (/\b(?:CV \+ LETTER|quote .{1,50} (?:on|in) CV and LETTER|the following .{1,90}LETTER)\b/.test(part)) return true;
    return /\b(?:ASK|SEND|attaching|submitting|uploading|(?:e-?mail|post|return)|require|need|apply(?: \S+){0,5} (?:with|using)|ask for|accompanied by|application(?:s| is)? by|application documents|the following|CV \+)\b/.test(before)
      || /\b(?:use|assess|score|mark) LETTER to\b/.test(part)
      || /\bLETTER (?:is |are )?(?:required|mandatory|essential|must|application)\b/.test(part);
  });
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

// A complete instruction and a wider writing hint have different authority.
// Combining evidence is order-independent. A later rule cannot cancel a hold.
export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  const parts = advertText(description).split(/[.!;]+/);
  const sentences = parts.map(documentsIn);
  const hasDocument = sentences.some(sentence => /\b(?:LETTER|STATEMENT|EMAIL|CV)\b/.test(sentence));
  let named = false;
  const rules = new Set<ReturnType<typeof instruction> | Constraint>();
  let suggestion = false;
  for (const [index, whole] of sentences.entries()) {
    const sentence = listInstruction(parts[index], whole);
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
