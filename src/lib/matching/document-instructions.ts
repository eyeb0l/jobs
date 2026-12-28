import { applicantPrefix, background, boardRoute, completeIntroduction, deadline, negations, precedesInstruction, separateNotice } from "./advert-clauses";

// Consume only recognised framing, anchored to the ends of the instruction.
// A condition, different channel, or third object must survive this step.
const heading = /^(?:(?:how )?to apply(?: in confidence)?|(?:how do i|ready to) apply\?|interested\?|applications(?= CV (?:is |required))|(?:our )?(?:application|recruitment|hiring) (?:process|requirements)|(?:first step|stage (?:one|1))|the first step is to|for your application to go forward|when (?:you apply|applying)(?: below)?|(?:(?:applying|applications) )?for (?:this|the) (?:job|role|post|position|vacancy|round of recruitment)|at this stage|to get started|to be considered|what (?:to SEND|we need from you)|as part of your application|what do i need to SEND\?|closing date) (?:(?:-|:) )?/;
const send = /^(?:SEND(?: us| our team| in| over| through)?|share|drop us) /;
const applyWith = /^(?:(?:click )?apply(?: here| below| now| online)?(?: today)?|applications are welcome|start your application)(?: directly)?(?: HERE)? (?:with|using|(?:by )?(?:sending|uploading|submitting|forwarding|attaching|enclosing)) /;
const demand = /^(?:we (?:also )?(?:require|need|want|request|ask for|need to receive)|we(?:'d| would) like|(?:we|you)(?:'ll| will) need|(?:the )?documents we (?:need|require) are) /;

function instructionText(action: string) {
  return boardRoute(action).replace(/^(?:location|closing date|hours|salary): [a-z0-9£-]+, /, "")
    .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
    .replace(/^(?:in order to apply|for consideration|at the application stage|to register your interest|any questions about (?:this|the) (?:role|job|position|post)\?) /, "")
    .replace(heading, "").replace(heading, "")
    .replace(/^to keep (?:the )?shortlisting (?:process )?consistent /, "")
    .replace(/^(?:if you (?:want|would like) to (?:apply|be considered)|if you(?:'re| are) (?:interested|keen)|interested in joining (?:us|the team)\?|if this sounds like (?:you|your (?:kind|sort) of (?:role|job))) /, "")
    .replace(/^(?:please |kindly )?(?:note (?:that )?)?/, "")
    .replace(/^you (?:can|may) (?=apply (?:here |online |below )?(?:directly )?(?:HERE )?with CV$)/, "")
    .replace(/^(?:click|use) BUTTON to e-?mail /, "SEND ")
    .replace(/^(?:(?:click|hit|use|select) (?:BUTTON|apply(?: now)?|below|this (?:site|job board))(?: here)? (?:to|and) |apply (?:now|HERE) and |we ask that )/, "")
    .replace(/^(?:interested )?(?:applicants|candidates) are asked (not to )/, "$1")
    .replace(/^we (?:kindly )?ask (?:you|(?:all )?(?:applicants|candidates)) not to /, "not to ")
    .replace(/^we ask (?:all )?(?:applicants|candidates) to /, "")
    .replace(/^(?:your )?applications? (?:should|must|needs? to) (?:comprise|contain|SEND) /, "SEND ")
    .replace(applicantPrefix, "").replace(/^(?:please |simply |also (?=SEND ))/, "")
    .replace(/^(?:not to|refrain from) (?:SEND|including|sending|attaching) /, "DONOT SEND ")
    .replace(/\bDONOT SEND(?: us)? LETTER(?: to us| (?:in|as part of) your application| at any stage| or a letter with it| or LETTER)?$/, "DONOT SEND LETTER")
    .replace(/^DONOT forget to SEND /, "SEND ")
    .replace(/^(?:drop|pop) CV (?:in|over) HERE\b/, "SEND CV HERE")
    .replace(/^we (?:suggest|recommend) (?:sending|attaching|uploading|submitting) CV$/, "SEND CV")
    .replace(send, "ASK ").replace(applyWith, "ASK ").replace(demand, "ASK ")
    .replace(/^ASK both /, "ASK ")
    .replace(/^ASK CV to apply (?=and |with or without )/, "ASK CV ")
    .replace(/^ASK of the following(?: documents)?(?: when you apply(?: online)?)? (?:- )?(?=(?:CV|LETTER) and )/, "ASK ")
    .replace(/(?: please| for (?:this (?:role|post|job|position|vacancy)|these (?:roles|posts|jobs|positions|vacancies)))$/, "")
    .replace(/ or (?:ring|call|contact|phone) (?:the (?:office|team|branch)|us) (?:for|if you'd prefer) (?:an? )?(?:confidential|informal) (?:chat|discussion)(?: about the (?:role|post)| first)?$/, "")
    .replace(/ (?:when (?:you apply|applying)|with your application|to apply(?: for the (?:post|role|job|position|vacancy))?|in the first instance|to be considered)$/, "")
    .replace(/^(only CV|(?:ASK )?CV only) for the initial (?:sift|stage)$/, "$1")
    .replace(/\b(?:mandatory|essential|compulsory)\b/g, "required")
    .replace(/ (?:entirely|completely|strictly) optional\b/g, " optional")
    .replace(/ (required|optional) for all (?:applicants|candidates)$/, " $1");
}

function requestObject(text: string) {
  if (!/^(?:ASK |(?:CV|LETTER).+ must (?:reach|be))/.test(text)) return text;
  return text.replace(/ and you(?:'ll| will) receive an? (?:acknowledgement|confirmation)(?: by e-?mail)?$/, "")
    .replace(/ and (?:we|i|one of our (?:recruiters|consultants))(?:'ll| will) (?:call you|give you a (?:ring|call)|(?:get|be) in touch(?: with shortlisted candidates)?)$/, "")
    .replace(/ (?:for consideration|(?:for|to arrange) (?:an? )?(?:(?:confidential|informal) )?(?:discussion|chat|call back)(?: with (?:our team|us|\w+)| from (?:our|the) (?:\w+ )?manager)?)$/, "")
    .replace(/^ASK CV (?:if you(?:'re| are) interested|if you(?:'d| would) like to join us|from everyone(?: who applies)?)$/, "ASK CV")
    .replace(deadline, "").replace(/ (?:in confidence|here|below|today|too|online|with us|(?:(?:to your application|please apply) )?HERE)$/, "");
}

// Reduce both voices to the same object. Rejecting a letter, rejecting
// applicants WITH a letter and rejecting those WITHOUT one are distinct.
function rejectedObject(s: string) {
  const refusal = s.match(/^(?:(?:we|the (?:selection |hiring )?panel) )?(?:(?:will )?(?:reject|ignore)|(?:DONOT|will not|won't|are unable to) (?:consider|accept|shortlist|review|read)) (.+)$/)
    ?? s.match(/^(.+) (?:(?:won't|will not) go forward for interview|(?:will be|is|are) (?:automatically )?(?:rejected|ignored|declined)|(?:will not be|(?:is|are) not) (?:accepted|considered|shortlisted|reviewed|read))$/);
  return refusal?.[1] ?? s.match(/^no (LETTER|applications .+) will be (?:considered|accepted|read)$/)?.[1]
    ?? s.match(/^(.+) will be (?:returned without (?:consideration|being considered)|(?:deemed|considered) incomplete)$/)?.[1];
}

// A ban on postal or agency CVs does not restrict a direct online applicant.
// Strip a route only when the whole remaining instruction rejects that route.
export function excludesOtherRoute(s: string) {
  if (/^no (?:(?:recruitment )?agency|agencies or third party) CV$/.test(s)) return true;
  if (/^no (?:speculative |unsolicited )?CV from (?:other |recruitment )?agencies(?:,? please)?$/.test(s)) return true;
  const plain = s.replace(/ (?:by (?:e-?mail|post|(?:tele)?phone)|over the phone|(?:from|through|via) (?:an? )?(?:recruitment |recruiting )?agenc(?:y|ies))\b/, "");
  if (plain === s) return false;
  return plain === "DONOT SEND CV" || /^(?:CV|applications)$/.test(rejectedObject(plain.replace(/ take applications$/, " accept applications")) ?? "");
}

function applicationDecision(s: string) {
  const refusal = rejectedObject(s.replace(/ (?:at this stage|until (?:the )?(?:second|next) stage)$/, "")
    .replace(/^(applications without LETTER .+) so (?:please )?SEND one(?: with CV)?$/, "$1"));
  const acceptance = s.match(/^we (?:accept|welcome|consider) (.+)$/)
    ?? s.match(/^(.+) will (?:still )?(?:be (?:accepted|considered)|go forward for interview)$/);
  const object = refusal ?? acceptance?.[1];
  if (!object) return;
  if (refusal && (object === "LETTER" || object === "applications containing anything other than CV")) return "refused";
  const group = object.match(/^(?:any |all )?(?:applications?|applicants|CV) (?:submitted |received |that |which |who )?(.+)$/)?.[1]
    ?.replace(/SEND LETTER with CV$/, "SEND LETTER");
  if (group && /^(?:without|with no|lacking|missing|lack|DONOT SEND|(?:fail|forget) to SEND|(?:are )?unaccompanied by) LETTER$/.test(group)) {
    return refusal ? "required" : "optional";
  }
  if (refusal && group && /^(?:with|containing|including|(?:are )?accompanied by|SEND) LETTER$/.test(group)) return "refused";
}

// These phrases close the preceding list. They say nothing on their own
// about whether that list already included a letter.
export function excludesExtras(s: string) {
  return /^(?:DONOT SEND(?: us)?|we (?:DONOT|will not|won't) accept) (?:anything else|any (?:other|additional) (?:files|documents) or messages)$/.test(s)
    || /^(?:please )?SEND nothing else$/.test(s)
    || /^(?:nothing else|no (?:other|additional) documents(?: or messages)?)(?: (?:is|are|will be) (?:permitted|accepted|allowed))?$/.test(s)
    || /^(?:it is all (?:that )?we (?:will )?accept|any other material will (?:lead to|result in) rejection)$/.test(s)
    || /^(?:leave the message box (?:blank|empty)|no text is permitted in the message box|DONOT write anything in the box marked [“"]SEND LETTER[”"])$/.test(s);
}

function direction(raw: string) {
  const outcome = applicationDecision(raw);
  if (outcome) return outcome;
  const s = requestObject(raw);
  const extra = /^ASK CV (?:and|but) (.+)$/.exec(s);
  if (extra && excludesExtras(extra[1])) return "refused";
  // Only an affirmative request can treat the objects as an unordered pair.
  const request = s.replace(/\b(CV|LETTER) (?:and|&|plus|\+|with|along with|together with|as well as|accompanied by|in addition to) (CV|LETTER)\b/,
    (phrase, first, second) => first === second ? phrase : "PAIR");
  // A flattened list does not imply "and" unless its instruction covers
  // both items. Never discard an unknown item, qualifier or alternative.
  const list = s.replace(/\b(?:CV (?:- )?LETTER|LETTER (?:- )?CV)\b/, "LIST");
  if (/^(?:ASK (?:of )?the following(?: documents)? LIST|(?:application documents )?LIST both(?: documents)? are required)$/.test(list)) return "required";
  if (/^(?:ASK CV(?: and complete the required fields)?|CV (?:is )?required)$/.test(request)) return "neutral";
  if (/^CV is (?:sufficient|enough)(?: to get (?:started|things moving|the conversation started))?$/.test(s)) return "neutral";
  if (/^CV will do(?: for now)?$/.test(s)) return "neutral";
  if (/^ASK CV to be considered(?: for (?:one of )?(?:our|the) (?:roles|vacancies|position))?$/.test(s)) return "neutral";
  if (/^(?:ASK (?:LETTER|PAIR)|ASK PAIR (?:enclosed|or we DONOT consider you)|application documents PAIR|PAIR (?:are )?both required)$/.test(request)
    || request === "ASK CV and complete the required LETTER"
    || /^(?:LETTER|PAIR) must (?:reach us|be (?:received|submitted|uploaded|attached|included))$/.test(request)
    || /^(?:LETTER|PAIR) (?:(?:is|are) (?:also )?)?required(?: (?:with|alongside) CV)?$/.test(request)
    || /^(?:only applications with LETTER will be (?:considered|accepted)|applications will only be (?:accepted|considered) (?:if accompanied by|with) LETTER)$/.test(s)
    || /^(?:applications are incomplete without LETTER|only CV with LETTER can be considered|we (?:DONOT accept CV unless LETTER is included|can only accept CV if it comes with LETTER))$/.test(s)
    || /^(?:DONOT SEND CV without LETTER|CV must be accompanied by LETTER|LETTER (?:is required and )?must accompany CV|no LETTER(?:\?| =)? no (?:application|interview|job)(?: for you)?)$/.test(s)) return "required";
  if (/^(?:ASK just CV|(?:ASK |we accept |applications (?:are )?by )?CV (?:only|alone|(?:please )?and nothing else)|(?:ASK )?only (?:SEND )?CV(?: is required| (?:will be|is|are) accepted)?)$/.test(s)
    || /^ASK (?:one|a single) (?:document|file) only (?:- )?CV$/.test(s)
    || /^(?:CV is the (?:sole|only) document we (?:will )?accept|the (?:sole|only) document we (?:will )?(?:accept|permit)(?: at this stage)? is CV|DONOT SEND(?: us)? anything (?:apart from|except) CV|no other (?:files|documents) or messages will be accepted alongside CV)$/.test(s)
    || /^(?:just CV|CV only(?: please)? no LETTER(?: or other attachments)?|LETTER must be omitted(?: from (?:all )?applications(?: including internal applications)?)?)$/.test(s)
    || /^we (?:run|operate|are (?:running|operating)) (?:a )?CV-only (?:recruitment )?(?:process|campaign)(?: for this (?:role|post|job))? and (?:will not|DONOT) accept LETTER$/.test(s)
    || /^LETTER (?:will (?:lead to|result in) (?:automatic )?rejection|is not required and DONOT be included)$/.test(s)
    || /^(?:ASK )?CV (?:without|not|no|instead of|rather than|in place of) LETTER$/.test(s)) return "refused";

  // A complete CV demand can precede an independent letter instruction.
  // A bare "CV and ..." can share a predicate, so it must stay intact.
  const letter = s.replace(/^(?:ASK CV|CV (?:is )?required|CV only) (?:and |but |- )?(?:please |ask that you )?/, "");
  if (letter !== s && /^(?:we )?(?:will not|DONOT) /.test(letter) && rejectedObject(letter) === "LETTER") return "refused";
  if (/^if you see (?:a )?(?:box|field) for LETTER (?:please )?leave it (?:blank|empty)$/.test(letter)
    || /^leave LETTER (?:box|field) (?:blank|empty) even if the (?:website|(?:job )?site|form) (?:suggests adding a letter|offers you one)$/.test(letter)
    || /^(?:no LETTER|(?:omit|skip|leave out|DONOT SEND) LETTER(?: with CV| section)?|refrain from (?:including|sending|attaching) LETTER|leave LETTER(?: section| box| field)? (?:blank|empty))$/.test(letter)
    || /^LETTER (?:is |are )?not permitted$/.test(letter)
    || /^LETTER (?:DONOT|must not) be (?:submitted|included|attached)(?: with (?:this|your) application| to applications)?$/.test(letter)) return "refused";
  if (s.startsWith("CV only ")) return "unclear";
  if (invitation(s, letter)) return "optional";
  return "unclear";
}

// Recognise a complete invitation, including the common "CV is enough,
// but ..." framing. Do not discard a condition or a reason to write.
function invitation(s: string, letter: string) {
  const offer = letter.replace(/^CV is all we need(?: to get (?:the ball rolling|the conversation started))? (?:though|but) /, "");
  if (/^(?:you(?:'re| are) welcome|feel free) to SEND (?:LETTER|a letter)(?: if you (?:wish|like))?$/.test(offer)) return true;
  if (/^we(?:'re| are) happy to receive LETTER(?: with (?:it|CV))? if you (?:wish|like)$/.test(letter)) return true;
  if (/^it(?:'s| is) (?:fine|ok) to SEND LETTER if the (?:site|form|website) asks for one$/.test(letter)) return true;
  if (/^if you(?:'d| would) like to SEND LETTER there(?:'s| is) (?:space|room) for one$/.test(letter)) return true;
  if (/^ASK CV(?: over)?(?: if you(?:'re| are) interested)? with or without LETTER$/.test(s)) return true;
  if (/^(?:LETTER (?:isn't|is not) required|there(?:'s| is) no need for LETTER) (?:although|though|but) (?:we(?:'re| are)|the (?:hiring )?manager is) happy to read one$/.test(letter)) return true;
  if (/^(?:we (?:can )?accept )?CV with or without LETTER(?: (?:is|are) accepted)?$/.test(s)
    || /^(?:(?:there is|there's) no need for LETTER|we (?:also )?accept LETTER (?:if|should) you wish(?: to SEND one)?|we DONOT require LETTER(?: or references)? at this (?:point|stage))$/.test(s)
    || /^(?:you )?can apply with CV alone or SEND LETTER$/.test(s)
    || /^LETTER (?:field |box )?(?:is |are )?optional(?: and will not affect (?:shortlisting|your application))?$/.test(letter)
    || /^LETTER is (?:(?:very )?welcome but |purely )optional$/.test(letter)
    || /^no LETTER\? no problem$/.test(letter)
    || /^LETTER can be (?:helpful|useful)(?: when \w+ \w+)? but (?:including|sending|attaching) one is optional$/.test(letter)
    || /^(?:you )?(?:can|may) (?:skip|omit) LETTER(?: section)?(?: if you like)?$/.test(letter)
    || /^LETTER (?:is |are )?welcome$/.test(letter)
    || /^(?:if you wish )?(?:you )?(?:may|can) SEND LETTER(?: if you (?:wish|like))?$/.test(letter)
    || /^ASK CV and SEND LETTER if you (?:wish|like)$/.test(s)
    || /^(?:(?:you )?may leave LETTER blank|optional LETTER|if you wish LETTER|(?:whether you SEND )?LETTER is up to you)$/.test(letter)
    || /^there is no requirement for LETTER$/.test(letter)
    || /^no LETTER (?:is )?(?:required|needed|necessary)$/.test(letter)
    || /^LETTER (?:(?:(?:is|are) )?not|isn't|aren't) (?:required|necessary|needed)$/.test(letter)
    || /^LETTER (?:does not|DONOT) need to be (?:included|submitted|attached)$/.test(letter)
    || /^(?:(?:there(?: is|'s) )?no (?:need|obligation) to (?:SEND|write)|(?:we )?DONOT (?:need to SEND|require|need)) LETTER$/.test(letter)) return true;
  return false;
}

// A person may need to write a specific response. Reuse the same grammar to
// recognise a statement, but never let that reading authorise an attachment.
function writingHint(sentence: string, raw: string) {
  // Scope a request under its own heading. An optional staff benefit in
  // the preceding list does not make the application statement optional.
  const prompt = raw.split(/\bhow to apply /).at(-1)!;
  const text = prompt.replace(/\b(?:STATEMENT|EMAIL)\b/g, "LETTER");
  if (/\beither LETTER or (?!LETTER\b)/.test(text) || /^you(?:'re| are) welcome to SEND LETTER\b/.test(text)) return false;
  // A closing date ends the list. A later "no calls" concerns the
  // contact method, even when the page has lost every line break.
  if ((prompt !== raw || /^how to apply\b/.test(sentence)) && /^(?:CV and LETTER|LETTER and CV)(?: closing date\b|$)/.test(text)) return true;
  // Rejecting applicants who omit the pair is evidence of a writing
  // request in either order. Keep the full instruction for manual review.
  const letter = text.replace(/\b(?:CV and LETTER|LETTER and CV)\b/, "LETTER");
  if (letter !== text && applicationDecision(letter) === "required") return true;
  const voluntary = /\b(?:optional|at your discretion|unless|only if|may|DONOT|not|no(?! more than| longer than)|encourage|if you (?:want to(?! (?:apply|join|be part of)\b)|wish|choose to|decide to))\b/;
  if (!voluntary.test(text)) {
    if (/\b(?:please SEND(?: and SEND)?(?: us)?|would (?:like|love) to see|we(?:'ll| will)? need) (?:the following .{1,90}|CV (?:and )?)?LETTER\b/.test(text)) return true;
    if (/^(?:use|fill in|fill out|complete) LETTER (?:section|on |in |to )/.test(text)) return true;
    if (/^(?:use (?:the |our )?(?:application )?(?:box|form|space) to |(?:ASK|SEND) CV and )write LETTER\b/.test(text)) return true;
    if (/\b(?:you will be|applicants are) asked to complete (?:CV and )?LETTER\b/.test(text)) return true;
    if (/\bLETTER (?:please )?(?:tell us|share|describe|explain|outline|detail|set out)\b/.test(text)) return true;
  }
  return text.split(/\b(?:but|however)\b|, (?=not |no )/).some(part => {
    if (!/\bLETTER\b/.test(part)) return false;
    if (direction(part === text ? text : instructionText(part.trim())) === "required") return true;
    if (/\b(?:chance to|option to|optional LETTER|at your discretion|feel free|if you (?:wish|want to)|encourage you to|we (?:will )?SEND you|(?:omit|skip|leave out) LETTER|refrain from|LETTER (?:is |are )?\(?optional|for (?:the |an )?optional)\b/.test(part)) return false;
    const before = part.slice(0, part.indexOf("LETTER"));
    if (/\b(?:DONOT|no|not|isn't|aren't|may|can|rather|unable|without|if|unless)\b/.test(before)) return false;
    if (/\b(?:when making a referral|the records|from (?:our |the )?archives?)\b/.test(before)) return false;
    if (/^what to (?:send|submit|include|upload|attach|enclose|supply)\b/.test(sentence) && /^(?:CV LETTER|LETTER CV)\b/.test(part)
      && !/\b(?:not|no|DONOT|never|reject\w*)\b/.test(part)) return true;
    if (/^(?:alongside|together with|in addition to) (?:CV and LETTER|LETTER and CV) (?:please )?SEND\b/.test(part)) return true;
    if (/^(?:also )?write LETTER\b|\bplease (?:also )?write LETTER as part of your application\b/.test(part)) return true;
    if (/^(?:combine|merge) (?:CV and LETTER|LETTER and CV)\b/.test(part)) return true;
    if (/\bLETTER (?:please |must |should )?(?:tell us|explain|describe|demonstrate|outline|why|how)\b/.test(part)) return true;
    if (/\b(?:CV \+ LETTER|quote .{1,50} (?:on|in) CV and LETTER|the following .{1,90}LETTER)\b/.test(part)) return true;
    return /\b(?:ASK|SEND|attaching|submitting|uploading|(?:e-?mail|post|return)|require|need|apply(?: \S+){0,5} (?:with|using)|ask for|accompanied by|application(?:s| is)? by|application documents|the following|CV \+)\b/.test(before)
      || /\b(?:use|assess|score|mark) LETTER to\b/.test(part)
      || /\bLETTER (?:is |are )?(?:required|mandatory|essential|must|application)\b/.test(part);
  });
}

// “A letter of 300 words” is a length limit. Leave “a letter of
// recommendation” and “a letter from your referee” out of this hint.
const letterLength = /\bletter of (?=(?:(?:no (?:longer|more) than|up to|at most|a maximum of) )?(?:\d+|one|two|a)[ -](?:a4 )?(?:words?|pages?|sides?|characters?)\b)/;
const plainLetter = /\b(?:an?|your|their|CV (?:and|&|with|plus|\+)) (?:(?:brief|short|tailored|introductory|supporting|signed|formal|personal|handwritten|\w+[ -]page) ){0,2}letter\b(?! (?:of|from)\b)/;

// A rule for one group may leave another applicant's plain “letter”
// unaccounted for. Only use this to retain an existing assessment.
export function possibleLetter(action: string) {
  // “Write a letter saying why…” is already a statement at this point.
  if (/\b(?:applicants|candidates|others|everyone else|you) (?:must|should|are (?:required|asked) to) (?:also )?write STATEMENT\b(?! of (?:reference|recommendation)\b)/.test(action)) return true;
  if (!action.includes("letter")) return false;
  return action.split(/\b(?:LETTER|STATEMENT|EMAIL)\b/).some(part => {
    const text = part.replace(letterLength, "letter ").replace(plainLetter, "LETTER");
    if (text === part || /\b(?:we(?:'ll| will)?|you will|be able to) (?:SEND|write) LETTER\b/.test(text)) return false;
    return writingHint(part, instructionText(text))
      || /\b(?:must|should) (?:also )?write LETTER\b|\bLETTER (?:to [^,]+ )?is (?:also )?(?:needed|required)$/.test(text);
  });
}

// A job can involve forwarding other people's CVs or sending letters to
// clients. Limit this distinction to hints on an already unresolved clause.
// It must never remove a hold or grant permission to attach a document.
function workLetter(action: string) {
  const at = action.indexOf("LETTER");
  if (at < 0 || at !== action.lastIndexOf("LETTER")) return false;
  if (/^you(?: will|'ll) SEND (?:CV and )?LETTER (?:on behalf of (?:each|a|an|the) \w+|to (?:each|a|the) (?:client|customer))$/.test(action)) return true;
  if (/^(?:your duties SEND (?:writing|sending)|in this role you must SEND) LETTER (?:for|with|to) (?:each|a|the) (?:client|customer|tender|bid)$/.test(action)) return true;
  const target = action.slice(at + "LETTER ".length);
  if (/^with CV you SEND to (?:\w+ ){1,4}on (?:an? |the )?(?:their|\w+'s) behalf$/.test(target)) return true;
  return !/\b(?:CV|applications?|applying)\b/.test(target)
    && /^(?:with each (?:\w+ ){1,3}you SEND|when sending (?:an? |the )?\w+) to an? \w+$/.test(target);
}

const connector = /,?(?: (?:and|but|so))?$/;
const recipient = /(?:^| )(?:you(?: also| therefore)?|everyone|(?:all )?(?:applicants|candidates)(?: for (?:the|this) (?:role|post|job|position|vacancy))?|(?:your |the |application )?(?:applications?|submissions?|forms?|emails?|CV))$/;

// An embedded "do not include" might describe a mistake, or apply to
// just one group. Require a direct instruction or a separate notice.
function directRefusal(raw: string, lead: string) {
  if (/^(?:DONOT SEND LETTER|ASK CV only)\b/.test(raw)) return true;
  const before = lead.replace(/(?:^| )please$/, "");
  const notice = before.replace(connector, "");
  if (excludesOtherRoute(notice)) return true;
  // A title may precede the first demand on a flattened page. Do not
  // generalise a CV request for a group to everyone who sees the advert.
  const title = notice.replace(/ (?:applications CV only|SEND(?: us)? CV)$/, "");
  if (before !== lead && title !== notice && title.length <= 100 &&
    !/\b(?:if|for|unless|when|only|from|internal|external|existing|returning|new|staff|applicants?|agencies|candidates?|applications?|CV|LETTER|SEND|DONOT)\b/.test(title)) return true;
  // Removing a general addressee leaves qualifiers like “many”,
  // “internal” and “in case” intact. They cannot stand on their own.
  const context = before.replace(recipient, "").replace(connector, "");
  if (!context) return true;
  if (/^(?:we (?:kindly )?(?:ask|request) that|(?:please )?(?:be aware|ensure) that|however)$/.test(context)) return true;
  if (/^(?:(?:in|with) your application|as part of the application(?: process)?|at this stage of the process)$/.test(context)) return true;
  if (/^(?:ASK CV(?: online| by e-?mail| but they)?|apply online|CV must be in (?:word|pdf) format)$/.test(instructionText(context))) return true;
  // Without a fresh addressee, “we offer advice but do not provide ...”
  // and “if you need help and cannot provide ...” keep their subject.
  const please = before !== lead;
  if (!please && /\b(?:and|but|or)$/.test(before) && !before.endsWith(", and")) return false;
  return completeIntroduction(context) || precedesInstruction(notice, please);
}

function separateRefusal(action: string, raw: string, source: string) {
  if (/^DONOT SEND LETTER or (?:any )?other attachments$/.test(raw)) return true;
  if (/^we (?:only accept|accept only) CV$/.test(action)) return true;
  if (/^(?:our|the) client (?:has asked|requests?) that we SEND CV without LETTER$/.test(raw)) return true;
  if (/^we (?:DONOT|will not) accept LETTER for (?:[\w-]+ ){0,3}(?:roles|jobs|vacancies|positions|posts) including this one$/.test(raw)) return true;
  if (/^use the (?:STATEMENT|statement) section (?:of|on) (?:our|the) (?:application )?form and DONOT SEND a separate LETTER$/.test(raw)) return true;
  if (/^no LETTER (?:please )?at the (?:client|employer|company)'s request$/.test(raw)) return true;
  if (/^ASK (?:CV|yours)(?: here| HERE)? and leave LETTER (?:box|field) (?:blank|empty)$/.test(raw)) return true;
  if (/^ASK CV(?: for the (?:[\w-]+ ){1,4}(?:job|role|vacancy|post))? and (?:omit|leave out) LETTER$/.test(raw)) return true;
  if (/^(?:a note for applicants - )?we (?:DONOT|will not) accept (?:CV or LETTER|LETTER or CV)(?: in place of (?:our|the) (?:application )?form)?$/.test(raw)) return true;
  if (/^DONOT SEND (?:CV (?:and|or|&) LETTER|LETTER (?:and|or|&) CV)$/.test(raw)) return true;
  const list = raw.replace(/\b(?:a |the )?(?:portfolios?|references?|(?:writing )?samples?|(?:write )?STATEMENT)\b/g, "OTHER");
  if (/^DONOT SEND (?:LETTER or OTHER|OTHER or LETTER)$/.test(list)) return true;
  if (/^leave LETTER (?:box|field) (?:empty|blank) even if /.test(raw)) return true;
  if (/(?:^|[✗✘×] )LETTER (?:- )?(?:please )?DONOT SEND one(?:$| [✗✘×✓✔] )/.test(raw)) return true;
  if (/^(?:please |we ask (?:you|applicants|candidates) to )?SEND just CV(?:$| when (?:you|they) apply\b)/.test(action)) return true;
  const ban = /(?:^|(?<=\bplease ))SEND CV only\b|\bDONOT SEND LETTER(?: with CV you SEND to us)?\b/.exec(action);
  if (!ban) return false;
  const lead = action.slice(0, ban.index).trimEnd();
  // Document and verb replacements change offsets but preserve the
  // order of negations. A later “so cannot reply” is unrelated.
  if (lead.startsWith("we ") && lead.endsWith(" so")) {
    const verb = source.match(negations)?.[lead.match(/\bDONOT\b/g)?.length ?? 0];
    if (verb === "cannot" || verb === "can't") return false;
  }
  if (!directRefusal(raw, lead)) return false;
  // "Letter, CV only" excludes a letter. "Letter and CV only" limits the
  // pair, unless the CV starts a new instruction with its own predicate.
  const next = action.slice(ban.index + ban[0].length).replace(/^,? /, "");
  if (/^CV (?:only|alone)(?: please)?$/.test(next)) return true;
  const rest = next.replace(/^and /, "");
  if (/^CV\b/.test(rest)) return background(rest) || /^CV (?:is|are|must|should|will)\b/.test(rest);
  if (ban[0].startsWith("DONOT") && (/^(?:to (?:your|this|the) application|at this stage|(?:or )?references|or LETTER)$/.test(rest)
    || /^(?:as|because) we (?:DONOT|will not|won't) (?:read|consider|accept|review) (?:it|them)$/.test(rest))) return true;
  return !rest || separateNotice(rest) || /^(?:we|our|you (?:must|should|will|can expect)|the|please|DONOT|SEND|applications|no|due to|essential|experience|ability to|need)\b/.test(rest);
}

// Flattened lists can put two complete directives in the same clause.
// Recognise the evidence for each document independently, keeping the
// entire mixed clause on hold even when both parts are understood.
function mixedEvidence(raw: string) {
  if (!raw.includes("LETTER") || !raw.includes("STATEMENT")) return;
  const pair = /^(.*?\b(?:LETTER|STATEMENT)(?: is (?:not required|required|optional))?) (?:but |and )?(.+)$/.exec(raw);
  if (!pair) return;
  const parts = [pair[1], instructionText(pair[2].replace(/^instead /, ""))];
  const letter = parts.find(part => part.includes("LETTER"));
  const statement = parts.find(part => part.includes("STATEMENT"));
  if (!letter || !statement || letter === statement) return;
  const suggested = /^(?:(?:ASK|write) STATEMENT(?: instead)?|STATEMENT (?:is )?required)$/.test(statement) ||
    (statement === "STATEMENT is" && letter === "LETTER is not required");
  // An unknown continuation might be a condition on the refusal itself.
  if (!suggested && !/^STATEMENT (?:is )?optional$/.test(statement)) return;
  const refused = direction(letter) === "refused" || (suggested && letter === "not LETTER");
  return { suggested, refused };
}

export function instruction(sentence: string, action: string, source: string) {
  const raw = instructionText(action);
  const rule = direction(raw);
  const writing = /\b(?:LETTER|STATEMENT|EMAIL)\b/.test(sentence);
  const unresolved = rule === "unclear" && !workLetter(action);
  const mixed = unresolved ? mixedEvidence(raw) : undefined;
  const refused = unresolved && (mixed?.refused || separateRefusal(action, raw, source));
  const suggested = unresolved && writing && (mixed?.suggested ||
    ((!refused || /\b(?:STATEMENT|EMAIL)\b/.test(raw)) && writingHint(sentence, raw)));
  return { rule, writing, suggested, refused };
}
