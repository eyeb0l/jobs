import { laterEvidence } from "./advert-frames";
import { applicationDecision } from "./letter-logic";

// A board can fold an instruction into the middle of a list of duties.
// This pass can only stop a submission, never authorise an attachment.
type Task = "delivery" | "response" | "format" | "unclear";

const applying = /\b(?:(?:before|ahead of|prior to|in advance of|when) (?:you )?(?:(?:(?:press|click|select)(?:ing)?|hit(?:ting)?)(?: the)? |(?:lodging|mak(?:e|ing)) )?(?:apply|applying|submission|submit(?:ting)?|(?:upload|send|attach)(?:ing)?|supply|provide|include|enclose|add|forward|(?:your |the |an )?application)|(?:condition|prerequisite) (?:of|for|to) (?:applying|submission)|to (?:start|complete|make) your application)\b/;
const mandatory = /\b(?:must|should|need(?:s|ed)?|have to|has to|required|mandatory|compulsory|essential|prerequisite)\b/;
const denial = /\b(?:screened out|turned down|excluded|declined|binned|discarded|rejected|deleted|disqualif\w+|exclusion|rejection|not be (?:accepted|considered|shortlisted))\b/;
const omission = /\b(?:failure to|failing to|(?:anyone|those) leaving|who (?:omit|leave)|omitting|absence of|without|missing|lacking) (?!(?:(?:send|include|supply|attach|submit) )?LETTER\b)/;

// Bind the prerequisite to its own subject. A role can involve telephone
// screening and require experience without requiring applicants to call.
const telephone = /\b(?:apply|applying|applications? (?:can|must|should) be (?:submitted|made|sent|lodged)) (?:(?:only|directly|online) ){0,2}(?:over|by|on|with) (?:a |the |our )?(?:telephone|phone|text message|sms)\b/;
const recruitmentStep = /\b(?:(?:tele)?phone (?:bookings?|screening(?: appointment)?)|(?:pre-application|introductory) visit|prior contact|registration (?:appointment|slot)|(?:prior|advance) registration|attendance at (?:an? |our |the )?(?:recruitment )?(?:open day|briefing|(?:information|recruitment) session)|open day attendance|login|booking|call)\b/;
const prerequisite = /(?: (?:at|for|on|to|with) (?:[a-z-]+ ){0,4}[a-z-]+)? (?:(?:is |are |will be )?(?:needed|required|mandatory|compulsory|essential|part of (?:the|our) (?:selection|application) process)|must|has to)\b/;
const portal = /(?:(?:company|employer)(?:'s)? |recruitment |careers |online |application ){0,2}(?:portal|(?:online|recruitment|careers) system|(?:recruitment|careers) (?:site|page|web ?site)|(?:company|employer)(?:'s)? web ?site)\b/;
const registerOn = new RegExp("(?:on|via|through|with|at) (?:the |our |this )?" + portal.source);
const requiredStep = new RegExp(recruitmentStep.source + prerequisite.source);
const portalStep = new RegExp("\\bregistration " + registerOn.source + prerequisite.source, "g");
const requestStep = new RegExp("\\bwe (?:require|need|ask for) (?:an? )?" + recruitmentStep.source);
const requiredEvidence = /\b(?:(?:photocopies|copies|scans|images|proof|evidence) of (?:your |the )?\w+|references?|portfolios?) (?:(?:are|is) )?(?:required|mandatory|compulsory|essential)\b/g;
const criteria = /\b(?:address|cover) (?:each of |all of |each |all )?(?:the |our )?(?:selection|essential|shortlisting|eligibility) criteria\b/g;
const boxes = /\b(?:check|tick|mark) (?:the |both |each )?(?:privacy|consent|declaration|agreement|acceptance) (?:check)?box(?:es)?\b/g;
const askedToSee = /\b(?:we|the panel) (?:would like|want|need|expect) to (?:see|review|read) (?:your|an?) (?:portfolio|work samples?|references?)\b/g;
const reply = /\b(?:answer|respond to) (?:all )?(?:our|the following) (?:screening )?questions?\b/g;

// An instruction can identify an application without naming a document.
// Bind the destination or artefact to its own verb, not to a nearby duty.
const entry = /\b(?:entr(?:y|ies)|expressions? of interest|applications?|submissions?)(?: (?:to|for|in) (?:this|the|our) (?:competition|campaign|vacancy|post|role|scheme))?/;
const channel = / (?:must|should|have to|need to|can only|are to|will only) be (?:made|sent|submitted|received|accepted|registered|lodged|completed) (?:via|through|on|at|using|in|to|by)\b/;
const entryRoute = new RegExp(entry.source + channel.source);
const applyingWith = /\b(?:as part of|with|in|for|to complete|to make) (?:your|this|the|an) (?:initial |online )?(?:application|submission|entry)\b/;

// A later-stage task sometimes has a separate, earlier deadline. Link
// only an adjacent application heading or explicit reference to the task.
const atSubmission = new RegExp("^(?:" + applying.source + "|" + applyingWith.source + "|at (?:the )?(?:initial )?(?:application|submission) stage)(?:(?: now)? button| (?:your|the) (?:online )?application)?[:,]?$");
const prerequisiteOfApplying = /^(?:this|it|these|they) (?:is|are) (?:an? )?(?:condition|prerequisite|requirement)s? (?:of|for|to) (?:applying|submission|submitting (?:an|your) application)$/;
const refersToTask = /^(?:(?:please |you (?:must|should|need to) )?(?:do|complete|send|submit|provide|supply) (?:so|this|it|them|these|that)|(?:this|it|these|they) (?:must|should) be (?:done|completed|sent|submitted|provided|supplied)) /;
// A neighbouring fact can obscure the edges of the evidence request.
// Recognise the action and meeting anywhere when checking for a conflict
// with an explicit deadline. Deferral still needs a complete reading.
function meetingAction(s: string) {
  return /\b(?:bring|present|show|choose|rank|discuss)\b/.test(s) &&
    /\b(?:at|during|to) (?:the |your |an? )?(?:interview|induction|assessment centre)\b/.test(s);
}
export function evidenceDueNow(sentence: string, previous = "", next = ""): -1 | 1 | undefined {
  if (atSubmission.test(previous)) {
    if (meetingAction(sentence)) return -1;
    if (/\bwe(?:'ll| will| may)? (?:ask for|check|request|take up|verify)\b/.test(sentence)) return;
    if (laterEvidence(sentence)) return -1;
  }
  if (prerequisiteOfApplying.test(next) && (laterEvidence(sentence) || meetingAction(sentence))) return 1;
  const follow = refersToTask.exec(next);
  if (!follow) return;
  const timing = next.slice(follow[0].length);
  if ((atSubmission.test(timing) || /^(?:now|today|immediately)$/.test(timing)) &&
      (laterEvidence(sentence) || meetingAction(sentence))) return 1;
}

// A description of what the employer does can be followed by an
// instruction to the applicant to perform that same operation.
const repeatAction = /^(?:please |(?:you|applicants|candidates) (?:must|should|need to|are required to) )?do (?:so|this|that|it|likewise|the same)(?: yourself| yourselves)?(?: |$)/;
const preparation = /\b(?:anonymi[sz]e|redact|remove|mask|combine|merge|convert|rename|strip|delete|separate|join|reformat)\b/;
export function repeatPreparation(sentence: string, previous: string) {
  if (!repeatAction.test(sentence) || !preparation.test(previous)) return false;
  return /\b(?:CV|LETTER|STATEMENT|applications?|submissions?|names?|personal details|documents?|attachments?|files?)\b/.test(previous);
}

const prepare = /\b(?:prepare|produce|create|develop|design|present|write|draw up|draft|outline|devise|record|make|compose)\b/;
// “We need a referee” and “we ask you for a referee” select the
// same object. A job requirement without a response stays a fact.
const asking = /\b(?:we|(?:the|our) (?:(?:hiring|selection|recruitment) )?(?:team|committee|panel|department|employer)) (?:will |also )?(?:asks?(?: for)?|requires?|needs?|expects?|wants?|would like|are looking for) /;
const recipientPhrase = /(?:all |each |every )?(?:applicants?|candidates?|you|everyone) (?:for|to (?:give|provide|supply|name|list|share|send)(?: us)?) /;
const askedFor = new RegExp(asking.source + "(?:" + recipientPhrase.source + ")?", "g");
const particulars = /^(?:the |your )?(?:(?:contact |personal )?(?:details|names?|addresses|information) (?:of|for) )?(?:your |a |an |one |two |three |\d+ )?(?:(?:personal|professional|work|character|previous|current|last|most recent) )?(?:references?|referees?|employers?|sponsors?|guarantors?)\b/;

// Bound each lookup to local context even on unpunctuated pages. Keep
// the original text intact so the next action can have a different scope.
function context(s: string, hit: RegExpExecArray) {
  const end = hit.index + hit[0].length;
  const left = s.slice(Math.max(0, hit.index - 80), hit.index).trimEnd();
  const right = s.slice(end, end + 105).trimStart();
  return { left, right };
}

function requiredNow(s: string, requirement: RegExp) {
  for (const hit of s.matchAll(requirement)) {
    const { left, right } = context(s, hit);
    if (!deferred(left, right)) return true;
  }
  return false;
}

// Keep the order of conflicting rules. Most sentences do not match any
// of them, so look for a candidate once before resolving the exact rule.
const restrictions: [RegExp, Task | undefined, ((s: string) => boolean)?][] = [
  [entryRoute, "delivery"],
  [telephone, "delivery"],
  // These demands can start immediately after an unrelated duty. Match
  // the complete demand locally, even if the preceding verb belongs to
  // an employee or there is no punctuation before the new subject.
  [/\b(?:applications?|submissions?) (?:(?:must|should|have to) be (?:handed in|delivered|posted|taken)|(?:in person|by hand|by post) only)\b/, "delivery"],
  [/\b(?:in[ -]store|in[ -]person|hand[- ]delivered|postal|paper|e-?mail) (?:applications?|submissions?) only\b/, "delivery"],
  [/\b(?:your|the) (?:submission|application|response|answer) (?:DONOT|may not) (?:identify you|(?:reveal|disclose|contain|show|include) (?:your |any )?(?:identity|name|personal details|identifying information))\b/, "format"],
  [/\b(?:quote|cite|enter|state|mention|include) (?:the |our )?(?:(?:advert|vacancy|post|job) )?(?:ref(?:erence)?|code)(?: number)? (?:in|on|with|when) (?:your|the|each|all) (?:correspondence|submissions?|applications?|letters?|CV|LETTER|forms?|e-?mails?|responses?)\b/, "response"],
  [criteria, "response", s => requiredNow(s, criteria)],
  [boxes, "response", s => requiredNow(s, boxes)],
  [/\b(?:it|this|these|the questions?) (?:must|should|needs? to) be answered\b/, "response"],
  [/\b(?:examples? of (?:your|their) work|work examples?|(?:written|work) samples?)\b/, "unclear",
    s => applyingWith.test(s) || /\b(?:required|mandatory|must|expected)\b/.test(s)],
  [/\b(?:your|their) (?:preferred|expected|desired) (?:working )?(?:hours|days|pay|salary|location)\b/, "response",
    s => /\b(?:would be (?:helpful|useful|welcome)|let us know|details of|give us)\b/.test(s)],
  [/\b(?:it|everything|this|documents?|forms?|application|responses?|answers?) (?:must be|should be|is|are) anonymi[sz]ed\b/, "format",
    s => /\b(?:must|should|ensure|make sure|please|before (?:sending|submitting))\b/.test(s)],
  [/\b(?:use|make|put) .{0,55}\b(?:as |in )?the subject of (?:your|the) (?:e-?mail|message)\b/, "format"],
  [askedToSee, "unclear", s => requiredNow(s, askedToSee)],
  [reply, "response", s => requiredNow(s, reply)],
  [/\b(?:show|illustrate|demonstrate|explain|describe|present) (?:clearly )?(?:in|within|on) (?:your|the|this) (?:answer|reply|response|submission|application|form|box|space)\b/, "response"],
  [/\b(?:include|add|enclose|attach|supply|provide|send) (?:us )?an? (?:short |brief |written )?introduction\b/, "response"],
  [/\b(?:send us|submit(?:ting)?|(?:upload|attach)(?:ing)?) (?:your |an? |the )?(?:(?:brief|short|written|full) )?(?:answers?|solutions?|responses?)\b/, "response"],
  [/\b(?:DONOT|never) (?:(?:click|press|hit|select)(?: on)? (?:the )?)?(?:apply|submit|send|upload)\b[^.]{0,54}\b(?:until|before|without|unless)\b/, "delivery",
    s => /\b(?:registered|visited|contacted|registration|account|telephone|appointment|invitation|permission|signing|spoken|attended|obtained)\b/.test(s)],
  [/\b(?:follow|read|check|consult) (?:the |our |these )?(?:application |submission )?(?:instructions|directions|steps)\b/, "delivery",
    s => /\b(?:click|press|hit|select|always|apply (?:now|here|online|below)|application instructions|submission instructions)\b/.test(s)],
  [askedFor, "unclear", s => {
    for (const request of s.matchAll(askedFor)) {
      const { left, right } = context(s, request);
      if (deferred(left, right) && !applying.test(left) && !applying.test(right)) continue;
      const object = right.replace(determiners, "");
      if (particulars.test(right) || information.test(object) || evidence.test(object) ||
          /^to know (?:if|when|whether|where|how|what) you\b/.test(right)) return true;
    }
    return false;
  }],
  [/\b(?:please|must|should|need to|have to) (?:apply|use|demonstrate|show|illustrate)\b.{1,100}\b(?:in|to|for) your (?:answer|response|submission|application)\b/, "response"],
  [/\b(?:hand[- ]deliver(?:y|ed)?|in[- ]person delivery|delivery by hand|postal applications?)\b/, "delivery",
    s => mandatory.test(s) || /\b(?:only|please|your|CV|application|accepted)\b/.test(s)],
  [/\b(?:different|separate|other|additional|further|mandatory|compulsory) (?:application|submission|document|upload) (?:requirements|instructions|procedures|rules|arrangements|steps)\b/, "unclear"],
  [/\b(?:directions|instructions|steps|requirements|procedures) (?:for (?:applying|(?:your |the )?(?:application|submission))|to (?:apply|submit))\b/, "delivery",
    s => /\b(?:separate|additional|further|mandatory|compulsory|essential|required|attached|below|pack|guide|website|link|portal)\b/.test(s)],
  [/\b(?:directions|instructions|steps)\b/, "delivery",
    s => /\b(?:must|need to|should|to be|have to|are to) be (?:followed|completed)|\b(?:must|should|please|need to|have to) follow\b/.test(s)
      || (applying.test(s) && /\b(?:read|follow|check|consult) (?:the |our |these )?(?:application )?(?:directions|instructions|steps)\b/.test(s))],
  [/\b(?:by hand|in (?:black|blue) ink|hand[- ]written)\b/, "format",
    s => /\b(?:CV|LETTER|STATEMENT|answers?|responses?|forms?|application|submission|this|it)\b/.test(s)],
  [/\b(?:merge|combine|join) (?:the |both |your |these )?(?:documents|files|uploads|attachments|both|them|these|those|CV|LETTER)\b/, "format"],
  [/\bseparate (?:uploads|attachments|files)\b/, "format", s => denial.test(s) || /\b(?:no|not|DONOT)\b/.test(s)],
  [/\b(?:name|label|title|rename) (?:each|every|your|both|the) (?:files?|documents?|attachments?)\b/, "format"],
  [denial, "unclear", s => omission.test(s) && /\b(?:applications?|applicants?|submissions?|those|anyone|failure to|disqualif(?:y|ies) (?:you|them))\b/.test(s)
    && applicationDecision(s) !== "neutral"],
  [/\b(?:in[ -]store|online|electronic|digital|emailed|postal) (?:applications?|submissions?) (?:will |are |shall )/, "delivery", s => denial.test(s)],
  [/^(?:all )?(?:compulsory|mandatory|required) fields are (?:marked|indicated) (?:by|with) (?:an? (?:red )?asterisk|\*)$/, undefined],
  [/^(?:please )?(?:submit|send|upload) CV and complete the required fields$/, undefined],
  [/\b(?:(?:compulsory|mandatory|required) fields?|fields? (?:is|are|must be) (?:compulsory|mandatory|required|completed))\b/, "response"],
  [requiredEvidence, "unclear", s => requiredNow(s, requiredEvidence)],
  [portalStep, "delivery", s => requiredNow(s, portalStep)],
  [requiredStep, "delivery"],
  [requestStep, "delivery"],
  [/\b(?:attendance|booking|appointment|registration|enquiries must)\b/, "delivery", s => applying.test(s)],
  [/\bonly (?:applicants|candidates|those) who (?:have )?(?:attended|booked|registered|made contact)\b/, "delivery"],
  [/\b(?:only|sole) (?:way|route|means|method|channel)\b/, "delivery",
    s => /\b(?:applications?|entry|apply|forms?|portal|(?:careers?|recruitment) (?:site|page))\b/.test(s)],
  [/\b(?:applications?|submissions?) (?:are )?(?:accepted|taken|delivered|handed in|left) (?:at|in) (?:person|store|reception|(?:the|our) (?:\w+ )?(?:office|branch|desk|store|shop|centre))\b/, "delivery"],
  [/\b(?:use the (?:first|last) line to|(?:begin|start|finish|end) your (?:submission|reply|answer) with)\b/, "format"],
  [/\bkeep (?:your|the) (?:application|submission) free (?:of|from)\b/, "format", s => identity.test(s)],
  [/\b(?:keep|limit|restrict) (?:your|the) (?:application|response|submission|answer|letter) to .{0,36}\b(?:pages?|words?|sides?|characters?)\b/, "format"],
];
// Every case-sensitive restriction starts at a word boundary or at the
// beginning of the sentence. Search preserves each global pattern's index.
const candidate = new RegExp("(?:^|\\b)(?:" + restrictions.map(([pattern]) => pattern.source).join("|") + ")");

function restriction(s: string): Task | undefined {
  if (!candidate.test(s)) return;
  for (const [pattern, result, applies] of restrictions) {
    if (s.search(pattern) >= 0 && (!applies || applies(s))) return result;
  }
}

const directContact = /\b(?:call|ring|(?:tele)?phone|e-?mail|contact|speak to)\b/;
const contact = /\b(?:visit|book|arrange|attend|register|be registered(?=$|,? (?:on|with|via|at|through|before|prior to|when|ahead of)\b)|obtain|secure|head to|pick up)\b/;
const anonymise = /\b(?:use (?:your |only )?(?:initials|candidate number|anonymi[sz]ed details)|leave out|redact|mask|black out|strip out|obscure|replace|hide|remove|omit)\b/;
const step = /\b(?:complete|tick|select)\b/;
const edit = /\b(?:enter|type|paste|insert|put|mark|select|choose|rank|tick|state|record|indicate|detail|name|specify|sign|number|initial|write down)\b/;
const respond = /\b(?:reply|respond|disclose|let us have|link us to|confirm|declare|summari[sz]e|describe|sketch out|explain|present|write|answer|quote|outline)\b/;
const attach = /\b(?:include|supply|provide|send|attach|upload|append|enclose|add|return)\b/;
const acknowledge = /\b(?:read and accept|agree to|consent to|accept|check|countersign|sign|tick|acknowledge)\b/;

// These pairs govern direct objects. An unrelated object later in the
// sentence must not turn a duty into a direction to applicants.
const useRoute = new RegExp("^(?:" + portal.source + "|(?:application )?form (?:on|from|via) (?:the |our |this )?web ?site\\b)" +
  "(?! (?:to (?:learn|find out) more|for (?:a |the )?(?:full job description|more information))(?:$| (?:on|about|regarding) ))");
const pairs: [RegExp, RegExp, Task][] = [
  [/\b(?:receive|obtain|get|collect)\b/, /^(?:id|access code|number|code) (?:before|first|from|prior to)\b/, "delivery"],
  [/\b(?:collect|request|obtain|get|pick up)\b/,
    /^(?:(?:application|entry) (?:form|pack)|form|pack|(?:entry|unique|referral|registration|application) (?:number|code|id))\b/, "delivery"],
  [/\b(?:hand(?: in)?|post|drop|deliver|bring|lodge)\b/,
    /^(?:(?:completed |signed )?(?:application|submission|entry|form|copy|original)|(?:materials )?(?:to|at|into) (?:the |our )?(?:recruitment )?(?:office|branch|reception|desk))\b/, "delivery"],
  [/\b(?:text|message)\b/, /^(?:(?:full |first |last )?name|contact details|(?:job|vacancy) (?:code|reference)) to\b/, "delivery"],
  [/\b(?:text|message|whatsapp)\b/,
    /^(?:(?:word|code|reference|phrase|keyword) )?\S+(?: \S+)? to (?:(?:the|our|this|that) (?:mobile|number|phone)|\+?\d{4,})\b/, "delivery"],
  [/\b(?:use|visit|go to|open)\b/, useRoute, "delivery"],
  [/\b(?:complete|fill (?:in|out))\b/, /^(?:(?:other|remaining|additional|outstanding) fields|steps)\b/, "response"],
  [/\b(?:name|nominate|list|identify|specify)\b/, particulars, "response"],
  [/\b(?:rank|select|choose|tick)\b/,
    /^(?:preferred )?(?:depots?|teams?|shifts?|branches|locations?|days?|interview slots?)\b/, "response"],
  [/\b(?:start|begin)\b/, /^(?:(?:application|registration) )?process (?:at|with|using|via|through|on) (?:the |our )?(?:link|portal|website)\b/, "delivery"],
  [/\b(?:arrange|book|take|sit)\b/, /^(?:(?:short|online|initial|aptitude|screening|written|practical|technical) ){0,2}(?:tests?|assessments?|interviews?)\b/, "unclear"],
  [/\b(?:use|fill in|complete)\b/, /^(?:space|box|message|field|form)(?: below| (?:provided|above))? to\b/, "response"],
  [/\b(?:prove|evidence|show|demonstrate)\b/, /^(?:how you (?:meet|satisfy|fulfil)|(?:that )?you (?:can|may|have the right to|are eligible to) work|right to work)\b/, "response"],
  [/\b(?:show|present|bring)\b/, /^(?:proof|evidence) of (?:your |the )?(?:identity|qualifications?|address|registration|eligibility|right to work)\b/, "unclear"],
  [/\b(?:indicate|choose|state|specify|tick|confirm)\b/, /^(?:(?:whether|if) (?:you|interested|available)|to (?:agree|confirm|declare|accept|acknowledge))\b/, "response"],
  [/\b(?:share|give|include|provide|attach|supply|send)\b/, /^(?:web |website |portfolio )?links?\b/, "response"],
  [/\b(?:affix|add|append)\b/, /^(?:signature|initials|surname|photograph|photo)\b/, "format"],
  [/\b(?:name|identify|specify)\b/, /^(?:person|individual|employee|colleague) (?:that|who) (?:referred|recommended|introduced|sent|told|invited)\b/, "response"],
  [/\b(?:enter|type|insert|paste|write(?: down)?|put|leave)\b/,
    /^(?:(?:single )?(?:digits?|words?|characters?)|start date|(?:staff|employee|referral|mobile|telephone|contact|phone) (?:number|id|code)|code (?:shown|provided|that appears)|yes or no|(?:\S+ )?as (?:the|your) (?:answer|reply|response))\b/, "response"],
  [/\b(?:answer|reply|respond)\b/, /^(?:here|below|in (?:the )?(?:\w+ )?(?:field|box|space|section))\b/, "response"],
  [/\bintroduce\b/, /^yourself (?:in|using|by|with|to us)\b/, "response"],
  [/\b(?:rate|score)\b/, /^(?:ability|knowledge|skills?|experience|proficiency)\b/, "response"],
  [/\b(?:save|name|label|rename|title)\b/, /^(?:as|under|using|with) (?:your |an? )?(?:own |full |family |first |last |candidate )?(?:names?|surname|code|id|number|pseudonym|initials)\b/, "format"],
  [/\b(?:sign|start|end|finish|begin)\b/, /^(?:off )?with (?:your|the|a) (?:word|phrase|name|surname|reference|code|number|initials|signature|employee|candidate)\b/, "format"],
  [/\b(?:account for|explain|list|justify)\b/,
    /^(?:(?:employment|career) gaps?|(?:gaps?|breaks?) (?:in|between) (?:your )?(?:employment|jobs|work|career))\b/, "response"],
];
const illustrate = /\b(?:give|share|show us|present|provide|attach|include|upload|write)\b/;
const verbs = [directContact, contact, anonymise, step, edit, respond, attach, acknowledge, prepare, illustrate, ...pairs.map(([verb]) => verb)];
// All verbs match whole words. Share the first boundary test before
// trying each group, including verbs with several possible objects.
const actions = new RegExp("\\b(?:" + verbs.map(v => v.source).join("|") + ")\\b", "g");
const determiners = /^(?:(?:us|both|the|an?|your|their|any|each|every|this|all|our|one|two|three|four|five|six|\d+|copies of|recent|latest|relevant) ){1,4}/;

const later = /\b(?:(?:at|during|to|after) (?:your |the |an? )?(?:interview|induction|assessment centre|(?:conditional )?offer(?: of employment)?|appointment|shortlisting)|when (?:you|they) start|if (?:you are )?(?:invited(?: (?:back )?(?:to|for) (?:an? |the )?interview)?|appointed|shortlisted|successful)|if we (?:invite you to (?:an? )?interview|make you an offer|offer you (?:a|the) (?:job|role|post))|(?:shortlisted|successful) (?:applicants?|candidates?))\b/;
const laterAction = new RegExp(later.source + ",?(?: (?:you|we))?(?:'ll| will| may| must| should)?(?: (?:be )?(?:asked|required|ready|prepared) to| ask you to| need to| please)?$");
// "Support healthcare staff • reply with your salary" ends in an object.
// Only an actor in subject position can govern the following action.
const otherActor = /\b(?:we(?:'ll| DONOT| will| would| can| may| must| are happy to)?|(?:team|panel|staff|recruiters|assessors|agencies|post holder) (?:will|would|can|may|must|should))(?: also| have to| \w+ly| sometimes)?$|^(?:our |the )?(?:team|panel|staff|visitors|recruiters|assessors|agencies)$/;
const role = /\b(?:you'll|you will|(?:must|should) be able to|(?:role|post|job) requires you to)(?: also| \w+ly| sometimes)?$/;
const field = /\b(?:(?:box|field|space|section) (?:provided|marked|labelled|below)|(?:on|in) (?:the |your )?(?:first|last|opening) line|(?:top|bottom) of|your submission|in (?:your|the) (?:application|reply|message|answer))\b/;
const personal = /^(?:initials|(?:full )?employment history|(?:predicted|current|expected) (?:[a-z-]+ ){0,2}grades|(?:membership|candidate|registration) (?:number|code|id)|(?:full )?(?:name|postcode)|salary (?:requirements|expectations)|(?:preferred|desired|expected|current) (?:pay|salary|hours|shifts?|days?|location)|notice period|availability|(?:last |first )?(?:sheet|page)|(?:locations?|branches) in order of preference)\b/;
const identity = /\b(?:names?|surnames?|address(?:es)?|(?:telephone|phone|mobile) numbers?|postcodes?|dates? of birth|identity|photographs?|photos?|initials|(?:personal|identifying|identifiable) (?:information|details|marks))\b/;
const information = /^(?:statement (?:of|explaining)|(?:[a-z-]+-digit )?code\b|(?:contact |mobile |telephone |phone ){1,2}numbers?|(?:the )?(?:type|kind) of (?:visa|permit|licence) you (?:have|hold)|(?:(?:recent|work|practical|written) )?examples? (?:of|from|showing)|answers? to (?:the|our|this|these)|(?:details|confirmation|evidence|proof) of (?:any |all |your |relevant |previous |current |unspent |criminal ){0,4}(?:employment|address|availability|convictions?|qualifications?|history|salary|pay|hours|notice period|right to work|work permits?|registration|visa|identity|training|experience))\b/;
const agreement = /^(?:declarations?|consent|acknowledgements?|terms|conditions?|privacy (?:notice|statement|policy)|background check|sharing your details)\b/;
const evidence = /^(?:link to|evidence of|proof of|certified translations?|(?:copy|scan|image) of your|samples? of|case stud(?:y|ies)|paragraphs?|(?:attached|supporting) (?:material|documents?|documentation)|(?:(?:short|brief|written) )?(?:summary|account|note|review|description|outline) of your|names? of|work samples?|portfolios?|referees?|references?)\b/;

const enquiry = /\b(?:informal (?:chat|discussion)|(?:further|more) information|if you (?:wish|have (?:any )?questions|would like|need an? adjustment))\b/;
const invitation = new RegExp(enquiry.source + "(?: to| before applying)?,?(?: please| arrange a)?$");
const optional = /\b(?:you (?:can|may)|welcome to|feel free to)(?: arrange a)?$/;
const recipient = /^(?:us|hr|reception|recruitment|\+?\d+|(?:a member of )?(?:the|our) (?:\w+ )?(?:office|branch|unit|team|desk|manager|department|coordinator|reception|recruiter))\b/;
function requiredContact(verb: string, left: string, right: string, now: boolean) {
  if (/\b(?:to express (?:your )?interest|entry pack|(?:registration|application|entry|referral) (?:code|number|id))\b/.test(right)) return true;
  if (/^(?:(?:an?|the|our) )?mandatory\b/.test(right)) return true;
  const offer = invitation.exec(left);
  // "Call us for a chat if you wish" is a complete invitation. Its
  // optionality does not carry across to a second command.
  if (offer && (directContact.test(left.slice(0, offer.index)) || contact.test(left.slice(0, offer.index))) &&
      (now || /^(?:(?:the|our) \w+ )?first\b/.test(right))) return true;
  if (optional.test(left) || (offer && (/\b(?:informal|wish|would like|before applying)\b|,/.test(offer[0]) || !directContact.test(left.slice(0, offer.index))))) return false;
  if (left.endsWith(",") && /\bif you /.test(left) && enquiry.test(left)) return false;
  if (directContact.test(verb) && recipient.test(right) && /^[a-z ]{1,32} first (?:you (?:may|can)|if you .{1,56}, please)\b/.test(right)) return true;
  const help = enquiry.exec(right);
  if (help && !mandatory.test(left)) {
    const object = right.slice(0, help.index);
    if (!directContact.test(object) && !applying.test(object) && !(/\bfirst\b/.test(object) && directContact.test(right.slice(help.index)))) return false;
  }
  if (now || ((directContact.test(verb) || verb === "register") && /^first\b/.test(right))) return true;
  if (verb === "register" && /^(?:your )?interest (?:by|before|with|via|at) (?!sending|submitting|uploading|attaching)/.test(right)) return true;
  if (verb === "register" || verb === "be registered") return registerOn.exec(right)?.index === 0;
  if (!directContact.test(verb)) return false;
  if (recipient.test(right) && /\bto (?:book|arrange|schedule|reserve) (?:an? |your )?(?:slot|visit|appointment|interview|place)\b/.test(right)
      && !/\bfor (?:our |the )?(?:customers?|tenants?|clients?|patients?|colleagues?)\b/.test(right)) return true;
  if (/^first,?$/.test(left)) return true;
  const command = /\b(?:must|should|have to|need to|required to)(?: first)?$/.test(left) && !/\bwill (?:have|need) to$/.test(left);
  const applicant = /\b(?:applicants|candidates)\b/.test(left);
  return (recipient.test(right) || applicant) && (command || /\bfirst\b/.test(right));
}

// An ordinary Apply button is also often "below". Bind that word to
// its own object, even when another button follows on the same line.
function inForm(right: string) {
  if (field.test(right)) return true;
  const pointer = /\b(?:here|below)\b/.exec(right);
  if (!pointer || !/^(?:your|their|an?|the|them|both|one|two|three)\b/.test(right)) return false;
  return !/\b(?:apply|button|link)$/.test(right.slice(0, pointer.index).trimEnd());
}

// A prompt can govern a topic directly ("Outline a recent challenge")
// or ask for an example. Read the head of the object, not just "your"
// or "how" somewhere else in a list of responsibilities.
const example = /^(?:(?:brief|short|written|practical|past|work) )?(?:examples? (?:of|from|showing|where|when)|(?:overview|account|description|summary|outline) of|(?:some )?evidence of your|details of (?:any |your )?(?:employment|career) gaps)\b/;
const topic = /^(?:challenges?|difficulties|disagreements?|problems?|dilemmas?|achievements?|accomplishments?|situation where|time when|reasons? for applying|(?:last |previous )?project you)\b/;
function responsePrompt(verb: string, left: string, right: string, object: string) {
  const answer = respond.test(verb);
  const exampleVerb = answer || illustrate.test(verb);
  if (!exampleVerb && !edit.test(verb) && !attach.test(verb) && verb !== "introduce") return false;
  if (/\b(?:in|using) (?:the |this )?(?:field|box|space|section) (?:provided|below|marked|above),?$/.test(left)) return true;
  if (exampleVerb && example.test(object)) return true;
  if (!answer || !/^(?:outline|sketch out|summari[sz]e|explain|describe|present)$/.test(verb)) return false;
  return topic.test(object) || /^(?:how|what|why|when|where|which|whether|in (?:one|two|three|\d+) (?:words|sentences|lines)) (?:[a-z'-]+ ){0,4}(?:you|your|applying|applied)\b/.test(right);
}

// A later stage can qualify the object of the verb. A separate clause
// ("... now • hours can be discussed at interview") breaks the link.
function deferred(left: string, right: string) {
  const prefix = laterAction.exec(left);
  if (prefix && (!prefix.index || prefix[0].includes(",") || /\b(?:only|then|and|or|but) $/.test(left.slice(0, prefix.index)))) return true;
  const stage = later.exec(right);
  if (!stage || right.startsWith(",", stage.index + stage[0].length)) return false;
  // "Choose your shift • At interview we will check your ID" has a new
  // subject after the date. The first action may still be due now.
  if (/^ (?:we|you|they|our|the (?:panel|team|employer)|please|applicants|candidates|bring|show|present)\b/.test(
    right.slice(stage.index + stage[0].length))) return false;
  const object = right.slice(0, stage.index);
  // When markup interrupts an employer's sentence, the resumed object
  // still belongs to the employer. It cannot date an intervening request.
  if (/\b(?:we|staff|team) (?:will |can |may )?(?:check|verify|review|assess|discuss)\b/.test(left) &&
      / \b(?:your|the) (?:identity|details|documents|qualifications|references|application)\s*$/.test(object)) return false;
  return !applying.test(object) &&
    !/\b(?:now|today|first|please|we|they|can|may|will|must|are|is|bring|below|here|provided|submission|our (?:team|staff)|takes? place|discuss|choose|rank|ask|review|select|check|decide)\b/.test(object);
}

// A direction can point back to a vacancy code or a phrase instead of
// repeating it. The reference itself is ordinary listing information.
const referTo = /\b(?:(?:mention|enter|insert|note|quote|reference|repeat|state|put|type|use|copy|write|include|add) (?:it|this|that|the above)(?: (?:code|reference|number|phrase|word))?|(?:it|this|that)(?: (?:code|reference|number|phrase|word))? (?:must|should) (?:appear|be (?:included|mentioned|quoted|stated))) /;
const destination = /(?:(?:in|into|on|at|to) (?:(?:the|your|each|every|all|first) ){0,2}(?:messages?|e-?mails?|subject|box|field|letters?|applications?|answers?|responses?|submissions?|pages?|correspondence|files?|forms?|CV|LETTER)|when (?:applying|you apply)|below|here)\b/;
const crossReference = new RegExp(referTo.source + destination.source);
const identifier = /\b(?:ref(?:erence)?|number|code|phrase|word|id)\b/;
const reuse = /^(?:(?:please|always|kindly|remember to|(?:you|applicants|candidates) (?:must|should)) ){0,2}(?:quote|(?:quote|use|cite|enter|repeat|mention|give) (?:it|this|that|the above)(?: (?:reference|code|id|number|word|phrase))?|(?:(?:it|this|that) )?(?:must|should|is to) be (?:quoted|cited|stated|included))$/;
const requiredIn = new RegExp("\\b(?:required|compulsory|mandatory|essential|to be (?:quoted|cited|included)) " + destination.source);

export function refersBack(sentence: string, previous: string) {
  return identifier.test(previous) &&
    (crossReference.test(sentence) || requiredIn.test(sentence) || reuse.test(sentence));
}

export function applicationTask(sentence: string): Task | undefined {
  if (crossReference.test(sentence) || (identifier.test(sentence) && requiredIn.test(sentence))) return "response";
  const rule = restriction(sentence);
  if (rule) return rule;
  // Check each verb before "upload", "include" and "send" collapse into
  // SEND. A stage or actor can govern one action without hiding the next.
  // A previous match can return early. Restart the scan for each sentence.
  actions.lastIndex = 0;
  let hit: RegExpExecArray | null;
  while ((hit = actions.exec(sentence))) {
    const verb = hit[0];
    const { left, right } = context(sentence, hit);
    const now = applying.test(left) || applying.test(right) || applyingWith.test(left) || applyingWith.test(right);
    const input = inForm(right);
    if (otherActor.test(left) || /\b(?:DONOT need to|no need to)$/.test(left)) continue;
    // In "we'll call you to arrange an interview" the callback and
    // its purpose both belong to the employer. A further verb is separate.
    if (/^(?:arrange|book)$/.test(verb) &&
        /\b(?:we(?:'ll| will)|(?:team|panel|staff|recruiters) will) (?:(?:call|phone|telephone|contact|e-?mail) you|(?:get|be) in touch) to$/.test(left)) continue;
    // "Receive an email with a code" describes the employer's action.
    if (/^e-?mail$/.test(verb) && !right.startsWith("us ") &&
        /\b(?:an|the|your|our|their|by|via|check|receive|received)$/.test(left)) continue;
    // A prohibition on writing in the letter box belongs to the document
    // grammar. Keep checking for a separate input on the same line.
    if (verb === "write" && /\bDONOT$/.test(left) && /^anything in the (?:box|field)\b[^,]*\bLETTER\b/.test(right)) continue;
    // A slot at the assessment centre can be booked before applying.
    // The location cannot defer an explicit application deadline.
    // An acknowledgement is still actionable next to a capability.
    if (!now && deferred(left, right)) continue;
    if (!now && !input && role.test(left) && verb !== "tick") continue;
    if (!now && /^(?:book|arrange)$/.test(verb) && optional.test(left) && /\b(?:visit|chat|discussion)\b/.test(right)) continue;
    if ((contact.test(verb) || directContact.test(verb)) && requiredContact(verb, left, right, now)) return "delivery";
    const object = right.replace(determiners, "");
    if (responsePrompt(verb, left, right, object)) return "response";
    if (/^e-?mail$/.test(verb) && evidence.test(object)) return "delivery";
    if (prepare.test(verb) && now
      && !/^(?:CV|LETTER|application|sure|certain)\b/.test(object)) return "response";
    if (/^(?:number|sign|initial|countersign)$/.test(verb) &&
        /^(?:and (?:date|sign|initial) )?(?:(?:every|each|all|the|both|your|first|last|final) )*(?:pages?|sheets?|files?|copies|documents?|forms?|attachments?|application|submission|it|them)\b/.test(right)) return "format";
    if (edit.test(verb) && /\b(?:headers?|footers?|margins?|subject line|first line|file ?name)\b/.test(right)) return "format";
    for (const [action, target, reason] of pairs) {
      if (action.test(verb) && target.test(object)) return reason;
    }
    if (anonymise.test(verb) && (verb.startsWith("use") || (identity.test(right) &&
        (now || /\b(?:your|from (?:the|all))\b|^(?:any|all) (?:identifying|identifiable)\b/.test(right) ||
          /^(?:redact|mask|black out|obscure)$/.test(verb) && (!left || /(?:^| )(?:please|must|should)$/.test(left)))))) return "format";
    if ((step.test(verb) && now) || (acknowledge.test(verb) && agreement.test(object) &&
        (verb !== "check" || now || input))) return "response";
    if (verb === "declare" && /^(?:any|all)\b/.test(right)) return "response";
    if (attach.test(verb) && (evidence.test(object) || personal.test(object) || information.test(object)) && !/\b(?:tasks|duties|data(?: may)?|workload(?: can)?)$/.test(left)) return "unclear";
    if (edit.test(verb) && (input || personal.test(object) || (now && /^(?:type|insert|enter|paste|record|write|state|specify|select|tick)$/.test(verb))
        || /^(?:the )?(?:dates? of (?:your|the next|any) |(?:code )?word |(?:phrase|code) (?:['"]|below))/.test(right) || /^(?:(?:your|two|three) dates?|your form with|and date (?:each|every))\b/.test(right))) return "response";
    if (respond.test(verb) && (input || /^(?:your |with |us |acceptance |the dates|how your|any other|the (?:advert|job|vacancy) code|an? (?:brief |short )?(?:note|paragraph|account) )/.test(right) ||
        /^(?:(?:examples? of|a sample of|(?:one|two|three) of) your|(?:all|the) (?:of )?(?:the )?(?:\w+ )?questions)\b/.test(right))) return "response";
  }
}
