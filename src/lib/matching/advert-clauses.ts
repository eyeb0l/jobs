// Whitespace wraps inside instructions. Keep conditions, subjects and
// negations attached to their objects until the full clause is understood.
export function advertText(description: string) {
  return description.normalize("NFKD").toLowerCase().replace(/[\p{M}\u00ad\u200b-\u200d]/gu, "")
    .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-").replace(/\n\s*\n|[•▪●]/g, " • ").replace(/\s+/g, " ")
    .replace(/\bc\.v\.(?:'s|s)?(?=\W|$)/g, "CV");
}

export function documentsIn(text: string) {
  return text.replace(/[\s•]+/g, " ").trim()
    .replace(/\b(?:cv'?s?|curricul(?:um|a) vitae|resumes?)\b/g, "CV")
    .replace(/\b(?:cover(?:ing)?[ -]?(?:letters?|notes?|messages?)|letters? of (?:application|interest|intent|introduction|motivation)|(?:application|motivation(?:al)?) letters?)\b/g, "LETTER")
    .replace(/\b(?:(?:application|supporting|personal|cover(?:ing)?|motivation(?:al)?)[ -]statements?|statements? (?:of (?:interest|suitability|motivation|support)|in support))\b/g, "STATEMENT")
    .replace(/\b(?:cover(?:ing)? e-?mails?)\b/g, "EMAIL")
    .replace(/\b(?:do not|don't|must not|mustn't|should not|shouldn't|cannot|can't)\b/g, "DONOT")
    .replace(/\b(?:up[- ]to[- ]date|current|updated|latest|recent) (?=CV)/g, "")
    .replace(/\b(?:brief|short|formal) (?=LETTER|STATEMENT|EMAIL)/g, "")
    .replace(/\b(?:a|an|any|your|their|the) (?=(?:optional )?(?:CV|LETTER|STATEMENT|EMAIL)\b)/g, "")
    .replace(/\b(?:(?:a|your) )?(?:recent )?copy of CV\b/g, "CV");
}

// Keep "we provide" and "your duties include" in their original voice
// until we know which sentence we are reading.
export const submissionVerbs = /\b(?:send|submit|upload|provide|attach|include|enclose|supply|add|(?<!look )(?<!looking )(?<!go )forward)\b/g;

export const applicantPrefix = /^(?:you|your application|(?:all )?(?:applicants|candidates|applications)) (?:must |should |are (?:asked|required) to |(?=SEND |DONOT |may |apply with ))/;

// Discard only a fully recognised date at the end of a request. A deadline
// with a destination or another condition stays part of the instruction.
export const deadline = / (?:by|before) (?:(?:noon|midday|\d{1,2}(?::\d\d)? ?(?:am|pm))(?: on)? )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:the )?closing date)$/;

// These instructions matter even in a sentence with no document name.
const response = /\b(?:write|answer|explain|describe|outline|tell us|set out|state|specify|indicate|detail|list|confirm|let us know|give us|give details|mention)\b/;
const subject = /\b(?:us|your|their|details of|(?:why|how|what|whether|when|date) (?:you|they)|criteria|suitability|salary|availability|notice period|(?:brief|short|written) (?:account|summary|answer|response)|(?:the|these|our|following|screening|application) questions?)\b/;
const material = /\b(?:documents?|files?|attachments?|forms?(?! of\b)|application packs?|questionnaires?|statements?|referees?|references?|portfolios?|videos?|samples?|showreels?|certificates?|transcripts?|photographs?|essays?|paragraphs?|letters?|cover sheets?|proof of (?:identity|address|eligibility)|examples? of (?:your|their) work|(?:written|personal) (?:answers?|responses?)|(?:following|screening) questions?|salary expectations?)\b/;
const delivery = /\b(?:e-?mail|by (?:post|phone)|in person|address|portal|web ?site|link|directly|via|through|elsewhere|(?:careers|recruitment) (?:site|page|platform|system)|qr code)\b/;
const applying = /\b(?:apply|applying|applications?|submissions?)\b/;
const restriction = /\b(?:no|DONOT|not|unable|without|reject\w*|disqualif\w*|ignor\w*|instead|never|won't|refus\w*|only|forbidden|prohibited|banned|avoid|barred|discourag\w*)\b/;
const duty = /\b(?:must|should|require[ds]?|request(?:ed)?|mandatory|needs?|needed|expect|bring|complete|essential|ask for|asked to|compulsory|have to)\b/;
const format = /\b(?:pdfs?|docx?|file size|word format|(?:word|page|character) (?:limit|count)|maximum length|subject line|file ?name|(?:one|single|combined) (?:document|file)|handwritten)\b|\b(?:\d+|one|two|a|single)[ -](?:a4 )?(?:words?|pages?|characters?|sides?|[mk]b)\b/;
const anonymity = /\b(?:anonymi[sz]e|anonymous|(?:omit|remove|leave out|DONOT (?:give|SEND)) (?:any |your |all )?(?:identifying|personal|contact|name|photograph))\b/;
const automated = /\b(?:ai|artificial intelligence|chatgpt|chatbots?|automated|language models?|text generators?|writing assistants?)\b/;

// Pronouns can carry a condition into the next sentence. "One" as a
// determiner (one Saturday, one year) does not refer back to a document.
function followUp(s: string, obligation: boolean) {
  if (/^(?:unless|except|only if|only for)\b|\b(?:it|one|them) (?:if|unless)\b/.test(s)) return true;
  if (!obligation) return false;
  return /\b(?:one(?![- ](?:of|other|full|years?|months?|weeks?|days?|weekends?|hours?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b)|them|theirs|others|other (?:applicants|candidates)|do so|everyone else)\b/.test(s.replace(/\b(?:at least|more than|less than|around|every) one (?:scheme|funding|year|day|hour|project|programme|department)/g, ""))
    || /\b(?:this|it|the above) (?:applies|does|must|should|needs? to|will (?:only|have to)|is (?:mandatory|compulsory|required))\b/.test(s)
    || /\b(?:SEND|without|require|request|need|expect|bring|complete) (?:it|this)\b/.test(s)
    || /\b(?:internal|external) (?:candidates|applicants) only$/.test(s);
}

export type Constraint = "unclear" | "delivery" | "format" | "authorship" | "response";

function authorship(s: string) {
  if (/\b(?:human[- ]written|drafted by the applicant|without assistance|(?:your|their) own (?:work|words)|write (?:it|this) yourself)\b/.test(s)) return true;
  if (!automated.test(s)) return false;
  if (/\bduring (?:the |your )?(?:test|interview|assessment)\b/.test(s)
    && !/\b(?:apply|applications?|CV|LETTER|STATEMENT|draft|written|messages?|submissions?|materials?)\b/.test(s)) return false;
  if (/^(?:experience (?:with|of|using)|working with|familiarity with)\b/.test(s)
    && !/\b(?:apply|applicants?|applications?|CV|LETTER|STATEMENT|draft|written|submissions?|permitted|allowed|prohibited)\b/.test(s)) return false;
  return restriction.test(s) || /\b(?:disclos\w*|declar\w*|refrain|authori[sz]\w*|applicants? must)\b/.test(s);
}

const consent = /\b(?:agree|acknowledge|confirm|consent|certify|acceptance|declare|accept (?:the|our) terms)\b/;
const detail = /\b(?:salary expectations?|expected salary|notice period|earliest start date|preferred (?:location|shift)|contact details|eligibility|availability|reference number)\b/;
const fieldRequest = /\b(?:this|that|the|your) (?:letter|message|response|statement|answer|attachment)\b/;
const ask = /\b(?:tell us|let us know|give us|we (?:also )?(?:ask|expect) you to|you (?:must|should|need to)|please|kindly)\b/;

// A standard covering letter cannot guarantee a particular answer. This
// also applies to follow-up sentences with no document name.
function specificResponse(s: string, hasDocument: boolean) {
  if (/\b(?:screening|application) questions?\b/.test(s) || (/\b(?:applying|apply|application|submitting|SEND)\b/.test(s) && consent.test(s))) return true;
  if (/\b(?:adjustments?|accommodations?)\b/.test(s) && /\bif you (?:require|need|have)\b/.test(s) && !detail.test(s)) return false;
  if (/\b(?:quote (?:the )?(?:job |vacancy )?ref(?:erence)?|tell us|let us know|give us|address (?:each|all|the) .{0,40}criteria)\b/.test(s)) return true;
  if (hasDocument && (fieldRequest.test(s) || /\b(?:in it|it needs to|it should|it must)\b/.test(s))) return true;
  if (detail.test(s) && /\b(?:state[ds]?|supply|give|mention|SEND|must|ask|note|require[ds]?)\b/.test(s)) return true;
  const addressed = s.replace(applicantPrefix, "");
  const action = response.exec(addressed);
  return !!action && (action.index === 0 || ask.test(s) || duty.test(s) || applying.test(s)) && subject.test(addressed.slice(action.index, action.index + 90));
}

// The online Apply button is the current route. A separate form, address,
// portal or route with missing details needs a person.
function standardRoute(s: string) {
  return /^(?:please )?(?:apply(?: now| online| through this site)?|complete the online application|use the apply button to SEND your application|use the link below to apply|apply (?:using|via) the (?:link|button) (?:provided|below))$/.test(s.replace(deadline, ""));
}

const inRole = /^(?:experience (?:with|of|in)|knowledge of|customers|clients|your (?:role|day|duties)|(?:our \w+|the team|you will|you'll|we) (?:also )?(?:provide|send|keep|review|manage|maintain|process|help|deal|handle|work|prepare|write|issue|answer|support|use))\b/;
const later = /^(?:if (?:both sides|you (?:are|have been) invited to interview)|at (?:the )?interview|after (?:an? )?(?:offer|interview)|the (?:successful (?:applicant|candidate)|person appointed)|once we have made (?:an? )?(?:conditional )?offer)\b/;

export function otherConstraint(sentence: string, hasDocument: boolean): Constraint | undefined {
  const s = sentence.replace(submissionVerbs, "SEND");
  if (standardRoute(s) || /^(?:(?:how )?to apply|application (?:process|requirements))[:]?$/.test(s)) return;
  if (authorship(s)) return "authorship";
  if (format.test(s) || anonymity.test(s) || /\b(?:page (?:must|should)|name the file)\b/.test(s)) return "format";
  if (/\b(?:EMAIL|message (?:field|box)|SEND (?:it )?to|DONOT apply|apply (?:online )?at|redirected to|(?:phone|call) .{0,40}to apply)\b/.test(s)) return "delivery";
  if (specificResponse(s, hasDocument)) return "response";

  const application = applying.test(s);
  const obligation = restriction.test(s) || duty.test(s);
  const explicit = /\b(?:must|should|have to|need to|required to|asked to|please|kindly|also) SEND\b/.test(s);
  if (application && /^(?:we (?:particularly )?welcome applications|applications are (?:encouraged|welcomed?)) from /.test(s)
    && !delivery.test(s) && !material.test(s) && !/\b(?:SEND|must|only)\b/.test(s)) return;
  if (hasDocument && followUp(s, obligation || /\bSEND\b/.test(s))) return "unclear";
  if (!/\b(?:please|us|now|applicants?|attach|upload|submit|include|enclose|your application|to apply|when applying|must|should|need to apply)\b/.test(sentence)) {
    if (inRole.test(sentence) || later.test(s) || /\b(?:present|bring|show) .{1,40} at (?:the )?interview$/.test(s)) return;
    if (/^references (?:will|are) (?:only )?(?:be )?(?:requested|taken up|checked) (?:after|following) (?:an? )?(?:offer|interview)(?: is made)?$/.test(s)) return;
  }
  if (explicit || /\bbe (?:included|submitted|attached|uploaded|supplied)\b/.test(s)) return "unclear";

  const imperative = s.replace(applicantPrefix, "").replace(/^(?:please|kindly) /, "");
  const submission = /^(?:SEND|return|download|request|fill (?:out|in)|complete|e-?mail)\b/.test(imperative);
  const route = /\b(?:apply|applying|applications?|submissions?|submitted|accepted|must (?:use|go|visit|follow)|only (?:via|through|by|accept))\b/.test(s);
  if (delivery.test(s) && (route || submission || /^please (?:use|follow|visit)\b/.test(s))) return "delivery";
  if (/^(?:if you (?:require|need|have)\b.*|please let us know if you (?:require|need|have) .*)(?:adjustment|accommodation)s?\b/.test(s) && !material.test(s) && !explicit) return;
  if (application) {
    if (/\b(?:(?:to apply(?! for\b)|when applying)(?!$)|with (?:your|the) application|apply (?:on|via|using|at|by|in|with|through)|(?:your|the) application (?:needs?|must|should|requires?)|SEND (?:your |the )?application)\b/.test(s)) return "unclear";
    if (/\b(?:applications?|submissions?|apply button)\b/.test(s) && !/\b(?:we welcome your application|all sections of the community|late applications DONOT be accepted)\b/.test(s) && (obligation || material.test(s) || /\bSEND\b/.test(s))) return "unclear";
  }
  if (/^(?:to be considered|(?:please )?(?:follow|read) (?:the |our )?(?:instructions|guidance))\b/.test(s)) return "unclear";
  if (submission && (!/^provide\b/.test(sentence) || material.test(s) || subject.test(s) || /\b(?:proof|evidence|details)\b/.test(s))) return "unclear";
  if ((obligation || /\b(?:SEND|submitted|uploaded|return|download|attach|enclosed)\b/.test(s)) && material.test(s)) return "unclear";
}

// Advice about preparing a CV, or a list of personal data an employer
// holds, is not an instruction. Never skip an accompanying demand.
export function background(s: string) {
  if (restriction.test(s) || duty.test(s) || format.test(s) || /\b(?:please|apply|applying|attach|submit|upload|send|enclose|provide|supply|add|forward|also|instead|if|unless|but|except)\b/.test(s)) return false;
  return /\b(?:we (?:can )?(?:help with|offer) CV (?:preparation|advice|writing)|help with your job search writing CV)\b/.test(s)
    || /\b(?:profile|personal) data (?:may )?includes? .+ (?:contained|included) in (?:CV|LETTER)\b/.test(s)
    || /\byou (?:may|can) use (?:ai|artificial intelligence) to (?:edit|improve|proofread) (?:CV|LETTER)\b/.test(s);
}
