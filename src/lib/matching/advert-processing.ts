// Recognise the employer as the agent only when the complete action can
// be accounted for. "We require you to anonymise..." and "We anonymise..."
// have the same nouns and verb but give the applicant different work.
const employee = /^(?:we(?:'ll)?|(?:our|the) (?:(?:hr|internal|recruitment|recruiting|resourcing|selection|hiring|interview|shortlisting) )?(?:team|administrators?|(?:panel )?secretary|panel|staff|assessors?|reviewers?|system|recruiters?|editors|software|managers?)|(?:our |the )?(?:hr|recruitment)) /;
const received = /^(?:for (?:shortlisting|(?:the )?(?:first|initial) round)|after the (?:deadline|closing date)|how we recruit|(?:once|when|after) (?:we (?:have )?(?:receive|download)(?:d)? (?:CV|your application|your files|both documents)|(?:CV|your application) (?:has been|is) received)),? /;
const stage = / (?:for shortlisting|before (?:shortlisting|circulation|distribution|assessment|review|(?:scoring|reviewing|assessing) (?:it|them)|(?:we|they) (?:send|pass) (?:it|them) to (?:our|the) (?:selection )?panel|(?:passing|sending) them to (?:the|our) (?:selection )?(?:panel|assessors))|after (?:receipt|download)|when we (?:download|receive) the documents|before (?:the |our )?(?:selection )?panel (?:sees?|reviews?) (?:CV|applications?))$/;
const tool = /^(?:DONOT |does not |will not |won't |never |refuses? to |only )?uses? (?:an? )?(?:automated decision[- ]making (?:or|and) )?(?:(?:generative )?(?:ai|artificial intelligence(?: \(ai\))?|automated)(?: (?:tools?|systems?|algorithms?|software))?|(?:large )?language models?|software) /;

// Normalise the arguments, not the verb. A new verb, an unknown actor, a
// qualification or a candidate-specific instruction must survive intact.
function argumentsOf(s: string) {
  return s
    .replace(/\bon file\b/g, "on record").replace(/\bfile ?name\b/g, "FILENAME")
    .replace(/\b(?:our|the) (?:(?:selection|hiring|interview|shortlisting) )?(?:panel|assessors?|reviewers?)\b/g, "PANEL")
    .replace(/\b(?:(?:your|the|both|these|all|each|every|incoming|job|completed|submitted|received|(?:candidates|applicants)') ){0,5}(?:CV|LETTER|applications?|submissions?|documents?|files?)\b/g, "DOC")
    .replace(/\bDOC (?:and|or) DOC\b/g, "DOC")
    .replace(/\b(?:your |all )?(?:names?|(?:home |email |postal )?addresses|(?:personal|identifying|contact) (?:details|information)|dates? of birth|postcodes?|photographs?|surnames?)\b/g, "PII")
    .replace(/\bPII(?:, PII)*(?:,? and PII)?\b/g, "PII");
}

function handles(predicate: string) {
  const s = argumentsOf(predicate.replace(stage, "").replace(/^all CV\b/, "CV"));
  if (/^(?:removes?|redacts?|masks?|strips?|takes?) (?:the )?PII(?: of (?:your )?(?:previous employers|referees))?(?: (?:from|out of) DOC)?$/.test(s)) return true;
  if (/^(?:adds?|attaches?|appends?) DOC to DOC for (?:PANEL|(?:the |our )?(?:interviewers|assessors))$/.test(s)) return true;
  if (/^anonymi[sz]es? DOC(?: and discards? the originals)?$/.test(s)) return true;
  if (/^prints? DOC on a4 paper$/.test(s)) return true;
  if (/^(?:converts?|turns?|combines?|merges?|joins?|puts?) (?:DOC|it|them) (?:to|in|into|as) (?:(?:a|one|a single) )?(?:pdfs?|DOC)(?: for PANEL| so PANEL can read (?:it|them))?$/.test(s)) return true;
  if (/^(?:adds?|affix(?:es)?|appends?) (?:a|the|our) (?:(?:(?:job|vacancy) )?(?:reference(?: number)?|number)|signature|initials) to (?:(?:each |the )?FILENAME|DOC|(?:the|your) form|the (?:first|last) (?:page|sheet)(?: of DOC)?)(?: automatically)?$/.test(s)) return true;
  if (/^(?:gives?|assigns?) DOC a reference(?: number)?(?: after receipt)?$/.test(s)) return true;
  if (/^needs? time to (?:review|read|assess) DOC$/.test(s)) return true;
  if (/^(?:sends?|e-?mails?) (?:you a copy of DOC|(?:you )?(?:a copy of )?DOC(?: to you)? for your records)$/.test(s)) return true;
  if (/^(?:sends?|gives?|supplies|supply) PANEL (?:with )?(?:a (?:one-page |short )?summary of DOC(?:,? with PII removed)?|copies of (?:all )?(?:certificates|references|DOC) already on record)$/.test(s)) return true;
  if (/^(?:keeps?|stores?|retains?) DOC (?:on record )?for (?:a|one|two|three|six|twelve|\d+) (?:months?|years?)(?: after (?:the )?(?:competition|vacancy|post) closes)?$/.test(s)) return true;
  return /^(?:assess(?:es)?|scores?|reviews?|screens?|checks?) DOC against (?:the )?(?:published |essential )?(?:criteria|job description|person specification|eligibility declaration held on record)(?: in the (?:role profile|person specification))?$/.test(s);
}

function screens(purpose: string) {
  if (/^to (?:make (?:hiring|recruitment) decisions|decide (?:whether|who) to (?:interview|shortlist)(?: you)?)$/.test(purpose)) return true;
  if (/^to support (?:parts of )?(?:the|our) (?:hiring|recruitment) process(?:,? such as reviewing applications(?:, analy[sz]ing CV,? (?:and|or) assessing responses)?\.*)?$/.test(purpose)) return true;
  if (/^when we (?:review|sift|sort|assess|screen) (?:job )?applications$/.test(purpose)) return true;
  if (/^(?:when|for) (?:screening|shortlisting|sifting)(?: and every application will be read by (?:(?:two|three) members of )?(?:our |the )?(?:hr |recruitment )?(?:team|panel|staff))?$/.test(purpose)) return true;
  if (!purpose.startsWith("to ")) return false;
  const action = purpose.replace(/^to (?:help (?:us )?)?/, "")
    .replace(/ (?:fairly|objectively|consistently)(?: and (?:fairly|objectively|consistently))?$/, "");
  if (/^(?:direct|route|send|forward) DOC to (?:the )?(?:right |appropriate )?(?:recruiter|team|department)$/.test(argumentsOf(action))) return true;
  return /^(?:(?:screen|sift|sort|rank|review|assess|shortlist|assist|score)(?: and score)?|(?:flag|check for|identify|detect) duplicate) (?:our )?(?:recruiters?|applicants?|candidates?|DOC(?: by department)?)$/.test(argumentsOf(action)) || handles(action);
}

// Automated interview transcription and screening concern employer
// processing. A separate consent or a requirement on the writer survives.
const reviewByStaff = /^(?:every |each )?application is reviewed by (?:an? )?(?:human|person),? (?:not|never) (?:decided|reviewed|scored) by ai$/;
const recorder = /^we (?:also )?(?:use|have) (?:an? )?ai note[- ]?taker(?: \([a-z-]+\))? (?:in|during|for) (?:our )?interviews(?: so interviewers can stay present)?(?: \(which you can opt out of(?:,? just let us know)?,?\))?$/;

export function employerProcessing(sentence: string) {
  if (/^(?:we(?:'ll| will| may)|(?:our|the) (?:hr|recruitment) team will) (?:confirm|discuss|agree) (?:your|the) (?:proposed |expected )?(?:start date|hours|salary|shift pattern) (?:at (?:your |the )?interview|after (?:an? )?(?:conditional )?offer)$/.test(sentence)) return true;
  if (/^you(?:'ll| will) receive (?:an? )?(?:reference(?: number)?|acknowledgement|confirmation) (?:when|after|once) we (?:receive|process) your application$/.test(sentence)) return true;
  if (/^(?:our |the )?(?:shortlisting|recruitment|selection|scoring) (?:process|procedure) is anonymous$/.test(sentence)) return true;
  if (/^(?:both|they|the documents|the files) (?:are|will be) (?:kept|stored|saved|combined) in (?:the same|one|a single) (?:file|document) by (?:our|the) (?:recruitment |hr )?(?:team|staff|panel)$/.test(sentence)) return true;
  if (sentence.includes("ai")) {
    const [recording, review, extra] = sentence.split(" and ", 3);
    if (extra === undefined && recorder.test(recording) && (!review || reviewByStaff.test(review))) return true;
    if (reviewByStaff.test(sentence)) return true;
  }
  if (/^(?:the majority of|most) applications we receive are written by (?:the )?(?:applicants|candidates) themselves$/.test(sentence)) return true;
  if (/^we (?:ask|require) (?:the |our )?(?:hiring|line|recruiting) manager to (?:sign|complete|approve) (?:the |an? )?(?:appointment|selection|interview) (?:form|paperwork|record)$/.test(sentence)) return true;
  if (/^(?:all )?our (?:online )?(?:application|recruitment) (?:guides|guidance|materials) (?:were|was) written by (?:our|the) (?:team|staff) without (?:using )?(?:ai|artificial intelligence)$/.test(sentence)) return true;
  if (/^(?:when|after|once) (?:you (?:submit|send) (?:your|an) application|we receive your application),? we(?:'ll| will) (?:send|email) you (?:an? )?(?:link|invitation) to (?:book|schedule|arrange) (?:an? )?(?:call|interview)(?: with (?:one of )?our (?:team|recruiters))?$/.test(sentence)) return true;
  if (/^(?:all )?applications (?:are|will be) (?:reviewed|assessed|read|checked) by (?:our|the) (?:recruitment |selection |hiring )?(?:team|panel)$/.test(sentence)) return true;
  if (/^(?:we|(?:our|the) (?:recruitment )?team) (?:will )?(?:review|assess|read|shortlist) (?:CV|applications) (?:as (?:they|we) (?:come in|receive them)|on (?:a )?rolling basis)(?: and may close (?:the|this) (?:role|vacancy|post) early)?$/.test(sentence)) return true;
  if (/^ai is not used to make (?:hiring|recruitment) decisions$/.test(sentence)
    || /^ai(?: systems?| tools?)? (?:is|are) not (?:involved|used) in (?:our )?(?:decisions about (?:applicants|candidates)|(?:hiring|recruitment) decisions)$/.test(sentence)
    || /^(?:all )?(?:applications|applicants|candidates|CV) (?:are|will be) (?:reviewed|assessed|read|shortlisted|scored) by (?:(?:our|the) (?:team|panel)|humans|people),? (?:not|never) (?:by )?(?:ai|artificial intelligence)$/.test(sentence)) return true;
  const s = sentence.replace(received, "").replace(/^please note (?:that )?/, "");
  const staff = employee.exec(s);
  if (!staff) return false;
  const verb = s.slice(staff[0].length).replace(/^(?:will|may|can) (?!not )/, "");
  if (/^(?:adds?|attaches?|appends?) LETTER$/.test(verb.replace(stage, "").replace(/ after the (?:deadline|closing date)$/, ""))) return true;
  if (/^(?:reads?|reviews?|assess(?:es)?|scores?) (?:each |every |all )?(?:CV|applications?) without (?:using )?(?:ai|artificial intelligence)$/.test(verb)) return true;
  const instrument = tool.exec(verb);
  if (instrument) return screens(verb.slice(instrument[0].length));
  // The employer may perform several steps in a single sentence.
  const actions = verb.replace(stage, "").split(/ and (?=removes? |redacts? |anonymi[sz]es? |converts? |sends? |checks? )/);
  return actions.every(handles);
}

// Resolve the subject of "help" first. A conjunction can join types of
// support, stages of recruitment or entirely separate needs.
const aid = /^(?:(?:any|an?|some) )?(?:(?:reasonable|workplace|additional|extra|disability[- ]related) )?(?:accommodations?|adjustments?|assistance|support|help)$/;
const phase = "(?:application|recruitment|recruiting|selection|interview|hiring|onboarding)";
const processStage = "(?:(?:the|your|our|this) )?(?:job )?" + phase + "(?: (?:and|or) " + phase + ")?(?: process| stage)?";
const during = new RegExp(" (?:with|during|for|in|at|throughout|(?:at|for) any (?:stage of|point in)) " + processStage + "$");
const applying = / (?:seeking a job opportunity|(?:to apply|(?:while )?applying)(?: for (?:one of our (?:roles|jobs|positions)|this (?:role|job|position)))?|(?:with|(?:with |in )?(?:completing|submitting)|to (?:complete|submit)) (?:the|your|our) (?:online )?application(?: form)?)$/;
const supportPurpose = new RegExp(during.source + "|" + applying.source);
const accessible = /^(?:the|this|our) (?:advert(?:isement)?|job description|candidate pack|application (?:pack|form)) in (?:large[- ]print|braille|an? (?:accessible|alternative|different) format)$/;

function assistance(s: string) {
  if (accessible.test(s)) return true;
  return s.replace(/ (?:due to|because of) (?:a|your) disability$/, "")
    .split(/,? including /).every(part =>
      part.replace(supportPurpose, "").split(/,? (?:or|and) /).every(item => aid.test(item)));
}

const difficulty = /^(?:you )?(?:have|experience|encounter|are experiencing) (?:any )?technical (?:issues?|problems?|difficulties) (?:applying(?: online)?|(?:with|completing|submitting) (?:the|your) (?:online )?application(?: form)?)$/;
const need = /^(?:you )?(?:need|require|would like|would benefit from) /;
function needsHelp(s: string) {
  return s.replace(/^have (?:a )?disability(?: or (?:a )?long-term health condition)? and /, "")
    .split(/,? (?:or|and) (?:if )?(?=(?:you )?(?:need|require|would|experience|encounter|have) )/)
    .every(t => difficulty.test(t) || (need.test(t) && assistance(t.replace(need, ""))));
}

// The contact can precede or follow the need for help. Keep deadlines,
// requests for a yes/no answer and alternative submission routes.
const invitation = "(?:(?:you (?:can|may)|please|(?:please )?feel free to) )?";
const team = "(?:us|(?:our|the) (?:(?:recruitment|hr|support|accessibility) )?(?:team|recruiters))(?: (?:by e-?mail )?(?:at|on|via) ADDRESS)?";
const contact = "(?:(?:contact|call|e-?mail|reach out to|get in touch with) " + team + "|(?:contact|e-?mail) ADDRESS)";
const notification = /(?:(?:please |you (?:can|may) )?let us know|you(?:'ll| will) (?:have the opportunity|be able) to let us know)(?: (?:after|once|when) you(?:'ve| have)? (?:sent|submitted|made) your application)?/;
const contactLast = new RegExp(",? (?:" + invitation + "(?:" + contact + "|(?:tell|notify|inform) " + team + ")|" + notification.source + ")$");
const contactFirst = new RegExp("^(?:" + invitation + "(?:" + contact + "|let us know)|you (?:can|may) let us know when you apply) (if you|for) ");
const guidance = /^(?:need|would like) (?:advice|help|support) (?:(?:with|about|on) )?(?:writing|preparing|uploading) (?:CV|LETTER|your application)$/;

// The employer can offer an adjustment directly, or promise it to a
// named group. Check every purpose before attributing it to the employer.
const beneficiary = "(?:(?:qualified|eligible) )?(?:individuals|people|persons|applicants|candidates|employees) with (?:a disability|disabilities)";
const passive = new RegExp("^(?:we (?:will )?ensure (?:that )?)?" + beneficiary + " (?:are|will be) (?:provided(?: with)?|offered|given) ");
const recipient = new RegExp(" (?:to|for) " + beneficiary + "(?= |$)");
const offer = /^(?:we|our (?:recruitment )?team) (?:can |will |are happy to )?(?:arrange|offer|provide|make) (?:you )?/;
const participation = new RegExp("^(?:participate|take part) in " + processStage + "$");
const employment = /^(?:perform (?:the )?(?:essential )?(?:job )?(?:duties|functions)|(?:receive|access) (?:other )?benefits(?: and privileges)?(?: of employment)?)$/;
function offersHelp(s: string) {
  if (/^(?:we|our (?:recruitment )?team) (?:can|are happy to) help you (?:to )?(?:complete|submit) (?:the|your) (?:online )?application(?: form)?$/.test(s)) return true;
  const provider = offer.exec(s) ?? passive.exec(s);
  if (!provider) return false;
  const object = s.slice(provider[0].length).replace(recipient, "").replace(/,? (?:as appropriate|as needed|where necessary)$/, "");
  if (assistance(object)) return true;
  const [item, ...goals] = object.split(/,? (?:and )?to /);
  return aid.test(item) && goals.every(goal => participation.test(goal) || employment.test(goal));
}

function supportNotice(s: string) {
  if (!/\b(?:accommodations?|adjustments?|assistance|support|help|technical|advice|format|braille|large[- ]print)\b/.test(s)) return false;
  if (offersHelp(s)) return true;
  const first = contactFirst.exec(s);
  if (first) {
    const purpose = s.slice(first[0].length);
    return first[1] === "for" ? assistance(purpose) : needsHelp(purpose);
  }
  const condition = /^(?:if|should) you /.exec(s);
  if (!condition) return false;
  const last = contactLast.exec(s);
  if (!last) return false;
  const purpose = s.slice(condition[0].length, last.index);
  return needsHelp(purpose) || guidance.test(purpose);
}

// Optional use of a familiar language leaves translation to the employer.
// Neither a direction to use a particular language nor a request for a
// translated attachment is accounted for here.
const preference = /^if (?:you (?:prefer|wish)|(?:it|this|that) makes (?:applying|it|(?:the|your) application(?: process)?) easier(?: for you)?),? /;
const choice = /^(?:you (?:can|may|are welcome to)|(?:please )?feel free to) (?:complete|fill in|write|submit) (?:your|the) application(?: form)? in (?:your (?:first|preferred|native) language|any language)/;
const translation = /^(?:,? (?:and )?we(?:'ll| can| will|'re (?:really )?happy to| are (?:really )?happy to) translate (?:it|your application)(?: afterwards| later| for you)?)?$/;
function languageChoice(s: string) {
  const option = s.replace(preference, "");
  return choice.test(option) && translation.test(option.replace(choice, ""));
}

// Check each group in an inclusive invitation. "Including" can also
// introduce a document or a task, even in an equal opportunities notice.
const welcome = /^(?:as an equal opportunit(?:y|ies) employer,? )?we (?:are an equal opportunit(?:y|ies) employer and (?:we )?)?(?:(?:especially|particularly|actively|strongly) )?(?:welcome|invite|encourage) applications from /;
const population = /^(?:everyone|all (?:backgrounds|groups|sections of the community)|women|men|carers|ethnic minorities|(?:disabled|raciali[sz]ed|indigenous)(?: (?:people|persons|applicants|candidates))?)$/;
const community = /^(?:(?:members of|people from) )?(?:all )?(?:equity[- ]seeking|under[- ]?represented|ethnic minority|minority ethnic) (?:groups|communities|backgrounds)$/;
const characteristic = /^(?:(?:persons|people|candidates|applicants) (?:of|with) )?(?:all )?(?:ages?|backgrounds|disabilities|gender identities|sexual orientations|(?:gender )?expressions|faiths|religions)$/;
function inclusiveInvitation(s: string) {
  if (!welcome.test(s)) return false;
  return s.replace(welcome, "").replace(/,? (?:including|such as)(?:,? \(?but (?:certainly )?not limited to\)?,?)? /g, ", ")
    .split(/,? (?:and|or) |, /).every(group => population.test(group) || community.test(group) || characteristic.test(group));
}

const information = /^(?:for (?:more|further) (?:information|details)|to (?:learn|find out) more)(?: about (?:us|our (?:work|company|products|team|mission)))?,? (?:please )?(?:visit|see|go to) (?:our (?:company )?(?:website|homepage)|(?:https?:\/\/|www\.)[a-z0-9_.-]+\/?)(?: and follow us on (?:linkedin|twitter|facebook|instagram|x)(?: @[\w-]+)?)?$/;
const data = /^(?:please note (?:that )?)?(?:when|once|after|if) you (?:submit|send|make) (?:your|an) application,? (?:your (?:personal )?data (?:is|will be) processed|we (?:will )?process your (?:personal )?data) (?:in (?:line|accordance) with|under) (?:our|the) (?:recruitment |candidate )?privacy (?:policy|notice|statement)$/;

// An invitation to ask questions can sit immediately after permission
// to use a tool. A request to report using it is a different instruction.
const questions = /if you have (?:any )?(?:questions?|queries|concerns?)(?: (?:about|regarding) (?:the|our) (?:role|position|recruitment process|application process))?/;
const askUs = /(?:please )?(?:let us know|contact us|get in touch)/;
const enquiries = new RegExp("^(?:" + questions.source + ",? " + askUs.source + "|" + askUs.source + " " + questions.source + ")$");

// An employer can support a visa application. This describes what the
// employer offers, irrespective of the applicant's eligibility. Do not
// mask "applications" globally or consume a request for proof or status.
const employerOffer = /^(?:(?:visa )?sponsorship:? )?(?:unfortunately,? )?(?:at (?:this time|present),? )?we (DONOT|will not|won't|can|will|(?:are|aren't) able to|are (?:unable|not able) to) /;
const sponsorship = /^(?:provide|offer) (?:(?:uk |work )?visa )?sponsorship$/;
const visaSupport = /^(?:support(?: for| with)?|sponsor|help with|assist with|provide support (?:for|with)) (?:any |your |new )?(?:uk |work )?visa applications?$/;
export function visaNotice(s: string) {
  if (!s.includes("visa") && !s.includes("sponsorship")) return;
  const offer = s.replace(/ (?:for this (?:role|post|position|job)|at present|at this time|currently)$/, "");
  if (/^(?:no (?:visa )?sponsorship(?: available)?|(?:visa )?sponsorship (?:is |will be )?not (?:available|offered|provided))$/.test(offer)) return "refused";
  const speaker = employerOffer.exec(offer);
  if (!speaker) return;
  const [first, second, extra] = offer.slice(speaker[0].length).split(/ (?:and|or) /, 3);
  if (extra !== undefined) return;
  if (second !== undefined ? !sponsorship.test(first) || !visaSupport.test(second)
      : !sponsorship.test(first) && !visaSupport.test(first)) return;
  return /^(?:can|will|are able to)$/.test(speaker[1]) ? "offered" : "refused";
}

export function applicantInformation(s: string) {
  if (enquiries.test(s) || visaNotice(s)) return true;
  if (supportNotice(s) || (s.includes("language") && languageChoice(s)) || inclusiveInvitation(s)) return true;
  if (information.test(s) || data.test(s)) return true;
  if (/^(?:CV|LETTER|application) (?:advice|support|guidance|help) is available(?: by (?:email|phone))?(?: from (?:our|the) (?:careers|recruitment|hr) team)?$/.test(s)) return true;
  if (/^(?:e-?mails?|messages?) for other purposes,? including application status (?:requests|queries|enquiries),? (?:will not|won't) (?:receive a response|be answered)$/.test(s)) return true;
  return false;
}
