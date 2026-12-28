// Whitespace wraps inside instructions. Keep conditions, subjects and
// negations attached to their objects until the full clause is understood.
export function advertText(description: string) {
  return description.normalize("NFKD").toLowerCase().replace(/[\p{M}\u00ad\u200b-\u200d]/gu, "")
    .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-").replace(/\n\s*\n|[•▪●]/g, " • ").replace(/\s+/g, " ")
    .replace(/\bc\.v\.(?:'s|s)?(?=\W|$)|\b(?:cv'?s?|curricul(?:um|a) vitae|resumes?)\b/g, "CV")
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
export const submissionVerbs = /\b(?:send|submit|upload|provide|attach|include|enclose|supply|add|forward)\b/g;

export const applicantPrefix = /^(?:you|your application|(?:all )?(?:applicants|candidates|applications)) (?:must |should |are (?:asked|required) to |(?=SEND |DONOT |may |apply with ))/;

// Discard only a fully recognised date at the end of a request. A deadline
// with a destination or another condition stays part of the instruction.
export const deadline = / (?:by|before) (?:(?:noon|midday|\d{1,2}(?::\d\d)? ?(?:am|pm))(?: on)? )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:the )?closing date)$/;

// These instructions matter even in a sentence with no document name.
const response = /\b(?:write|answer|explain|describe|outline|tell us|set out|state|specify|indicate|detail|list|confirm|let us know|give us|give details)\b/;
const subject = /\b(?:us|your|their|details of|(?:why|how|what|whether|when|date) (?:you|they)|criteria|suitability|salary|availability|notice period|(?:brief|short|written) (?:account|summary|answer|response)|(?:the|these|our|following|screening|application) questions?)\b/;
const material = /\b(?:documents?|files?|attachments?|forms?|questionnaires?|statements?|referees?|references?|portfolios?|videos?|samples?|showreels?|certificates?|transcripts?|photographs?|essays?|paragraphs?|letters?|cover sheets?|proof of (?:identity|address|eligibility)|examples? of (?:your|their) work|(?:written|personal) (?:answers?|responses?)|(?:following|screening) questions?|salary expectations?)\b/;
const delivery = /\b(?:e-?mail|by post|in person|address|portal|web ?site|link|directly|via|through|elsewhere|(?:careers|recruitment) (?:site|page|platform|system)|qr code)\b/;
const applying = /\b(?:apply|applying|applications?|submissions?)\b/;
const restriction = /\b(?:no|DONOT|not|unable|without|reject\w*|disqualif\w*|ignor\w*|instead|never|won't|refus\w*|only|forbidden|prohibited|banned|avoid|barred|discourag\w*)\b/;
const duty = /\b(?:must|should|require[ds]?|request(?:ed)?|mandatory|need(?:ed)?|expect|bring|complete|essential|ask for|compulsory|have to)\b/;
const format = /\b(?:pdfs?|docx?|file size|word format|(?:word|page|character) (?:limit|count)|maximum length|subject line|file ?name|(?:one|single|combined) (?:document|file)|handwritten)\b|\b(?:\d+|one|two|a|single)[ -](?:a4 )?(?:words?|pages?|characters?|sides?|[mk]b)\b/;
const anonymity = /\b(?:anonymi[sz]e|anonymous|(?:omit|remove|leave out|DONOT (?:give|SEND)) (?:any |your |all )?(?:identifying|personal|contact|name|photograph))\b/;
const automated = /\b(?:ai|artificial intelligence|chatgpt|chatbots?|automated|language models?|text generators?|writing assistants?)\b/;

// "One" may refer back to a document. Don't mistake a shift pattern or
// experience requirement for a request to include one.
function followUp(s: string, obligation: boolean) {
  if (/^(?:unless|except|only if|only for)\b|\b(?:it|one|them) (?:if|unless)\b/.test(s)) return true;
  if (!obligation) return false;
  return /\b(?:one(?![- ](?:of|other|years?|months?|weeks?|days?|weekends?|hours?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b)|them|theirs|others|other (?:applicants|candidates)|do so|everyone else)\b/.test(s)
    || /\b(?:this|it|the above) (?:applies|does|must|should|needs?|will|is(?! \w+ that))\b/.test(s)
    || /\b(?:SEND|without|require|request|need|expect|bring|complete) (?:it|this)\b/.test(s)
    || /\b(?:internal|external) (?:candidates|applicants) only$/.test(s);
}

export type Constraint = "unclear" | "delivery" | "format" | "authorship";

function authorship(s: string) {
  if (/\b(?:without assistance|(?:your|their) own (?:work|words)|write (?:it|this) yourself)\b/.test(s)) return true;
  if (!automated.test(s)) return false;
  if (/\bduring (?:the |your )?(?:test|interview|assessment)\b/.test(s)
    && !/\b(?:apply|applications?|CV|LETTER|STATEMENT|draft|written|messages?|submissions?|materials?)\b/.test(s)) return false;
  return restriction.test(s) || /\b(?:disclos\w*|declar\w*|refrain|authori[sz]\w*|applicants? must)\b/.test(s);
}

// Imperatives can be duties ("Write SQL", "Answer customer questions").
// Start with instructions about the application, then look at the subject
// and object before treating other verbs as instructions to the applicant.
export function otherConstraint(sentence: string, hasDocument: boolean): Constraint | undefined {
  const s = sentence.replace(submissionVerbs, "SEND");
  if (/^(?:please )?(?:apply(?: now| online| through this site)?|complete the online application|use the apply button to SEND your application)$/.test(s.replace(deadline, ""))) return;
  if (/^(?:use the link below to apply|apply (?:using|via) the link (?:provided|below))$/.test(s)) return;
  if (authorship(s)) return "authorship";
  if (format.test(s) || anonymity.test(s) || /\b(?:page (?:must|should)|name the file)\b/.test(s)) return "format";
  if (/\b(?:EMAIL|message (?:field|box)|SEND (?:it )?to|DONOT apply|apply (?:online )?at|redirected to)\b/.test(s)) return "delivery";

  const application = applying.test(s);
  const obligation = restriction.test(s) || duty.test(s);
  const addressed = s.replace(applicantPrefix, "");
  const request = /^(?:please(?! note )|kindly|e-?mail|to apply|how to apply|to be considered)\b/.test(s)
    || /\b(?:must|should|need to|required to|asked to|please|kindly|also) SEND\b/.test(s);
  if (/\b(?:be (?:included|submitted|attached|uploaded|supplied)|quote (?:the )?(?:job |vacancy )?ref(?:erence)?|tell us|let us know)\b/.test(s)) return "unclear";
  if (response.test(s) && subject.test(s) && (response.exec(addressed)?.index === 0 || request || obligation || application || /\bask you to\b/.test(s))) return "unclear";
  if (hasDocument && followUp(s, obligation || /\bSEND\b/.test(s))) return "unclear";

  if (!request && !/\b(?:CV|LETTER|STATEMENT)\b/.test(s)) {
    if (/^(?:we (?:particularly )?welcome applications|applications are (?:encouraged|welcomed?)) from /.test(s)
      && !delivery.test(s) && !material.test(s) && !/\b(?:SEND|must|only)\b/.test(s)) return;
    if (/^(?:our \w+|the team|you will|you'll|we) (?:also )?(?:provide|send|keep|review|manage|maintain|process|help|deal|handle|work|prepare|write|issue|answer|support)\b/.test(sentence) && !obligation &&
        !/\b(?:us|your application|to apply|when applying|please|you (?:should|must))\b/.test(sentence)) return;
    if (/^(?:experience (?:with|of|in)|knowledge of|customers |clients )/.test(s) && !application && !/\bSEND\b/.test(s)) return;
    if (/^references (?:will|are) (?:only )?(?:be )?(?:requested|taken up|checked) (?:after|following) (?:an? )?(?:offer|interview)(?: is made)?$/.test(s)) return;
  }
  if ((application || request || restriction.test(s) || /\b(?:must|should) (?:use|go|visit|follow|be made|be sent)\b/.test(s)) && delivery.test(s)) return "delivery";
  if (application && (obligation || material.test(s) || /\b(?:SEND|your application|to apply|when applying)\b/.test(s))) return "unclear";
  if (request || /^(?:SEND|return|download|complete) /.test(s)) return "unclear";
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
