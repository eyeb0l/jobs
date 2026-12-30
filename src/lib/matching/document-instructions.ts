import { coordinated, documentPhrase } from "./document-phrases";
import { applicationDecision, employer, letterStatus, rejectedObject } from "./letter-logic";
import { applicantPrefix, background, boardRoute, completeIntroduction, deadline, negations, precedesInstruction, separateNotice } from "./advert-clauses";
import { documentList, requestFrame, requestTail } from "./advert-frames";

// Consume only recognised framing, anchored to the ends of the instruction.
// A condition, different channel, or third object must survive this step.
const heading = /^(?:(?:how )?to apply(?: in confidence)?|how to put yourself forward|applying by CV\?(?= LETTER )|(?:how do i|ready to) apply\?|interested\?|(?:want|keen) to (?:work with us|join (?:us|our team))\?|to join (?:us|our team)|applications(?= CV (?:is |required))|(?:our )?(?:application|recruitment|hiring) (?:process|requirements|policy|instructions)|(?:first step|stage (?:one|1))|the first step is to|for your application to go forward|when (?:you apply|applying)(?: below)?|(?:(?:applying|applications) )?for (?:this|the) (?:job|role|post|position|vacancy|round of recruitment)(?! of )|for this (?:apprenticeship|internship|placement)|at this stage|to get started|to be considered(?: for interview)?|what (?:to SEND|we need from you|we want)|as part of your application|what do i need to SEND\?|closing date) (?:(?:-|:) )?/;
const send = /^(?:SEND(?: us| our team| in| over| through)?|share|drop us) /;
const applyWith = /^(?:(?:click )?apply(?: here| below| now| online| for (?:the|this) (?:role|post|job|position|vacancy))?(?: today)?|applications are welcome|start your application)(?: directly)?(?: HERE)? (?:with|using|(?:by )?(?:sending|uploading|submitting|forwarding|attaching|enclosing)) /;
const demand = /^(?:all we (?:ask for|require|need) (?:is|are)|we (?:also )?(?:require|need(?: to (?:see|receive))?|want|request|ask for)|we(?:'d| would| should) like(?: to (?:receive|see)| you to SEND)?|(?:we|you)(?:'ll| will) need|(?:the )?documents we (?:need|require) are) /;

// Attribute the submission to an applicant only for an explicit, current
// directive. Negating a universal can still leave a duty for some people.
const applicant = /(?:you|everyone|(?:all )?(?:applicants|candidates)|(?:each|every) (?:applicant|candidate))/;
const addressed = new RegExp(employer.source + "(?:(?:would |kindly )?(?:asks?|requires?|requests?|expects?)|would like) (?:" + applicant.source + " to |that " + applicant.source + " )(?=(?:DONOT )?SEND |omit |leave out )");
const waived = new RegExp(employer.source + "(?:DONOT|does not|doesn't) (?:require|expect) (?:you|applicants|candidates) to (?=SEND )");

const application = /^(?:(?:the|your|an|all|every|each) )?(?:applications?|submissions?) /;
const obligation = application.source + "(?:should|must|needs? to) ";
const exclusive = new RegExp(obligation + "(?:consist (?:solely|only) of|only (?:contain|SEND|comprise|consist of)) ");
const include = new RegExp(obligation + "(?:comprise|contain|SEND|be accompanied by|consist of(?= (?:only |CV and LETTER$|LETTER and CV$))) ");
const exclude = new RegExp(application.source + "DONOT (?:contain|SEND|be accompanied by) ");

function instructionText(action: string) {
  return normaliseDirective(instructionBody(action));
}

function instructionBody(action: string) {
  const framed = boardRoute(action).replace(/^(?:location|closing date|hours|salary): [a-z0-9£-]+, /, "")
    .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
    .replace(/\bthis advertised (?=(?:post|position|role|job|vacancy)\b)/, "this ")
    .replace(/^(?:if (?:you(?:'re| are) )?interested in|to (?:register your interest in|put yourself forward for)) this (?:post|position|role|job|vacancy) /, "")
    .replace(/^(?:in order to apply|for consideration|at the application stage|to register your interest|any questions about (?:this|the) (?:role|job|position|post)\?) /, "")
    .replace(/\b(applications?|we (?:require|need|request|want|ask for)|(?:CV|LETTER) (?:is|are)) for this (?:job|role|post|position|vacancy) /, "$1 ")
    .replace(heading, "").replace(heading, "");
  return requestFrame(framed)
    .replace(/^(?:to |please )?put yourself forward (?=SEND )/, "")
    .replace(/^frequently asked questions (?=.+\? )/, "")
    .replace(/^to keep (?:the )?shortlisting (?:process )?consistent /, "")
    .replace(/^(?:if you (?:want|would like|wish) to (?:apply|be considered)|if you(?:'re| are) (?:interested|keen)|interested in joining (?:us|the team)\?|if (?:this|that) sounds like (?:you|your (?:kind|sort) of (?:role|job))) /, "")
    .replace(/^(?:please |kindly )?(?:note (?:that )?)?/, "");
}

function normaliseDirective(body: string) {
  return body.replace(/^SEND LETTER (?=(?:if|should) you (?:wish|like|prefer)$)/, "you may SEND LETTER ")
    .replace(/^you (?:can|may) (?=apply (?:here |online |below )?(?:directly )?(?:HERE )?with CV\b)(?!.*\bCV (?:alone|only|without LETTER)\b)/, "")
    .replace(/^(?:click|use) BUTTON to e-?mail /, "SEND ")
    .replace(/^(?:simply )?(?:click|hit|use|select|tap|press|choose) (?:BUTTON|apply(?: now| for this job)?|below|this (?:site|job board))(?: (?:here|above|below))? (?:to|and) /, "")
    .replace(/^(?:apply (?:now|HERE) and |we ask that (?:(?:each|every) (?:applicant|candidate) )?)/, "")
    .replace(/^(?:all we (?:need|require) at this stage|what we (?:do )?need) (?:is|are) /, "ASK ")
    .replace(/^just (?=SEND CV\b)/, "")
    .replace(/^(?:interested )?(?:applicants|candidates) are asked (not to )/, "$1")
    .replace(/^we (?:kindly )?ask (?:you|(?:all )?(?:applicants|candidates)) not to /, "not to ")
    .replace(/^(?:you(?:'ll| will)?|(?:all )?(?:applicants|candidates)(?: will)?) (?:need|have) to (?=SEND )/, "")
    .replace(/^we do (?=require |need )/, "we ")
    .replace(/^(?:each|every) CV /, "CV ")
    .replace(/^(?:all )?applications? (?:for this (?:post|role|vacancy|position)|to join us) /, "applications ")
    .replace(exclusive, "ASK only ").replace(exclude, "DONOT SEND ")
    .replace(/^(?:applicants|candidates) are also required to /, "")
    .replace(/^we'd (?=like )/, "we would ")
    .replace(addressed, "").replace(waived, "need not ")
    .replace(include, "SEND ")
    .replace(applicantPrefix, "").replace(/^(?:please |simply |also (?=SEND ))/, "")
    .replace(/^(?:not to|refrain from) (?:SEND|including|sending|attaching) /, "DONOT SEND ")
    .replace(/\bDONOT SEND(?: us)? LETTER(?: to us| (?:in|as part of) your application| at any stage| or a letter with it| or LETTER)?$/, "DONOT SEND LETTER")
    .replace(/^DONOT forget to SEND /, "SEND ")
    .replace(/^(?:drop|pop) CV (?:in|over) HERE\b/, "SEND CV HERE")
    .replace(/^we (?:(?:suggest|recommend) (?:sending|attaching|uploading|submitting)|welcome|accept) CV$/, "SEND CV")
    .replace(/^only SEND /, "ASK only ").replace(send, "ASK ").replace(applyWith, "ASK ")
    // Keep a shared employer for "we require a CV and will not read letters".
    .replace(demand, (prefix, _, text) => prefix.startsWith("we ") &&
      /^CV (?:and|but) .+LETTER\b/.test(text.slice(prefix.length)) ? prefix : "ASK ")
    .replace(/^ASK both (?=of the following)/, "ASK ")
    .replace(/^ASK CV to apply (?=and |with or without )/, "ASK CV ")
    .replace(/^ASK of the following(?: documents)?(?: when you apply(?: online)?)? (?:- )?(?=(?:CV|LETTER) and )/, "ASK ")
    .replace(/(?: please| (?:for|in) this (?:competition|campaign|recruitment round|selection round)| for (?:this (?:role|post|job|position|vacancy)|these (?:roles|posts|jobs|positions|vacancies)))$/, "")
    .replace(/ (?:in|with|as part of) (?:(?:any|an|your|this|the) (?:application|submission)|applications|submissions)$/, "")
    .replace(/ from (?:applicants|candidates)$/, "")
    .replace(/LETTER when (?:submitting|uploading|sending|providing) CV$/, "LETTER with CV")
    .replace(/ (?:to|from) (?:the|this|your) application$/, "")
    .replace(/ for your application to be considered$/, "")
    .replace(/ or (?:ring|call|contact|phone) (?:the (?:office|team|branch)|us) (?:for|if you'd prefer) (?:an? )?(?:confidential|informal) (?:chat|discussion)(?: about the (?:role|post)| first)?$/, "")
    .replace(/ (?:to be shortlisted|before you (?:click|hit|press) SEND|when (?:you apply|applying)|with your application|to apply(?: for the (?:post|role|job|position|vacancy))?|in the first instance|to be considered)$/, "")
    .replace(/^(only CV|(?:ASK )?CV only|CV is the (?:only|sole) document we (?:will )?accept) for the initial (?:sift|stage)$/, "$1")
    .replace(/\b(?:mandatory|essential|compulsory)\b/g, "required")
    .replace(/ (?:entirely|completely|strictly) optional\b/g, " optional")
    .replace(/(?<! not|n't) (required|optional) for all (?:applicants|candidates)$/, " $1");
}

function requestObject(text: string) {
  if (!/^(?:ASK |(?:CV|LETTER).+ (?:must (?:reach|be)|required))/.test(text)) return text;
  const object = text.replace(/ and you(?:'ll| will) receive an? (?:acknowledgement|confirmation)(?: by e-?mail)?$/, "")
    .replace(/^ASK CV or (?:call|drop) in to (?:the|our) (?:\w+ )?(?:office|branch|shop) for a paper (?:application )?form if (?:that(?:'s| is) easier|you prefer)$/, "ASK CV")
    .replace(/^ASK CV so (?:we|(?:our|the) (?:\w+ )?manager) can (?:see|check) (?:where you(?:'re| are) based|your experience)$/, "ASK CV")
    .replace(/ and (?:we|i|one of our (?:recruiters|consultants))(?:'ll| will) (?:call you|give you a (?:ring|call)|(?:get|be) in touch(?: with shortlisted candidates)?)$/, "")
    .replace(/ (?:for consideration|(?:for|to arrange) (?:an? )?(?:(?:confidential|informal) )?(?:discussion|chat|call back)(?: with (?:our team|us|\w+)| from (?:our|the) (?:\w+ )?manager)?)$/, "")
    .replace(/^ASK CV (?:if you(?:'re| are) interested|if you(?:'d| would) like to join us|from everyone(?: who applies)?)$/, "ASK CV")
    .replace(/ (?:to (?:consider|process) your application|to (?:begin the process|get the process started))$/, "")
    .replace(deadline, "").replace(/ (?:in confidence|here|below|today|too|online|with us|(?:(?:to your application|please apply|today|online) )?HERE)$/, "");
  return requestTail(object);
}

// A ban on postal or agency CVs does not restrict a direct online applicant.
// Strip a route only when the whole remaining instruction rejects that route.
export function excludesOtherRoute(s: string) {
  s = s.replace(/^(?:please )?note (?:that )?/, "").replace(/\b(?:unsolicited|speculative) (?=CV from (?:recruitment )?agencies\b)/, "");
  if (/^no (?:(?:recruitment )?agency|agencies or third party) CV$/.test(s)) return true;
  if (/^no (?:speculative |unsolicited )?CV from (?:other |recruitment )?agencies(?:,? please)?$/.test(s)) return true;
  const plain = s.replace(/ (?:by (?:e-?mail|post|(?:tele)?phone)|over the phone|(?:from|through|via) (?:an? )?(?:recruitment |recruiting )?agenc(?:y|ies)(?: unless (?:our|the) (?:recruitment|resourcing|hr) team has instructed them(?: in writing)?)?)\b/, "");
  if (plain === s) return false;
  return plain === "DONOT SEND CV" || /^(?:CV|applications)$/.test(rejectedObject(plain.replace(/ take applications$/, " accept applications")) ?? "");
}

// These phrases close the preceding list. They say nothing on their own
// about whether that list already included a letter.
export function excludesExtras(s: string) {
  if (/\b(?:else|other|additional)\b/.test(s)) {
    const object = rejectedObject(s) ?? s.replace(/^(?:please )?DONOT SEND(?: us)? /, "");
    if (object !== s && /^(?:anything else|any (?:other|additional) (?:files|documents|attachments)(?: or messages)?)$/.test(object)) return true;
  }
  return /^(?:please )?SEND nothing (?:else|more)$/.test(s)
    || /^(?:nothing else|no (?:other|additional) documents(?: or messages)?)(?: (?:is|are|will be) (?:permitted|accepted|allowed))?$/.test(s)
    || /^(?:it is all (?:that )?we (?:will )?accept|any other material will (?:lead to|result in) rejection)$/.test(s)
    || /^(?:leave the message box (?:blank|empty)|no text is permitted in the message box|DONOT write anything in the box marked [“"]SEND LETTER[”"])$/.test(s);
}

function direction(raw: string) {
  const outcome = applicationDecision(raw);
  if (outcome) return outcome;
  const s = requestObject(raw);
  const status = letterStatus(s);
  if (status) return status;
  const extra = /^ASK CV (?:and|but) (.+)$/.exec(s);
  if (extra && excludesExtras(extra[1])) return "refused";
  const phrase = documentPhrase(s) ?? coordinated(s, normaliseDirective);
  if (phrase) return phrase;
  // A flattened list does not imply "and" unless its instruction covers
  // both items. Never discard an unknown item, qualifier or alternative.
  const list = s.replace(/\b(?:CV (?:- )?LETTER|LETTER (?:- )?CV)\b/, "LIST");
  if (/^ASK the following(?: documents)? and nothing (?:else|more) CV$/.test(s)) return "refused";
  if (/^(?:ASK (?:of )?the following(?: documents)?(?: and nothing (?:else|more))? LIST|(?:application documents )?LIST both(?: documents)? are required)$/.test(list)) return "required";
  if (/^(?:ASK CV (?:and complete the required fields|through|to get started)|CV (?:is )?required at this stage)$/.test(s)) return "neutral";
  if (/^CV is (?:sufficient|enough|all (?:that )?we need)(?: to get (?:started|things moving|the conversation started))?$/.test(s)) return "neutral";
  if (/^CV will do(?: for now| nicely)?(?: thanks)?$/.test(s)) return "neutral";
  if (/^(?:apply|(?:we (?:welcome|accept) )?applications?|applications are(?: invited)?) by CV$|^an application by CV is (?:fine|acceptable)$/.test(s)) return "neutral";
  if (/^(?:begins?|starts?) with CV$/.test(s)) return "neutral";
  if (/^(?:make sure|ensure)(?: that)? CV is (?:up to date|current)(?: before (?:applying|you apply))?$/.test(s)) return "neutral";
  if (/^ASK CV (?:and |making sure )(?:you )?SEND LETTER(?: as well| too)?$/.test(s)) return "required";
  if (/^ASK CV to be considered(?: for (?:one of )?(?:our|the) (?:roles|vacancies|position))?$/.test(s)) return "neutral";
  // A predicate on the pair governs both documents. A field or section
  // may instead require the applicant to enter text.
  if (s === "ASK CV and complete the required LETTER") return "required";
  const limited = s.replace(/ (?:enclosed|and nothing else|or we DONOT consider you)$/, "");
  if (limited !== s && limited.startsWith("ASK ") && documentPhrase(limited) === "required" && limited.includes("CV")) return "required";
  if (/^(?:(?:our )?(?:only )?(?:application|required) documents(?: are)?|(?:your )?application is complete (?:when|once) we (?:have|receive)) (?:both )?(?:CV (?:and|\+) LETTER|LETTER (?:and|\+) CV)$/.test(s)) return "required";
  if (/^(?:(?:ensure|make sure)(?: that)? )?(?:LETTER|CV and LETTER|LETTER and CV) must reach us$/.test(s)
    || /^(?:ensure|make sure)(?: that)? LETTER is (?:attached|included|submitted|provided)(?: with CV)?$/.test(s)
    || /^LETTER (?:is )?required (?:with|alongside) CV$/.test(s)
    || /^applications will only be (?:accepted|considered) (?:if accompanied by|with) LETTER$/.test(s)
    || /^no LETTER(?:\?| =| -)? no (?:application|interview|job|shortlisting)(?: for you)?$/.test(s)) return "required";
  if (/^(?:only CV (?:must|should|can|may) be (?:submitted|sent|provided|uploaded)|(?:we accept |applications (?:are )?by )CV (?:only|alone)|(?:ASK )?only (?:SEND )?CV(?: is required| (?:will be|is|are) (?:accepted|allowed|permitted))?)$/.test(s)
    || /^ASK (?:one|a single) (?:document|file) only (?:- )?CV$/.test(s)
    || /^(?:CV is the (?:sole|only) document we (?:will )?accept|the (?:sole|only) (?:document|thing) (?:we (?:will )?(?:accept|permit)|you (?:can|may) SEND(?: us)?)(?: at this stage)? is CV|DONOT SEND(?: us)? anything (?:apart from|except) CV|no other (?:files|documents) or messages will be accepted alongside CV)$/.test(s)
    || /^(?:just CV|CV only(?: please)? no LETTER(?: or other attachments)?)$/.test(s)
    || /^we (?:run|operate|are (?:running|operating)) (?:a )?CV-only (?:recruitment )?(?:process|campaign)(?: for this (?:role|post|job))?(?: and (?:will not|DONOT) accept LETTER)?$/.test(s)
    || s === "LETTER is not required and DONOT be included"
    || /^(?:keep your application to CV and nothing (?:more|else)|CV (?:only|alone|(?:please )?(?:- )?and nothing (?:more|else)|without LETTER|not LETTER|no LETTER|instead of LETTER|rather than LETTER|in place of LETTER))$/.test(s)) return "refused";

  // A complete CV demand can precede an independent letter instruction.
  // A bare "CV and ..." can share a predicate, so it must stay intact.
  const letter = s.replace(/^(?:ASK CV(?: only)?|CV (?:is )?required|CV only) (?:and |but |- )?(?:please |ask that you )?/, "");
  const statusOfLetter = letter !== s ? documentPhrase(letter) : undefined;
  if (statusOfLetter === "refused" || letter !== s && /^(?:we )?(?:will not|won't|DONOT) /.test(letter) && rejectedObject(letter) === "LETTER") return "refused";
  if (/^if you see (?:a )?(?:box|field) for LETTER (?:please )?leave it (?:blank|empty)$/.test(letter)
    || /^LETTER (?:(?:isn't|is not|aren't|are not) part of (?:the|our) (?:scoring|selection|shortlisting) process and )?(?:won't|will not) be (?:read|considered)$/.test(letter)) return "refused";
  if (/^(?:ASK )?CV only /.test(s)) return "unclear";
  if (statusOfLetter === "optional" || invitation(s, letter) || /^(?:you )?(?:may|can) apply(?: online| HERE)? with CV (?:alone(?: or SEND LETTER)?|without LETTER)$/.test(s)) return "optional";
  return "unclear";
}

// Recognise a complete invitation, including the common "CV is enough,
// but ..." framing. Do not discard a condition or a reason to write.
function invitation(s: string, letter: string) {
  const offer = letter.replace(/^CV is all we need(?: to get (?:the ball rolling|the conversation started))? (?:though|but) /, "")
    .replace(/ (?:but|though|although) we(?:'ll| will) (?:read one if supplied|give (?:you|your application) the same consideration either way)$/, "");
  if (/^(?:(?:you(?:'re| are) welcome|feel free) to |(?:you )?(?:may|can) )SEND (?:LETTER|a letter)(?: (?:along )?with CV)?(?: if you (?:wish|like|prefer)| but (?:it|this) is not (?:required|essential))?$/.test(offer)) return true;
  if (/^LETTER (?:isn't|is not|aren't|are not) part of (?:the|our) (?:scoring|selection|shortlisting) process$/.test(offer)) return true;
  if (/^ASK CV and SEND LETTER if you (?:like|wish|prefer)$/.test(s)) return true;
  if (/^ASK CV and if you (?:like|wish) LETTER(?: (?:telling us (?:a (?:bit|little) )?about yourself|introducing yourself))?$/.test(s)) return true;
  if (/^ASK CV and (?:feel free|you(?:'re| are) welcome) to SEND LETTER if there(?:'s| is) (?:anything|something) else you(?:'d| would) like us to know$/.test(s)) return true;
  if (/^there(?:'s| is) (?:a )?(?:space|room)(?: on the (?:next )?(?:screen|page|form))? for LETTER if you (?:like|wish|want) to SEND one$/.test(offer)) return true;
  if (/^(?:LETTER (?:is |are )?welcome|we(?:'d| would) (?:welcome|be (?:pleased|delighted|happy) to see) LETTER(?: with CV)?) (?:but |though )?(?:it(?:'s| is) up to you whether you SEND one|leaving it out (?:won't|will not) affect your (?:application|chances(?: of an? interview)?))$/.test(offer)) return true;
  if (/^(?:there is|there's) no need for LETTER$/.test(offer)) return true;
  if (/^we(?:'re| are) happy to receive LETTER(?: with (?:it|CV))? if you (?:wish|like)$/.test(letter)) return true;
  if (/^it(?:'s| is) (?:fine|ok) to SEND LETTER if the (?:site|form|website) asks for one$/.test(letter)) return true;
  if (/^if you(?:'d| would) like to SEND LETTER there(?:'s| is) (?:space|room) for one$/.test(letter)) return true;
  if (/^ASK CV(?: over)?(?: if you(?:'re| are) interested)? with or without LETTER$/.test(s)) return true;
  if (/^(?:we (?:also )?accept LETTER (?:if|should) you wish(?: to SEND one)?|we DONOT require LETTER(?: or references)? at this (?:point|stage))$/.test(s)
    || /^(?:you )?can apply with CV alone or SEND LETTER$/.test(s)
    || /^LETTER (?:field |box )?(?:is |are )?optional and will not affect (?:shortlisting|your application)$/.test(letter)
    || /^LETTER can be (?:helpful|useful)(?: when \w+ \w+)? but (?:including|sending|attaching) one is optional$/.test(letter)
    || /^(?:you )?(?:can|may) (?:skip|omit) LETTER section(?: if you like)?$/.test(letter)
    || /^(?:optional LETTER|if you (?:wish|like) LETTER)$/.test(letter)) return true;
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
  if (/\b(?:in|on) (?:the |your )?required LETTER\b/.test(text)) return true;
  const voluntary = /\b(?:optional|at your discretion|unless|only if|may|DONOT|not|no(?! more than| longer than)|encourage|if you (?:want to(?! (?:apply|join|be part of)\b)|wish|choose to|decide to))\b/;
  if (!voluntary.test(text)) {
    // A known request followed by a delivery, format or content direction
    // remains evidence of writing. Do not use the shorter phrase to attach.
    const at = text.search(/ (?:via|by e-?mail|in (?:pdf|word|a single)|as (?:one|a)|of (?:up to |no more than )?\d+|explaining|describing|outlining|and (?:SEND|write|complete|state|provide))\b/);
    if (at > 0 && documentPhrase(text.slice(0, at)) === "required") return true;
    if (/^LETTER (?:setting out|describing|explaining|outlining|showing) .+ (?:is|will be) (?:required|requested|needed)$/.test(text)) return true;
    if (/\bCV and (?:a )?required LETTER\b/.test(text)) return true;
    if (/^(?:tailor|adapt|personalise) (?:CV and )?LETTER (?:to|for) |^give us LETTER\b|^use LETTER (?:box|field|section) to /.test(text)) return true;
    if (/^LETTER (?:must|should|needs to) (?:contain|mention|state|SEND|explain|detail|address)\b/.test(text)) return true;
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
    // A third object can invalidate an otherwise explicit document list.
    if (employer.test(before) && /\bLETTER (?:and|plus) /.test(part) &&
        documentPhrase(before.replace(/CV (?:and )?$/, "") + "LETTER") === "required") return true;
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
  if (raw.includes("LETTER together with CV") && documentPhrase(raw.replace("LETTER together with CV", "LETTER")) === "refused") return true;
  const pair = raw.replace(/^(no )?(?:CV (?:and|or) LETTER|LETTER (?:and|or) CV) /, "$1PAIR ");
  if (/^(?:strictly )?no PAIR$/.test(pair)) return true;
  if (/^(?:no PAIR will|PAIR (?:won't|will not)) be (?:accepted|considered)(?: for this (?:post|role|competition))?$/.test(pair)) return true;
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
  if (employer.test(lead) && / (?:and|but|so)$/.test(lead)) {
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
  // "Take ... forward" describes a hiring decision. Keep that particle
  // distinct from an instruction to forward another file.
  const particle = / forward(?: only (?:if|when) .+)?$/.test(sentence);
  const body = instructionBody(particle ? action.replace(/ SEND(?=$| only (?:if|when) )/, " forward") : action);
  const raw = normaliseDirective(body);
  // Only an explicitly labelled Apply control can close a list. An
  // unlabelled link may have a different destination or a separate form.
  const list = / [|/] |\b(?:required|mandatory|optional|documents|requirements|following|checklist|how to apply|what to SEND|applications CV)\b/.test(action)
    ? documentList(boardRoute(action.replace(deadline, "").replace(/ (?:please )?use (?:the )?apply(?: now| for this job)? (?:button|link)(?: below| above| provided)?$/, ""))
      .replace(/[():,]/g, " ").replace(/ +/g, " ").trim()
      .replace(/^(?:(?:to be considered|to put yourself forward) )?(?:please )?(?:SEND|we require) /, "ASK ")
      .replace(/ (?:·|–|-|•) (?=CV|LETTER|required|optional|not permitted|the process|documents to SEND|two interviews)/g, " ")
      .replace(/ (?:(?:prohibited|forbidden|banned))\b/g, " not permitted")
      .replace(/\b(?:mandatory|essential|compulsory)\b/g, "required"))
    : undefined;
  // "We need a CV and provide a letter" describes the employer's
  // action. An applicant can only inherit a directive addressed to them.
  const supply = / CV (?:and|but) ((?:DONOT|can|may|must|should|needs? to|have to) )?(?:also )?(?:SEND|omit|skip|leave out) LETTER\b/.exec(body);
  const employerSends = !!supply && employer.test(body.replace(/^we(?:'d|'ll) /, "we ")) &&
    (!!supply[1] || !body.slice(0, supply.index).includes("SEND")) &&
    !/\b(?:LETTER|STATEMENT|EMAIL)\b/.test(body.replace(supply[0], " "));
  const letterAlone = /^all (?:that )?we (?:need|require|ask for)\b/.test(body) && /\bLETTER\b/.test(body) && !/\bCV\b/.test(body);
  const rule = employerSends || letterAlone ? "unclear" : list ?? (raw === "ASK LETTER to CV" && /\battach LETTER to CV$/.test(sentence)
    ? "required" : direction(raw));
  const writing = /\b(?:LETTER|STATEMENT|EMAIL)\b/.test(sentence);
  const unresolved = rule === "unclear" && !workLetter(action);
  const mixed = unresolved ? mixedEvidence(raw) : undefined;
  const refused = unresolved && !employerSends && (mixed?.refused || separateRefusal(action, raw, source) ||
    /^(?:apply now )?CV (?:- )?(?:mandatory|required) LETTER (?:- )?(?:not permitted|prohibited) (?:declaration of interest|portfolio|work sample|references) (?:- )?(?:mandatory|required)$/.test(action) ||
    /^(?:application (?:requirements|documents) )?(?:CV and LETTER|LETTER and CV) (?:are )?not permitted$/.test(raw));
  const suggested = unresolved && !employerSends && writing && (mixed?.suggested ||
    /\b(?:documents|files) required (?:at|on) (?:submission|application)[: ]+CV LETTER\b|\bLETTER(?: *\.{2,}|:| -)? *required\b/.test(action) ||
    ((!refused || /\b(?:STATEMENT|EMAIL)\b/.test(raw)) && writingHint(sentence, raw)));
  return { rule, writing, suggested, refused, list: !!list || /\bthe following\b/.test(action) };
}
