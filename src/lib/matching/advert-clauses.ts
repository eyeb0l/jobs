import { workplacePredicates } from "./advert-valency";
import { writingNotice, restriction } from "./advert-writing";
export { writingRule, continuesToolRule } from "./advert-writing";
import { employerProcessing, applicantInformation } from "./advert-processing";
import { workDuties } from "./advert-duties";
import { staffNotice, workingAlone } from "./advert-facts";
import { advertWords } from "../text";
import { laterEvidence } from "./advert-frames";

// Whitespace wraps inside instructions. Keep conditions, subjects and
// negations attached to their objects until the full clause is understood.
export function advertText(description: string) {
  let s = description;
  if (/[^\x00-\x7F]/.test(s)) {
    s = s.normalize("NFKD").replace(/[\p{M}\u00ad\u200b-\u200d\ufeff]/gu, "")
      .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-").replace(/[▪●]/g, "•");
  }
  s = advertWords(s);
  if (s.includes("@")) s = s.replace(/\b[\w.%+-]{1,64}@[\w.-]{1,250}\.[a-z]{2,63}\b/g, "ADDRESS");
  return s.replace(/\bc(?:\. ?| )v\.?(?:'s|s)?(?=\W|$)/g, "CV")
    .replace(/\b(?:a\. ?i\.?|gen[ -]?ai|chat[ -]?gpt|llms?)(?=\W|$)/g, "ai");
}

export const negations = /\b(?:do not|don't|must not|mustn't|should not|shouldn't|cannot|can't)\b/g;

export function documentsIn(text: string) {
  const sentence = text.trim()
    .replace(/(?<!\.)\.{2,}(?= *(?:optional|required|mandatory|not permitted|prohibited)\b)/g, " ")
    .replace(/ {2,}/g, " ")
    // Keep “and cannot” and descriptions of what we supply attached to
    // their subject before different verbs collapse into DONOT SEND.
    .replace(/, (?=and (?:cannot|can't|(?:do not|don't) (?:provide|supply))\b)/g, " ")
    .replace(negations, "DONOT");
  if (!/\b(?:CV|cv|curricul|resum|cover|letter|statement|few lines)/.test(sentence)) return sentence;
  return sentence
    .replace(/\bwrite (?:us )?(?:a |your )?(?:short |brief )?letter\b(?=.{0,55}\b(?:application|explaining|describing|stating|on why|saying why|to the (?:hiring|selection) panel)\b)/g, "write STATEMENT")
    .replace(/\b(?:cv'?s?|curricul(?:um|a) vitae|resumes?)\b/g, "CV")
    .replace(/\b(?:cover(?:ing)?[ -]?(?:letters?|notes?|messages?)|letters? of (?:application|interest|intent|introduction|motivation)|(?:application|motivation(?:al)?) letters?)\b/g, "LETTER")
    .replace(/\b(?:(?:application|supporting|personal|cover(?:ing)?|motivation(?:al)?)[ -]statements?|statements? (?:of (?:interest|suitability|motivation|support)|in support))\b/g, "STATEMENT")
    .replace(/\b(applications? (?:must|should) (?:include|contain)|please (?:supply|submit|upload|include|attach)) a statement$/, "$1 STATEMENT")
    .replace(/\b(?:a few lines (?:about|on|explaining|describing)|(?:separate )?statement(?= (?:of (?:no (?:more|less) than |up to )?\d+ words|(?:showing|explaining|demonstrating|outlining|describing) (?:how|why|your))\b))/g, "STATEMENT")
    .replace(/\b(?:cover(?:ing)? e-?mails?)\b/g, "EMAIL")
    .replace(/\b(?:up[- ]to[- ]date|current|updated|latest|(?:most )?recent) (?=CV)/g, "")
    .replace(/\b(?:brief|short|little|formal) (?=LETTER|STATEMENT|EMAIL)/g, "")
    .replace(/\b(?:a|an|any|your|their|the) (?=(?:optional )?(?:CV|LETTER|STATEMENT|EMAIL)\b)/g, "")
    .replace(/\b(?:(?:an?|your) )?(?:up[- ]to[- ]date |recent |latest )?copy of CV\b/g, "CV");
}

// Keep "we provide" and "your duties include" in their original voice
// until we know which sentence we are reading.
export const submissionVerbs = /\b(?:send|submit|upload|provide|attach|include|enclose|supply|add|(?<!look )(?<!looking )(?<!go )(?<!fast )(?<!fast-)(?<!yourself )forward)\b/g;

export const applicantPrefix = /^(?:you|your application|(?:(?:all|interested|direct|suitable) )?(?:applicants|candidates|applications)) (?:must |should |are (?:asked|required) to |(?=SEND |DONOT |may |apply with ))/;

// Discard only a fully recognised date at the end of a request. A deadline
// with a destination or another condition stays part of the instruction.
const weekday = "(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const date = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)? (?:january|february|march|april|may|june|july|august|september|october|november|december)(?: \\d{4})?";
const time = "(?:(?:12 )?noon|midday|midnight|\\d{1,2}(?::\\d\\d)? ?(?:am|pm))";
export const deadline = new RegExp(" (?:by|before) (?:" + time + "(?: on)? )?(?:(?:next )?" + weekday + "(?: lunchtime| at " + time + ")?(?: " + date + ")?|(?:the )?closing date(?: shown)?|the end of (?:the|this) (?:week|month)|" + date + ")$");

// These instructions matter even in a sentence with no document name.
const response = /\b(?:write|answer|say|explain|describe|outline|tell us|set out|state|specify|indicate|detail|list|confirm|let us know|give(?= (?:us|your|details|examples?|an? (?:example|short|brief))\b)|mention)\b/;
const responseObject = new RegExp(response.source + " (?:how|why|what|when|where|which|whether|your|details of|the earliest|the names?|(?:an? )?examples? of|(?:one|two|three) referees?|(?!if you\\b)(?:[\\w-]+ ){0,5}you)\\b");
const subject = /\b(?:us|you|your|their|details of|a (?:paragraph|note|letter|summary)|(?:why|how|what|whether|when|date) they|criteria|suitability|salary|availability|notice period|(?:brief|short|written) (?:account|summary|answer|response)|(?:the|these|our|following|screening|application) questions?)\b/;
const material = /\b(?:signed copies|documents?|files?|attachments?|forms?(?! of\b)|application packs?|questionnaires?|statements?|referees?|references?|portfolios?|videos?|samples?|showreels?|certificates?|transcripts?|photographs?|essays?|paragraphs?|letters?|cover sheets?|(?:proof|evidence) of|examples? of|(?:written|signed) (?:permission|consent|confirmation)|declarations?|(?:copies|a (?:scan|copy)) of|(?:written|personal|short|brief) (?:answers?|responses?|introductions?|notes?|summar(?:y|ies))|(?:following|screening) questions?|salary expectations?)\b/;
const delivery = /\b(?:e-?mail|by (?:post|(?:tele)?phone)|in person|address|portal|web ?site|link|directly|via|through|elsewhere|(?:careers|recruitment) (?:site|page|platform|system)|qr code)\b/;
const applying = /\b(?:apply|applying|applications?|submissions?)\b/;
const duty = /\b(?:must(?!-(?:have|stock|see|read)\b)|should|require[ds]?|request(?:ed)?|(?:(?:(?:would|should|we'd) (?:also )?(?:like|love)|(?:want|expect|wish|need)s?) to (?:see|receive|read|review))|mandatory|needs?|needed|expect|bring|complete|essential|ask for|asked to|compulsory|have to)\b/;
const format = /\b(?:pdfs?|docx?|file size|word format|(?:word|page|character) (?:limit|count)|maximum length|subject line|file ?name|(?:same|one|single|combined) (?:document|file|attachment|upload)|handwritten)\b|\b(?:\d+|one|two|three|four|five|a|single)[ -](?:a4 )?(?:words?|pages?|characters?|sides?|[mk]b)\b/;
const anonymity = /\b(?:anonymi[sz]e|anonymous|without (?:disclosing|identifying|revealing)|(?:omit|remove|leave out|DONOT (?:give|SEND)) (?:any |your |all )?(?:identifying|personal|contact|names?|photograph))\b/;
const identifiers = /\b(?:names?|initials|(?:e-?mail|home|your) address|contact details|(?:personal|identifying) (?:details|information)|yourself)\b/;

// Pronouns can carry a condition into the next sentence. "One" as a
// determiner (one Saturday, one year) does not refer back to a document.
function followUp(s: string, obligation: boolean) {
  if (/^(?:only (?:the )?(?:one|first|second|former|latter)|(?:the )?(?:first|second|former|latter|item [1-9])|these|those|each|neither|either|both|they)(?: of (?:these|them)| document| file| item)? (?:(?:are|is|will be) (?:not |only )?(?:to|permitted|optional|compulsory|required|mandatory|allowed|accepted|prohibited|banned|essential|needed|for|excluded|rejected)|should|must|shall|has to|have to|needs? to|can only|may only|requires?|cannot|DONOT|not)\b/.test(s)) return true;
  if (/\b(?:unless you|except|only if you are)\b|^(?:unless|only if|only for|(?:but )?(?:mandatory|required|compulsory|optional|prohibited|not accepted) (?:if|for|unless|when)|nothing else)\b|\b(?:it|one|them) (?:if|unless)\b/.test(s)) return true;
  const command = s.replace(applicantPrefix, "").replace(/^(?:please|kindly) /, "");
  if (/^(?:start|begin|end|finish|sign|date|write|handwrite|limit|keep|put|mark|label|address|combine) (?:yours|both|them|it|this|with)\b/.test(command)) return true;
  if (/\b(?:anything else|nothing else|any other material|all (?:that )?we (?:will )?accept)\b/.test(s)) return true;
  if (!obligation) return false;
  return /\b(?:one(?![- ](?:of|other|full|years?|months?|weeks?|days?|weekends?|hours?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b)|them|theirs|others (?:must|should|have to)|other (?:applicants|candidates)|do so|everyone else)\b/.test(s.replace(/\bfrom day one\b/g, "").replace(/\b(?:at least|more than|less than|around|every) one (?:scheme|funding|year|day|hour|project|programme|department)\b/g, ""))
    || /\b(?:this|it|the above) (?:applies|does|must|should|needs? to|will (?:only|have to)|is (?:mandatory|compulsory|required))\b/.test(s)
    || /\b(?:SEND|without|require|request|need|expect|bring|complete|accompany|with) (?:it|this(?! advert\b)|these|both|yours)\b/.test(s)
    || /\b(?:internal|external) (?:candidates|applicants) only$/.test(s);
}

export type Constraint = "unclear" | "delivery" | "format" | "authorship" | "response";

// An explicit teaching duty describes someone else's documents.
const coaching = /^(?:you(?: will|'ll) (?:help|teach)|(?:the (?:post|role)|your role) (?:involves?|includes?) (?:teaching|helping)) (?:adults|students|learners|clients|jobseekers) (?:to )?(?:write|prepare)(?: CV(?: and LETTER)?)? in their own words(?:, including how to (?:spot|correct) (?:mistakes|errors) in ai-generated text)?$/;

// These are scoped to a response or an action by the employer. In
// particular, "we will review" cannot waive a document the applicant is
// still asked to provide. Check the entire predicate, including its tail.
function recruitmentNotice(s: string, previous: string) {
  if (/^we (?:DONOT|will not|won't) accept applications from (?:recruitment |staffing )?(?:agencies|recruiters)$/.test(s)) return true;
  if (/^(?:we (?:have|set|impose) no|there is no) (?:word|page|character) limit (?:for|on) (?:LETTER|CV|the letter|your application)$/.test(s)) return true;
  if (/^(?:references|referees) (?:are|will be) (?:requested|checked|taken up|contacted) (?:only )?after (?:an? )?(?:(?:conditional|provisional|formal) )?(?:job )?offer$/.test(s)) return true;
  if (/^we DONOT (?:need|require) (?:your )?(?:full |legal |birth |preferred )?(?:or (?:birth|full|legal) )?names? at (?:the )?application stage$/.test(s)) return true;
  if (/^(?:working pattern (?:mon|monday)-(?:fri|friday),? \d{1,2}[.:]\d{2}-\d{1,2}[.:]\d{2} )?(?:further details )?(?:please )?(?:call|ring|contact us) if you need (?:any )?(?:help|support|assistance) with (?:the|your) application(?: process)?$/.test(s)) return true;
  if (/^there(?: is|'s) no need to (?:call|ring|telephone|contact) us to (?:check|confirm) (?:that )?(?:your application has arrived|we (?:have )?received your application)$/.test(s)) return true;
  if (/^(?:a |our )?guide to (?:completing|writing|preparing|uploading) (?:CV|LETTER|your application) is available(?: to download)? in (?:word|pdf)(?: and (?:word|pdf))?(?: formats?)?$/.test(s)) return true;
  if (/^can i (?:discuss|ask about) (?:the|this) (?:vacancy|role|job|post) before (?:applying|(?:submitting|sending|uploading) (?:my )?CV)\? yes,? (?:our team is|we are) happy to (?:talk|chat)$/.test(s)) return true;
  if (/^neither is (?:essential|required|mandatory)$/.test(s) && /\ban option to (?:send|upload|supply|provide) a (?:short )?(?:video|portfolio) instead of LETTER$/.test(previous)) return true;
  if (/^(?:we|our (?:recruitment )?team) (?:can|will|may) (?:arrange|offer|provide) (?:help|support|assistance) (?:with|during) (?:the|your|our) (?:application|recruitment) process(?: if you (?:need|require) it)?$/.test(s)) return true;
  if (/^(?:there(?:'s| is) no need|you DONOT need) to (?:reply|respond) to (?:that|this|the) (?:message|e-?mail|confirmation)$/.test(s)) return /\b(?:acknowledgement|confirmation)(?: by e-?mail)?$/.test(previous);
  if (/^we(?:'ll| will) (?:arrange|schedule|book) (?:paid )?(?:trial shifts|interviews|assessments) (?:after|once) we(?:'ve| have)? (?:reviewed|read|looked through|assessed) (?:the |your |all )?applications?$/.test(s)) return true;
  if (/^(?:we|the (?:selection )?panel) (?:only )?contact (?:your )?(?:references|referees) (?:only )?after (?:an?|you accept an?) (?:conditional )?offer$/.test(s.replace(/^we(?:'ll| will) /, "we "))) return true;
  if (/^(?:we (?:never|DONOT) (?:contact|ask) (?:your )?referees(?: for information)? until|references are (?:only )?checked) after (?:we(?:'ve| have) made )?an? (?:conditional )?offer$/.test(s)) return true;
  if (/^we (?:may|will) (?:review|check|see|look at) your (?:online )?(?:portfolio|work) at interview if you bring (?:it|one)$/.test(s)) return true;
  if (/^(?:a copy of )?(?:our|the) application form (?:is available to (?:read|view)|can be (?:read|viewed)) (?:at reception|on request)$/.test(s)) return true;
  if (/^(?:our|the) (?:application|recruitment) portal is (?:run|managed|maintained) by (?:our|the) (?:staff|team)(?: in [a-z-]+)?$/.test(s)) return true;
  if (/^(?:there is|there's) no (?:longer )?(?:an? )?(?:application form to (?:fill in|complete) or )?STATEMENT to (?:complete|write|prepare)$/.test(s)) return true;
  if (/^STATEMENT (?:is )?(?:(?:entirely|completely|purely) )?(?:optional|not (?:required|needed))$/.test(s)) return true;
  if (/^'?(?:references|referees) available on request'? is (?:fine|acceptable|sufficient)(?: at this stage)?$/.test(s)) return true;
  if (/^(?:you )?DONOT need to write (?:us )?a letter(?: or have (?:any )?(?:previous |prior )?experience)?$/.test(s)) return true;
  if (/^we (?:expect|are likely) to receive a (?:high|large) (?:number|volume) of applications and DONOT (?:give|provide) (?:individual )?feedback$/.test(s)) return true;
  return false;
}

// These are whole-clause notices. In particular, “only” or “provided
// that” after the permission must remain visible to the restriction check.
export function informational(sentence: string, previous = "") {
  if (applicantInformation(sentence) || employerProcessing(sentence) || coaching.test(sentence) || workDuties(sentence)) return true;
  if (laterEvidence(sentence) || recruitmentNotice(sentence, previous) || publicationNotice(sentence)) return true;
  if (/^(?:(?:we|our (?:team|recruiters|staff|panel)) (?:will )?(?:acknowledge|assess|review|read) (?:CV|(?:all |each |every )?applications?)|(?:our|the) shortlist is based on CV)$/.test(sentence.replace(/^how we recruit /, "").replace(/ every (?:monday|tuesday|wednesday|thursday|friday|week)$/, ""))) return true;
  if (/^(?:late|incomplete) (?:applications|submissions) (?:DONOT|will not|won't) be (?:accepted|considered|shortlisted|reviewed)$/.test(sentence)) return true;
  if (/^(?:we'll|we will) (?:review|go through|discuss) CV with you (?:at interview|on the phone|by phone)$/.test(sentence)) return true;
  if (/^(?:external recruiters|(?:recruitment )?agencies) DONOT (?:send|forward|submit)(?: us)? (?:any )?unsolicited CV$/.test(sentence)) return true;
  if (/^(?:recruitment )?agencies (?:should|must) (?:contact|call|phone) (?:our|the) (?:recruitment|resourcing|hr) (?:partner|team|office)(?: in the first instance)?$/.test(sentence)) return true;
  if (workingAlone.test(sentence)) return true;
  if (/^visitors (?:must|should) (?:register|sign in) (?:at|with) reception$/.test(sentence)) return true;
  if (staffNotice(sentence)) return true;
  if (/^(?:(?:first|second)[ -]round )?interviews (?:include|involve) a (?:short )?written (?:exercise|test) (?:under supervision )?without (?:using )?ai$/.test(sentence)) return true;
  if (/^(?:(?:enhanced|higher|overtime|premium) )?rates? apply (?:on|at|for) (?:bank holidays|public holidays|weekends?|nights?|sundays?|saturdays?|overtime)$/.test(sentence)) return true;
  if (/^(?:the|your) interview (?:will )?includes? a (?:short )?written (?:exercise|test) (?:which|that) must be completed without (?:outside )?(?:help|assistance)$/.test(sentence)) return true;
  return writingNotice(sentence, previous);
}

const consent = /\b(?:agree|acknowledge|confirm|consent|certify|acceptance|declare|accept (?:the|our) terms)\b/;
const detail = /\b(?:salary expectations?|(?:expected|current) (?:salary|remuneration)|notice period|earliest start date|preferred (?:location|shift)|contact details|eligibility|availability|reference number)\b/;
const fieldRequest = /\b(?:this|that|the|your) (?:letter|message|response|statement|answer|attachment)\b/;
const ask = /\b(?:tell us|let us know|give us|we (?:also )?(?:ask|expect) you to|you (?:must|should|need to)|please|kindly)\b/;
const prompt = new RegExp("\\b(?:please|kindly) (?:also |briefly )?" + response.source);

// A declaration can stand on its own, without mentioning the application.
// Signing for deliveries and checking invoices are ordinary job duties.
const sign = /\b(?:(?:e-?|counter)?sign|initial(?= (?:the|our|your|each|every|all|both|this|page|here|below)\b))\b/;
function declaration(s: string) {
  if (/^(?:our (?:\w+ )?team|we) will (?:counter)?sign (?:the |each )?(?:agreement|declaration|form)$/.test(s)) return false;
  const action = sign.exec(s);
  if (action) {
    const object = s.slice(action.index + action[0].length);
    if (material.test(object) || /\b(?:below|here|pages?|agreements?|terms|consent|on the (?:dotted )?line)\b/.test(object)) return true;
  }
  if (/\b(?:unsigned|(?:has|have|needs?) to be signed)\b/.test(s) && (material.test(s) || applying.test(s))) return true;
  if (/\b(?:signature|consent)\b/.test(s) && (duty.test(s) ||
    /\b(?:give|enter|SEND) (?:us )?(?:a |your )?(?:electronic |written )?(?:signature|consent)\b/.test(s))) return true;
  if (/\b(?:check|tick|select) (?:the |our |this )?(?:\w+ )?box\b|\benter your initials\b/.test(s)) return true;
  return consent.test(s) && (/^(?:i|please|kindly) (?:agree|acknowledge|confirm|certify|declare)\b/.test(s)
    || /\b(?:agree to|accept (?:our|the) terms|confirm that|certify that|acknowledge (?:our|the))\b/.test(s));
}

// A standard covering letter cannot guarantee a particular answer. This
// also applies to follow-up sentences with no document name.
function specificResponse(s: string, hasDocument: boolean) {
  if (/\bproposals?\b/.test(s) && (duty.test(s) || /\b(?:SEND|write|prepare|present|return|submit)\b/.test(s))) return true;
  if (/\b(?:respond|reply) to (?:the following|these|all|our|the (?:questions?|prompts?))\b/.test(s) ||
    (duty.test(s) && /\b(?:(?:written|your|a) (?:reply|response)|replies from|responses? from)\b/.test(s))) return true;
  if (/\b(?:(?:screening|application) questions?|share (?:your|a|the) (?:link|work|portfolio|example))\b/.test(s) || (/\b(?:applying|apply|application|submitting|you SEND)\b/.test(s) && consent.test(s))) return true;

  if (/\b(?:adjustments?|accommodations?)\b/.test(s) && /\b(?:if|whether) you (?:require|need|have)\b/.test(s) && !detail.test(s)
    && !prompt.test(s.replace("please let us know", "")) && !response.test(s.replace(/\blet us know\b/, ""))) return false;
  if (prompt.test(s)) return true;
  if (/\b(?:quote (?:the )?(?:job |vacancy )?ref(?:erence)?|tell us|let us know|give (?:us|the reasons?)|address (?:each|all|the) .{0,40}(?:criteria|criterion|person specification))\b/.test(s)) return true;
  if (fieldRequest.test(s) && /\b(?:start|begin|end|finish|sign|date|mark|title|label)\b/.test(s)) return true;
  if (/\b(?:give|quote|put|state|list|write|enter|provide|SEND) (?:any |your |the )?(?:(?:application|vacancy|role|job) number|adjustments|a link to)\b/.test(s)) return true;
  if (hasDocument && (fieldRequest.test(s) || /\b(?:in it|it needs to|it should|it must)\b/.test(s))) return true;
  if (/\b(?:when you apply|on applying|at the point of applying)\b/.test(s)) return true;
  if (/^(?:please )?(?:put|enter|write|type|state|list|tell|quote|indicate|specify)\b/.test(s)
    && (/\b(?:names?|ref|job number|subject|details|reference)\b/.test(s) ||
        (/\bcode\b/.test(s) && !/^write (?:\w+ )?code (?:that|to|using|for|and)\b/.test(s)))) return true;
  if (detail.test(s) && /\b(?:state[ds]?|supply|give|mention|SEND|must(?! be available)|ask|note|need to know|require[ds]?|includes?)\b/.test(s)) return true;
  if (/^(?:please )?quote \S*\d/.test(s) || /\b(?:written examples?|responses? to (?:all )?(?:the )?questions?)\b/.test(s)) return true;
  const addressed = s.replace(applicantPrefix, "");
  const action = response.exec(addressed);
  return !!action && (action.index === 0 || ask.test(s) || duty.test(s) || applying.test(s)) && subject.test(addressed.slice(action.index, action.index + 90));
}

// Only the current page and its Apply control name the route we can
// inspect. Keep these tokens in place until the whole request matches.
const controlPosition = /(?:above|below|provided|on (?:the (?:left|right)|this (?:page|advert|listing))|at the (?:foot|top|bottom) of (?:the|this) (?:advert|page|listing))/;
const button = new RegExp("\\b(?:the )?(?:online )?(?:apply(?: now| for this job)? )?(?:button|link)(?: " + controlPosition.source + ")?\\b", "g");
export function boardRoute(s: string) {
  return s.replace(/["“'](apply(?: now| for this job)?)["”']/g, "$1")
    .replace(button, "BUTTON")
    .replace(/\b(click(?:ing)?) on (?=BUTTON\b|apply\b)/g, "$1 ")
    .replace(/\b(?:(?:using|through|via|on|from) (?:this (?:site|page|advert|listing|job board)|the (?:vacancy page|job site)|BUTTON|apply(?: now)?(?: above| below)?)|by clicking (?:BUTTON|apply(?: now)?(?: above| below)?))\b/g, "HERE");
}

export function standardRoute(s: string) {
  if (!applying.test(s)) return false;
  return /^(?:please |you (?:can|may) )?(?:apply directly HERE|apply(?: now| here| below| online)?(?: HERE)?|(?:all )?applications (?:are open (?:now )?)?HERE(?: please)?|complete the online application|use BUTTON(?: to (?:SEND your application|apply))?)$/.test(boardRoute(s.replace(deadline, "").replace(applicantPrefix, "")));
}

// Evidence requested at interview and materials handled in the role are
// distinct from what the employer wants the applicant to submit now.
const role = /^(?:experience (?:with|of|in)|knowledge of|customers|clients|your (?:role|day|duties)|(?:our \w+|the team|we) (?:also )?(?:provide|send|keep|review|manage|maintain|process|help|deal|handle|work|prepare|write|issue|answer|support|use)|(?:you will|you'll) (?!need |have to |be (?:asked|required) ))\b/;
const later = /^(?:if (?:you (?:are|have been) )?invited to interview|if we invite you (?:to meet the team|(?:to|for) (?:an? )?interview)|(?:at|during) (?:the |your )?interview|after (?:an? )?(?:conditional )?(?:offer|interview)|(?:once we have made|if we make) (?:you )?(?:an? )?(?:conditional )?offer|once you start)\b/;
const directed = /\b(?:your application|to apply|when applying|to be considered|to us|for (?:this|the) (?:post|position|vacancy)|applying|upload|submit|attach|enclose|accompany|alongside)\b/;
const task = new RegExp(response.source + "|" + sign.source + "|\\b(?:SEND|ask for|bring|show|present|quote|complete|download|return|must come)\\b", "g");

// An unbound second action or object can be a separate instruction
// even when a role at the start might otherwise exempt the whole line.
export function taskLanguage(sentence: string) {
  const scan = workplacePredicates(sentence);
  if (scan === sentence) return sentence;
  if (material.test(scan) || applying.test(scan) || consent.test(scan) ||
      scan.search(task) >= 0 || scan.search(submissionVerbs) >= 0) return sentence;
  return scan;
}

// A time phrase governs the action that follows it. Counting verbs alone
// would let an interview notice swallow a separate request after a lost break.
function laterTask(sentence: string, action: string) {
  if (applying.test(action)) return false;
  if (/^(?:an? (?:enhanced )?(?:dbs|accessni) check and )?(?:(?:two )?(?:satisfactory )?references|(?:original )?(?:qualification )?certificates) will be required before (?:taking up (?:the )?post|starting work)$/.test(action)) return true;
  const stage = later.exec(action)
    ?? /^(?:(?:the )?(?:successful (?:applicants?|candidates?)|person appointed)|we (?:may|will) ask successful (?:candidates|interviewees|applicants) to)\b(?=.+\b(?:before (?:starting|teaching)|when they start work|prior to|at (?:induction|interview)|to (?:their|your) appointment with hr)\b)/.exec(action)
    ?? /^if (?:you are )?shortlisted\b(?=.+\b(?:at|to) (?:your |the )?interview$)/.exec(action);
  if (!stage && !/\b(?:present|bring|show|ask for) .{1,50} (?:at|to) (?:the |your )?interview$/.test(sentence)) return false;
  const body = action.slice(stage?.[0].length ?? 0).replace(/^[:, -]+/, "")
    .replace(/^(?:(?:we|you) (?:will |can |must |should )?|you'll |we'll |will |must )/, "")
    .replace(/^(?:be (?:asked|required|ready|prepared) to |ask you to |contact your referees and ask them to |have a chance to |please )/, "");
  return body.search(task) === 0 && body.match(task)?.length === 1
    && !/\b(?:please|should|must|requires?|required|mandatory|compulsory|now|we (?:need|expect|ask))\b/.test(body);
}

function outsideSubmission(sentence: string, action: string, independent: boolean) {
  if (directed.test(sentence)) return false;
  if (laterTask(sentence, action)) return true;
  if (independent) return false;
  const duties = /^(?:your )?(?:duties|responsibilities) (?:will )?SEND (?=\w+ing\b)/.exec(action);
  if (duties && !duty.test(sentence) && !restriction.test(sentence) && !applying.test(sentence)
    && !/\b(?:please|applicants?|you|your|us|SEND)\b/.test(action.slice(duties[0].length))) return true;
  if (/\b(?:invoice|customer|client|month-end|billing|expenses?)\b/.test(sentence)
    && /^(?:send|complete|coordinate|manage|prepare|process)\b/.test(sentence)
    && !/\b(?:you|your|us|must|applicants?|applications?|apply|candidates?)\b/.test(sentence)) return true;
  if (/^help with your job search\b/.test(sentence) && !action.match(task) && !duty.test(sentence)) return true;
  if (/^we(?:'ll| will) (?:ask for|request|check|take up) (?:your |two )?references (?:if we offer you the (?:job|post)|after (?:an )?offer)$/.test(sentence)) return true;
  if (/^references (?:will|are) (?:only )?(?:be )?(?:requested|taken up|checked) (?:after|following) (?:an? )?(?:offer|interview)(?: is made)?$/.test(sentence)) return true;
  if (/\b(?:please|us|now|applicants?|candidates?|must|should|need to|ask you to|require)\b/.test(sentence)) return false;
  if (/\b(?:applications? (?:without|with|from|by|through|on)|no (?:extra |other )?attachments?|only applications|start the letter|in it)\b/.test(sentence)) return false;
  if (/\b(?:we (?:also )?(?:need|ask for|only consider|DONOT accept)|the panel|no attachments|documents? only)\b/.test(sentence)) return false;
  if (/\b(?:mandatory|compulsory|requested|requires)\b/.test(sentence) && material.test(sentence)) return false;
  if (/^(?:we|you|our|the team)\b/.test(sentence) && /\b(?:required|include|ask for)\b/.test(sentence) && material.test(sentence)) return false;
  if (/^you(?: will|'ll) (?:also )?(?:provide|supply|send(?! out\b)|give|include)\b/.test(sentence)) {
    if (/\b(?:(?:to|for) (?:our )?(?:customers?|clients?|patients?)|(?:client|customer) references for|letters (?:setting out|explaining|about) our)\b/.test(sentence)
      && !applying.test(sentence) && !/\byour\b/.test(sentence)) return true;
    if (material.test(sentence)) return false;
  }
  if (/\balso (?:include|supply|provide)\b/.test(sentence)) return false;
  if (role.test(sentence) && !/\b(?:CV|LETTER|STATEMENT|EMAIL|apply|your (?:details|experience|availability))\b/.test(sentence)) return true;
  return /\b(?:from (?:clients?|customers?|patients?|policyholders?)|customer statements?|opening files|first aid certificate| in the form of)\b/.test(sentence)
    && !/\b(?:apply|applications?|you|your|supply|evidence|proof|send us)\b/.test(sentence);
}

// A separate task or an accessibility notice can have its own condition.
// Don't extend that condition across a joined document instruction.
export function separateNotice(s: string) {
  return outsideSubmission(s, s, false) || /^(?:if you need this advert|please let us know if you (?:need|require))\b/.test(s);
}

// After removing a general addressee the whole introduction must match.
// Free text can run straight into a restriction on one group.
export function completeIntroduction(s: string) {
  const date = /^(?:closing date|deadline|start date): (.+?)(?: \d{4})?$/.exec(s);
  if (date) return (" by " + date[1]).replace(deadline, "") === "";
  if (/^we offer (?:flexible|hybrid|remote) (?:work|working|hours)$/.test(s)) return true;
  if (/^ability to work (?:effectively |well )?(?:in a team|independently|under pressure)$/.test(s)) return true;
  if (/^we (?:SEND|offer) (?:full |ongoing )?(?:training|coaching)(?: and (?:ongoing support|help with CV preparation)| for new staff)?$/.test(s)) return true;
  return /^(?:(?:salary|pay):? £[\d,]+(?: per (?:annum|hour|week))?|hours: \d+(?: per week)?|location: [a-z-]+|reference: [a-z-]*\d+|(?:job type|contract): (?:permanent|temporary|full-time|part-time))$/.test(s);
}

// “Shortlisted candidates will be contacted, please don't ...” can start
// a new instruction. “... will be contacted and should not ...” still
// refers to the same people.
function beforePlease(s: string) {
  if (/^(?:only )?(?:shortlisted (?:applicants|candidates)|(?:applicants|candidates) shortlisted for interview) will be contacted(?: by e-?mail)?$/.test(s)) return true;
  if (/^(?:applicants|candidates) from (?:all|many) backgrounds are (?:welcome|encouraged)(?: to apply)?$/.test(s)) return true;
  if (/^we respond to all (?:applicants|candidates)(?: within .+)?$/.test(s)) return true;
  if (/^we are an? (?:small |local )?(?:company|charity|business|team|organisation)$/.test(s)) return true;
  if (/^(?:we are an equal opportunit(?:y|ies) employer|knowledge of \w+)$/.test(s)) return true;
  if (applying.test(s) || restriction.test(s) || /\b(?:if|when|because|ask\w*|request\w*|you|your|to|SEND|CV|LETTER)\b|, for\b/.test(s)) return false;
  return /^(?:we (?:are (?:an? .+ (?:that|which|whose|where)|looking for|seeking)|want (?:candidates|applicants)|value|welcome|interview|offer training)|our clients)\b/.test(s);
}

// A relative clause can end before the imperative ("where people thrive").
// Require an affirmative predicate, not just a subject ("applicants who").
function organisationNotice(s: string) {
  if (!/^(?:we (?:are|work|believe)|our (?:company|organisation|team)|you will help) /.test(s)) return false;
  if (/\b(?:if|unless|when|applicants?|candidates?|ask|advise|told|SEND|LETTER|DONOT)\b/.test(s)) return false;
  const predicate = s.split(/\b(?:where|who|that|which|believe) /).at(-1)!;
  if (predicate === s || /\b(?:and|or|who|where|if|when|that|which|you|they|we|our|some|many|all)$/.test(predicate)) return false;
  return /^(?:(?:people|colleagues|staff|everyone|teams) )?(?:thrive|grow|flourish|(?:work|works) (?:in|across|with) [a-z -]{2,32}|(?:supports?|helps?|needs?|faces?|deserves?) (?:[a-z-]+ ){0,4}[a-z-]+)$/.test(predicate);
}

// On a flattened board page a notice can precede a separate refusal.
// These exceptions are only for the tracker while the form stays on hold.
export function precedesInstruction(s: string, please: boolean) {
  if (employerProcessing(s)) return true;
  if (/\b(?:internal|external|existing|returning|already|currently|employed|working here|unless|except|in case|in the event)\b/.test(s)) return false;
  if (/\bhow to apply:?$/.test(s)) return true;
  if (organisationNotice(s)) return true;
  if (/^(?:we welcome applications from all sections of the community|due to (?:the |a )?(?:high )?volume of applications .+ feedback)$/.test(s)) return true;
  if (/^(?:because we shortlist from CV|we assess all (?:applicants|candidates) on CV|we only (?:read|consider|accept) CV|to save you time)$/.test(s)) return true;
  if (please && beforePlease(s)) return true;
  // Advice and duties can introduce a condition or observation rather
  // than a new instruction, e.g. “you will find students do not ...”.
  if (/\b(?:who|whose|where|which|that|why|because|when)\b| or$|\bif you$/.test(s)) return false;
  if (!please && /\b(?:as|since|while|whereas|many|most|some)\b/.test(s)) return false;
  if (!please && /^you(?: will|'ll) (?:also )?(?:find|notice|observe|see|hear|learn|discover)\b/.test(s)) return false;
  if (/^please let us know if /.test(s)) return / (?:adjustments?|accommodations?|support)$/.test(s);
  // Find the main clause after the last condition. A contact instruction
  // can name any team, and a later “if” can start a new condition.
  if (/^if you need this advert\b/.test(s)) {
    const condition = s.split(/\bif\b/).at(-1)!;
    // “Contact HR staff” names a destination. “Contact HR. Temporary
    // staff should not...” names a group even if the board lost the stop.
    if (/\b(?:graduates|students|volunteers|trainees|employees|staff|(?:new|current|shortlisted) (?:applicants|candidates))$/.test(condition)) {
      return /\b(?:contact|ask|speak to|call|e-?mail) (?:(?:the|our) )?(?:(?:hr|recruitment|support) )?staff$/.test(condition);
    }
    return /\b(?:contact |speak to |write to |get in touch\b|let us know\b|tell us\b)/.test(condition)
      || /(?:, | please )(?:call|phone|telephone|ring|e-?mail|ask|request)\b/.test(condition)
      || /\b(?:call|phone|ring|e-?mail|ask) (?:us|the|our|hr|ADDRESS|\d+)\b/.test(condition);
  }
  if (/\bif\b/.test(s) && !/^if | if we offer you the (?:job|post)$/.test(s)) return false;
  if (/^(?:essential |desirable )?(?:experience|knowledge|ability to)\b/.test(s)) {
    return / (?:essential|desirable|required)$|^(?:essential|desirable) |^experience \w+ing \w+$/.test(s);
  }
  if (background(s)) {
    return /\b(?:weeks?|months?|years?|vacancies|CV (?:advice|writing|preparation)(?: and interview coaching)?|CV|LETTER|clients?|customers?)$/.test(s);
  }
  if (separateNotice(s) || /^need .+ at interview\? please contact [^?]+ ADDRESS$/.test(s)) return true;
  if (applying.test(s) || /\b(?:applicants?|candidates?|employees?|your|if)\b/.test(s)) return false;
  return /^(?:SEND .+ to clients$|you (?:must|should) be (?:able|available))\b/.test(s);
}

const directRoute = new RegExp("\\b(?:" + [
  /\b(?:use|follow|click) (?:the |our )?registration link\b/,
  /^(?:please |you (?:must|should|need to) )?(?:use|follow|click(?: on)?) (?:the |our |this )?link\b/,
  /\b(?:(?<!\brespond to )written applications? to|text (?!messages\b)["']?[\w-]+["']? to \+?\d+)\b/,
  /\b(?:EMAIL|message (?:field|box)|SEND (?:it )?to|DONOT (?:apply|SEND (?:through|via|on|by))|apply (?:(?:online|directly|only) ){0,2}(?:at|via|through)|e-?mail (?:your |all )?applications? to|redirected to)\b/,
  /\b(?:phone|call|contact|ring|go|visit) .{0,40}to apply\b/,
  /\buse (?:our |the |an? )?(?:online )?application form\b/,
  /^(?:please )?(?:hand|drop|bring|take|post|deliver|e-?mail) (?:this|it|these|them|both|your application)\b/,
  /\b(?:must|should|required to|need to|please) (?:also )?(?:register|sign up|create an? account|log in|visit|go to)\b/,
].map(pattern => pattern.source).join("|") + ")");

function requiresRoute(s: string) {
  // "Messages we send to customers" describes a duty. Keep any separate
  // destination in the same clause for the applicant checks below.
  s = s.replace(/\bwe SEND (?=to (?:our )?(?:customers|clients|patients)\b)/g, "we send ");
  if (/^(?:if you wish,? you (?:can|may) arrange a visit|(?:please )?contact us if you have (?:any )?questions) before applying$/.test(s)) return false;
  if (/^for an? (?:confidential|informal) (?:chat|discussion) before (?:you apply|applying) you can (?:call|ring|contact) (?:us|the (?:\w+ )?office)$/.test(s)) return false;
  if (/\b(?:before|prior to) (?:you (?:apply|SEND)|applying|submitting)\b/.test(s) &&
      /\b(?:call|ring|(?:tele)?phone|contact|attend|visit|complete|register|tick|select|arrange|book|enquiries must)\b/.test(s)) return true;
  if (directRoute.test(s)) return true;
  if (/\bhard cop(?:y|ies)\b/.test(s) && (restriction.test(s) || duty.test(s))) return true;
  if (/\bADDRESS\b/.test(s)) {
    if (/\b(?:SEND|apply|applications?|must|should|submission|forward|e-?mail your)\b/.test(s)) return true;
    if (/\b(?:need|directly)\b/.test(s) && !/\bneed\b.{0,80}\b(?:adjustments?|accommodations?|format|large[ -]print|interpreter)\b/.test(s)) return true;
  }
  return /^(?:please )?e-?mail\b/.test(s) && !/\b(?:questions?|queries|information|enquir(?:y|ies)|informal|discussion)\b/.test(s);
}

// These propositions address the applicant without directing an action.
const jobDescriptions: [RegExp, string][] = [
  [/\b(you(?:'ll| will) (?:also )?)SEND (?=(?:excellent |customer |technical |white[ -]glove )?(?:service|support|assistance|advice) (?:and|to|for|with) )/g, "$1offer "],
  [/\b(?:aims?|committed|endeavou?rs?) to SEND (?:any )?reasonable (?:adjustments|accommodations)\b/g, "offers support"],
  [/\b(?:due to|given) (?:the |a )?(?:high |large )?(?:volume|number) of applications(?: we receive)?,? we (?:are (?:sometimes )?unable to|may not(?: be able to)?|DONOT) (?:reply|respond) to (?:everyone|every (?:candidate|applicant)|all (?:applicants|applications))\b/g, "we cannot always reply"],
  [/\b(?:less|more) likely to apply to (?:a|the|an) (?:role|job|post|position)\b/g, "interested in a job"],
  [/\b(?:benefits|perks|discounts|schemes) (?:have|are subject to) (?:certain )?eligibility requirements\b/g, "benefit terms"],
  [/\b(?:we )?(?:encourage|invite|welcome) you to apply (?=as you|even if|regardless|whatever|whether|if you\b)/g, "we welcome you "],
  [/\byou can explain (?:the )?(?:trade-offs?|differences?|technology)\b/g, "you understand it"],
  [/\bthe answer (?:that )?(?:their|our|the) (?:digital )?assistant (?:writes|gives|generates|returns)\b/g, "the result"],
];
const descriptionCue = new RegExp("\\b(?:" + jobDescriptions.map(([pattern]) => pattern.source).join("|") + ")");

function encouragement(s: string) {
  if (!descriptionCue.test(s)) return s;
  for (const [pattern, replacement] of jobDescriptions) s = s.replace(pattern, replacement);
  return s;
}

function submissionConstraint(sentence: string, s: string, hasDocument: boolean, obligation: boolean): Constraint | undefined {
  if (specificResponse(s, hasDocument)) return "response";

  const application = applying.test(s);
  const explicit = /\b(?:must|should|have to|need to|required to|asked to|please|kindly|also) SEND\b/.test(s);
  if (application && /^(?:(?:we(?:'ll)? (?:particularly |also )?(?:welcome|consider) applications|applications are (?:encouraged|welcomed?)) from |due to (?:the|a) (?:high )?(?:number|volume) of applications )/.test(s)
    && !delivery.test(s) && !material.test(s) && !/\b(?:SEND|must|only|please|your application|apply button|submissions?|DONOT accept|no (?:online|other))\b/.test(s)) return;
  if (explicit || /\bbe (?:included|submitted|attached|uploaded|supplied)\b/.test(s)
    || /\b(?:attach|enclose|upload|submit) (?:a|an|any|the|your|our|their|all|two)\b/.test(sentence)) return "unclear";
  if (obligation && /\ba link to your\b/.test(s)) return "response";

  const imperative = s.replace(applicantPrefix, "").replace(/^(?:please|kindly) /, "");
  const submission = /^(?:SEND|return|download|request|fill (?:out|in)|complete)\b/.test(imperative);
  const route = /\b(?:apply(?! if| across| the | for)|applying|applications?(?! (?:from|code|development))|submissions?|submitted|accepted|must (?:use|go|visit|follow)|only (?:via|through|by|accept))\b/.test(s);
  if (delivery.test(s) && (route || submission || /^please (?:use|follow|visit)\b/.test(s))) return "delivery";
  if (/^(?:if you (?:require|need|have)\b.*|please let us know if you (?:require|need|have) .*)(?:adjustment|accommodation)s?\b/.test(s) && !material.test(s) && !explicit) return;
  if (application) {
    // General encouragement and a limit on individual feedback do not
    // specify what applicants must submit.
    if (/^(?:due to|given) (?:the )?(?:high )?volume of applications\b/.test(s)
      && /\b(?:unable to|DONOT) SEND (?:individual )?feedback\b/.test(s)
      && !/\b(?:must|should|please|only|apply|your|via)\b/.test(s) && !material.test(s)) return;
    if (/\b(?:(?:to apply(?! for\b| even if\b)|when applying)(?!$)|with (?:your|the) application|apply (?:on|via|using|at|by|in|with|through)|(?:your|the) application (?:needs?|must|should|requires?)|SEND (?:your |the )?application)\b/.test(s)) return "unclear";
    if (/\b(?:applications?|submissions?|apply button)\b/.test(s) && !/\b(?:we welcome your application|applications from .{0,40} (?:are )?(?:welcome|encouraged)|all sections of the community|late applications DONOT be accepted)\b/.test(s) && (obligation || material.test(s) || /\bSEND\b/.test(s))) return "unclear";
  }
  if (/^(?:to be considered|(?:please )?(?:follow|read) (?:the |our )?(?:instructions|guidance))\b/.test(s)) return "unclear";
  if (submission && (!/^provide\b/.test(sentence) || material.test(s) || subject.test(s) || /\b(?:proof|evidence|details)\b/.test(s))) return "unclear";
  if ((obligation || /\b(?:SEND|submitted|uploaded|return|download|attach|enclosed)\b/.test(s)) && material.test(s)) return "unclear";
}

// A size or file type in a publisher's download list belongs to that
// file. Keep the rest of the line, including any second PDF or page limit.
const publication = /\b(?:(?:job|role|vacancy) (?:profile|description|advert|summary|pack)|(?:candidate|applicant) information (?:booklet|guide|pack)|person specification|(?:equality|equal opportunities|privacy) statement|terms of employment|pay scale|policy document|safeguarding policy)\b/;
const fileDetails = /(?:\.(?:pdf|docx?)\b| \((?:pdf|docx?|word)(?:,? \d+ ?[mk]b)?\))?(?: \(\d+ ?(?:[km]b|pages?)\)|, \d+ pages?\b)?/;
const resource = new RegExp("(" + publication.source + ")" + fileDetails.source, "g");

function publicationNotice(s: string) {
  if (!publication.test(s)) return false;
  const description = s.replace(publication, "RESOURCE");
  return /^(?:(?:a|the|our) (?:word|pdf|accessible|large print) version of |(?:a copy|copies) of )?(?:the |our )?RESOURCE (?:is|are) (?:available(?: to download| on request| in (?:word|pdf)| from (?:the|our) (?:school |main |hr )?office)?|(?:one|two|three|\d+) pages? long)$/.test(description)
    || /^(?:please )?(?:read|review|see) (?:the |our )?RESOURCE,? (?:provided|available) (?:below |here )?(?:in|as) (?:a )?(?:word|pdf)(?: only)?$/.test(description);
}

function publicationFormats(s: string) {
  if (/\b(?:SEND|CV|LETTER|STATEMENT|your|submit|return|complete|must|should|required|attach|signed|sign|combine)\b/.test(s)) return s;
  return s.replace(/^(?:pdf|word) (?=(?:accessibility|document) (?:tester|analyst|specialist|engineer|developer)\b)/, "")
    .replace(resource, "$1");
}

export function otherConstraint(sentence: string, hasDocument: boolean, s: string): Constraint | undefined {
  // A stop can be a list marker or the end of the previous item. Neither
  // implies that an unlabelled third attachment is optional.
  if (hasDocument && /^(?:(?:\(?\d{1,2}\)?|third(?:ly)?|finally)[.):, -]+)?(?:(?:a|an|your|the|two|three|signed|completed|recent|professional|certified|supporting|written|work|writing|additional) ){0,4}(?:portfolios?|samples?|copies|evidence|proof|references?|referees?|certificates?|declarations?|questionnaires?|photographs?|videos?|transcripts?|application forms?|proposals?|cover sheets?|letters? of recommendation)(?: of .+| from .+)?$/.test(s)) return "unclear";
  if (standardRoute(s) || /^(?:(?:how )?to apply|application (?:process|requirements))[:]?$/.test(s)) return;
  if (/^late applications (?:DONOT|will not|won't) be (?:accepted|considered)$/.test(s)) return;
  if (/^we can SEND the (?:job description|application pack)(?: and application guidance)? (?:in [a-z]+ or )?in an accessible format on request$/.test(s)) return;
  if (/^we (?:keep|limit) our (?:\w+ )?(?:article|column|newsletter|report)s? to (?:a |one )/.test(s) && !applying.test(s) && !/\b(?:you|will|your|must|should|required|SEND)\b/.test(s)) return;
  // Mask only the objects of technical skills. Any other file, format or
  // qualification evidence on the same line still needs checking.
  if (/^(?:essential |desirable )?(?:experience|knowledge|proficiency)\b/.test(s)) {
    s = s.replace(/\b(?:converting word (?:documents?|files?) to pdf|preparing files in (?:several|different|various) formats|(?:maintaining|managing) digital certificates?)\b/g, "skill");
  }
  s = encouragement(s);
  if (format.test(s)) {
    s = publicationFormats(s);
    if (format.test(s)) return "format";
  }
  if (anonymity.test(s) || /\b(?:page (?:must|should)|name the file|(?:use|complete|follow) (?:our|the|this) (?:attached |provided )?template|beyond the first page)\b/.test(s)) return "format";
  if (identifiers.test(s) && /\b(?:no|DONOT|instead of|leave .{1,60} off|be (?:removed|redacted|omitted|left off))\b/.test(s)) return "format";
  if (/\b(?:save (?:it |them )?(?:as|in) (?:an? )?(?:microsoft )?word|sign(?: and date)? (?:both|your|the|all) (?:files?|documents?|application))\b/.test(s)) return "format";
  if (/\b(?:get in touch|request|ask for) .{0,55}(?:information|application) pack\b/.test(s)) return "delivery";
  if (/\b(?:good|like|love|interested) to (?:know|hear|see) (?:what|which|why|how|whether|your)\b/.test(s)) return "response";
  if (/\b(?:please|must|need to|required to) (?:declare|disclose)\b/.test(s)) return "response";
  if (/\bin (?:your application|(?:the |this )?(?:space|box|field|section) (?:provided|below))\b/.test(s) && response.test(s)) return "response";
  if (requiresRoute(s) || /\bput (?:yourself|your name) forward\b/.test(sentence)) return "delivery";
  if (/^(?:some|many) (?:students|candidates|applicants) (?:use|choose) one to [^,]+,? but (?:a )?letter (?:isn't|is not) (?:required|compulsory)$/.test(s)) return;
  // Do this before considering interview context. A follow-up addressed
  // to a different group may change who needs an attachment at all.
  const obligation = restriction.test(s) || duty.test(s);
  if (hasDocument && followUp(s, obligation || /\bSEND\b/.test(s))) return "unclear";
  const extra = independentRequest(s);
  const rule = submissionConstraint(sentence, s, hasDocument, obligation) ?? extra;
  return rule && !outsideSubmission(sentence, s, !!extra) ? rule : undefined;
}

function independentRequest(s: string): Constraint | undefined {
  // Some boards collapse lists into a single line. Read independent
  // imperatives even after ordinary job text. Never infer permission here.
  if (declaration(s)) return "response";
  if (/\b(?:please (?:follow|fill)|applications (?:are |must )?(?:via|made|by)|only the (?:official|application) form)\b/.test(s)) return "unclear";
  if (/\b(?:quote (?:job |the )?ref(?:erence)?|SEND your (?:current|expected|salary|notice period|availability))\b/.test(s)
    || responseObject.test(s.replace(/^you(?: will|'ll) (?:also )?explain how to /, "")
      .replace(/\bcan explain (?:what|how) they\b/g, "can explain their work"))) return "response";
  if (/\b(?:return|bring|complete|download|SEND) (?:and |the |a |our |your |proof |copies |details |two )/.test(s)
    && (material.test(s) || /\b(?:proof|link to your|details of)\b/.test(s))
    && !/^(?:you will|you'll|we|our \w+) SEND (?!.*\b(?:SEND|return|bring|download|complete)\b)/.test(s)) return "unclear";
}

// Advice about preparing a CV, or a list of personal data an employer
// holds, is not an instruction. Never skip an accompanying demand.
export function background(s: string) {
  if (/^we(?: will|'ll) (?:ask for|request) (?:CV|LETTER|STATEMENT) (?:if you (?:progress|are shortlisted)|at (?:the )?(?:next stage|interview))$/.test(s)) return true;
  if (restriction.test(s) || duty.test(s) || directed.test(s) ||
    /\b(?:please|apply|send|provide|supply|add|forward|also|if|unless|but|except|tell)\b/.test(s)) return false;
  if (/\b(?:profile|personal) data (?:may )?includes? .+ (?:contained|included) in CV(?: and LETTER)?$/.test(s)) return true;
  if (/\binclude\b/.test(s)) return false;
  if (/\b(?:LETTER|STATEMENT|EMAIL)\b/.test(s) && /^(?:you will|you'll) (?:prepare|write|review|update)\b/.test(s)
    && /\b(?:for|on behalf of) (?:the |our )?(?:board|client|trustee|customer|committee|company|team)s?\b/.test(s)) return true;
  return /^CV (?:may|will) be (?:retained|kept|stored) (?:on file |for )/.test(s)
    || /^(?:we (?:shortlist|screen) (?:against|using)|selection (?:is|will be) by) CV(?: and (?:a )?(?:short )?interview)?$/.test(s)
    || /\b(?:we (?:can )?(?:help with|offer) CV (?:preparation|advice|writing)|help with your job search writing CV)\b/.test(s);
}
