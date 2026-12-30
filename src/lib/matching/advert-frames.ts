import { rejectedObject } from "./letter-logic";
import { isPlaceName } from "../places";

// The advert may run straight from title and location into instructions.
// Accept only whole fields, anchored by an occupation. An unrecognised
// field must not swallow an instruction before a familiar role name.
const role = /\b(?:assistant|administrator|adviser|advisor|analyst|architect|buyer|carer|clerk|consultant|coordinator|developer|director|driver|editor|engineer|executive|handler|instructor|leader|manager|nurse|officer|controller|operative|packer|receptionist|specialist|steward|supervisor|technician|tester|worker)$/;
const modifiers = /^(?:(?:senior|trainee|junior|lead|deputy|duty|shift|night|weekend|office|shop|relief|stock|dental|administrative|assistant|account|accounts|finance|data|software|project|support|service|reception|family|business|clerical|grants|bid|events|customs|learning|lift|customer|client|marketing|fundraising|sales|grounds|maintenance|architectural|warehouse|library|technical|operations|housing|production|retail|hr|it|forklift|care|security|regional|picker and) ){0,4}$/;
const directive = / (?:please |how to apply\b|applications? (?:requirements|documents|CV|we)|to be considered\b|for (?:the |this )?(?:first|initial) (?:stage|step)\b|(?:apply|submit|send|upload|attach) |(?:LETTER|CV) (?:is|are) |your (?:duties|role) |we (?:want|need) )/;
const contract = /^(?:(?:early|late|day|night|evening) shift|weekend work|permanent|temporary|(?:full|part)[ -]time|fixed term|hybrid|remote|\d+(?:\.\d+)? (?:hours|hrs)|£[\d,.]+(?: an? (?:hour|day|year))?)$/;
function location(field: string) {
  const place = field.replace(/ (?:docks|depot|city centre|or hybrid)$/, "");
  return isPlaceName(place) || isPlaceName(place.replace(/^(?:north|south|east|west|greater) /, ""));
}

function title(field: string) {
  const position = role.exec(field);
  return !!position && modifiers.test(field.slice(0, position.index));
}

export function afterHeading(sentence: string) {
  const listing = /^vacancy \d{1,9} \| role: ([a-z -]{2,64}) \| /.exec(sentence);
  if (listing && title(listing[1])) return sentence.slice(listing[0].length);
  const at = sentence.slice(0, 160).search(directive);
  if (at <= 0 || at > 120) return sentence;
  const header = sentence.slice(0, at).replace(/fixed term to cover (?:maternity|parental|sick) leave$/, "fixed term");
  if (title(header) && /^apply by \d/.test(sentence.slice(at + 1))) return sentence.slice(at + 1);
  const fields = header.split(/\s*(?:\||,(?!\d)| - )\s*/);
  if (fields.length < 2 || fields.length > 4) return sentence;
  // An adjoining town is sometimes part of the same field.
  const town = fields[0].lastIndexOf(" ");
  if (!fields.some(title) && town > 0 && title(fields[0].slice(0, town)) && location(fields[0].slice(town + 1))) {
    fields[0] = fields[0].slice(0, town);
  }
  if (fields.filter(title).length !== 1 || fields.filter(location).length > 1) return sentence;
  if (!fields.every(field => title(field) || contract.test(field) || location(field))) return sentence;
  return sentence.slice(at + 1);
}

// A named position can frame a request. It cannot license a recipient,
// condition, delivery route, or a different set of attachments.
function namesRole(words: string) {
  return title(words) || modifiers.test(words + " ") || /^(?:day|weekend|evening|summer|winter|workshop|warehouse|design)$/.test(words)
    || (location(words.split(" ")[0]) && modifiers.test(words.split(" ").slice(1).join(" ") + " "));
}

// The same noun phrase can modify the applicant, the application or
// the request itself. Only drop a complete, recognised vacancy name.
// A department that receives applications is still a delivery address.
const position = /^(?:applications?|applicants|candidates) (?:for|to) (?:our |the |this )?((?:[a-z-]+ ){1,6})(?=must |should |are |need to |have to )/;
const branch = /^(?:new )?(?:office|branch|depot|store) in ([a-z -]+)$|^([a-z -]+) (?:office|branch|depot|store)$/;
const introduction = /^(?:to apply |to be considered |to put yourself forward )?for (?:the|this|our) ((?:[a-z-]+ ){1,6}?)(?=please |SEND |apply |share |we need |we require )/;
const invitation = /^(?:are you )?interested in joining (?:our|the) ([a-z -]{1,54} team)\? /;
function vacancy(name: string, subject = false) {
  const occupation = name.replace(/^(?:role|post|position|job) of /, "");
  // "Applications for manager" names the job. "Send a CV for our
  // manager" might instead specify a recipient.
  if ((subject || occupation !== name) && title(occupation)) return true;
  const office = branch.exec(name);
  if (office && location(office[1] ?? office[2])) return true;
  const kind = / (?:post|job|position|vacancy|role|team|placement|traineeship|intake)$/.exec(name);
  return !!kind && (namesRole(name.slice(0, kind.index)) || location(name.slice(0, kind.index)));
}

// A request scoped to one position or to an initial conversation does
// not resolve a second, independent request elsewhere in the advert.
export function scopedRequest(s: string) {
  // Headings and introductory phrases are removed later when reading
  // the request. Check the original clause for scope at any offset.
  // "This post" refers to the current listing without naming a group.
  return /\b(?:applications?|applicants|candidates) (?:for|to) (?!this (?:job|role|post|position|vacancy)\b)/.test(s)
    || /\binterested in joining (?:our|the) [a-z -]{1,54} team\? /.test(s)
    || /\bfor (?:the|our|this) (?:[a-z-]+ ){0,5}(?:branch|office|depot|store|placement|traineeship|intake)\b/.test(s)
    || /(?:^| )for (?:our (?:next )?intake of|an? (?:confidential|informal) (?:chat|discussion)|(?:more|further) information|(?:(?:the|our|this) )?(?:post|role|job|position) of|all (?:[a-z-]+ ){1,4}(?:posts|roles|jobs|positions|vacancies)|(?:the|this|our) (?:[a-z-]+ ){1,5}(?:post|job|position|vacancy|role|team))\b/.test(s);
}

export function requestFrame(s: string) {
  const subject = position.exec(s);
  if (subject && vacancy(subject[1].trim(), true)) s = s.slice(0, s.indexOf(" ") + 1) + s.slice(subject[0].length);
  return s.replace(introduction, (all, name) => vacancy(name.trim()) ? "" : all)
    .replace(invitation, (all, name) => vacancy(name) ? "" : all)
    .replace(/^(?:for (?:now|(?:this|the) (?:first|initial) (?:step|stage)|a complete application)|to put yourself SEND|for (?:a |an )?(?:confidential|informal) (?:chat|discussion)(?: about (?:the|this) (?:role|post|job))?) /, "")
    .replace(/^applications? (?=we(?:'ll| will) need )/, "")
    .replace(/^(?:we're|we are) asking (?:everyone|all applicants|all candidates) to /, "")
    .replace(/^for our (?:next )?intake of [a-z-]+ (?:we're|we are) asking everyone to /, "");
}

export function requestTail(s: string) {
  return s.replace(/ for (?:(?:the|this|our) |(?=(?:post|job|position|role) of ))((?:[a-z-]+ ){0,5}[a-z-]+)$/,
    (all, name) => vacancy(name) ? "" : all)
    .replace(/ for all ((?:[a-z-]+ ){1,3})(?:roles|posts|vacancies|positions|jobs)$/, (all, title) => namesRole(title.trim()) ? "" : all)
    .replace(/ (?:to (?:your|the) (?:online )?application|in the usual way|for (?:more|further) information|before we can (?:consider|shortlist|interview) you|to progress your application)$/, "");
}

// A later stage must govern the action itself. A second demand or an
// unknown condition cannot inherit the first action's time qualifier.
const stage = /(?:^| )(?:(?:if|once|when) (?:you(?:'re| are) )?(?:appointed|shortlisted|successful|invited (?:back|(?:to|for) (?:an? )?interview|to meet the team)|you (?:progress|receive an? (?:conditional )?offer))|(?:at|during|before|ahead of|to|when attending) (?:your |the |an? )?(?:interview|induction|assessment centre)|(?:after|following) (?:an? )?(?:conditional )?offer|before (?:you start work|starting work|taking up (?:duty|the post)|(?:your|their) first (?:day|shift))|on (?:your|their) first (?:day|shift)(?: in post)?|at contract stage)$/;
const laterActor = /^(?:(?:shortlisted|successful) (?:applicants|candidates)|the person appointed|(?:candidates|applicants)(?: invited (?:for|to) (?:an? )?interview)?|(?:the|our) onboarding (?:portal|team)|you(?:'ll)?|we(?:'ll)?) /;
const selected = /^(?:only )?(?:applicants|candidates) (?:who (?:are offered (?:an? )?(?:post|role|job)|are shortlisted)|selected for (?:interview|the assessment centre)) /;
const instruction = /^(?:will |may |must |should )?(?:(?:be )?(?:asked|required) to |need to |ask you to |please )?(?:bring|show|present|complete|supply|provide|ask for|request|take up|check|discuss|verify|(?:be )?asked for) /;
const evidence = /^(?:your |an? |the |two )?(?:(?:detailed|original|satisfactory|employment|medical|health|work|personal|professional|qualification) ){0,3}(?:references?|referees?|referee contact details|certificates?|portfolio(?: of (?:your )?work)?|samples?|history form|questionnaire|right[- ]to[- ]work documents|(?:copy|image|scan) of your (?:licence|driving licence|diploma|(?:accessni |dbs |qualification )?certificate|passport)|(?:evidence|proof) of (?:identity|qualifications|registration|eligibility|(?:your |their )?(?:right to work|qualifications?|driving licence)))$/;
const attendance = /(?:at|during|to) (?:the |your |an? )?(?:(?:first|second|final|practical|technical) )?(?:interview(?: room)?|induction|assessment(?: day| centre)?)/;
const inPerson = new RegExp("^(?:you(?:'ll| will)? |(?:applicants|candidates)(?: invited (?:for|to) (?:an? )?interview)? )?(?:(?:will )?(?:need to|must|should|have to|be required to) |please )?(?:bring|show|present) (.+) " + attendance.source + "(?: if (?:invited|shortlisted))?$");
const exercise = new RegExp("^" + attendance.source + ",? (?:you(?:'ll| will)|(?:applicants|candidates) will) (?:complete|undertake|work through|take) (?:an? )?(?:(?:written|practical|supervised|short|timed) ){0,2}(?:exercise|writing exercise|scenario|test|task) without (?:outside (?:help|assistance)|assistance|(?:the use of |using )?ai)$");
const onAppointment = /^(?:(?:when|once) you (?:join|start work|take up (?:the |your )?(?:role|post))|(?:on|at) (?:induction|appointment|your first day)),? (?:you(?:'ll| will) (?:be (?:required|asked) to )?|please )/;
const inductionTask = /^(?:sign (?:an? |the |your )?(?:confidentiality (?:declaration|agreement)|employment contract)|(?:supply|provide|bring) (?:an? |two )?(?:photographs?|photos?) for (?:your|the) (?:id |staff )?(?:badge|pass))$/;

// The stage may precede a question, separate the verb from its object
// ("tell us at interview why ..."), or follow the complete question.
// Never infer a later deadline from an interview mentioned in the answer.
const meeting = /\b(?:(?:at|during|in) (?:the |your |an? )?(?:(?:first|second|final|selection|panel|technical) )?(?:interview|induction|assessment centre)|if (?:you are )?shortlisted|when we (?:meet|interview) you|when we invite you (?:to|for) (?:an? )?interview|once we(?:'ve| have) offered you (?:a|the) (?:post|job|role))\b/;
const question = /^(?:please |you (?:must|should|will be asked to) )?(?:tell us|let us know|give us|confirm|describe|outline|explain|address) /;
const topic = /^(?:(?:about )?your (?:previous |relevant )?experience(?: in (?:the )?(?:voluntary|public|private|community|care|finance|retail) sector)?|why you(?:'d| would) like to (?:work (?:here|with us|for us)|join (?:the |our )?(?:\w+ )?team)|(?:about )?(?:a time (?:when )?you|how you) (?:handled|resolved|dealt with) (?:a |an )?(?:customer |difficult )?(?:complaint|issue|problem|situation)|(?:each|every) (?:point|criterion) in (?:the |our )?person specification|which (?:of the (?:two|three) )?(?:branch(?:es)?|offices?|shift patterns?|locations?) you (?:would )?prefer|your earliest (?:possible )?start date|whether you have (?:any )?(?:holidays?|leave) booked)$/;
function laterQuestion(s: string) {
  const time = meeting.exec(s);
  if (!time) return false;
  const before = s.slice(0, time.index), after = s.slice(time.index + time[0].length);
  if (before && after && question.exec(before)?.[0] !== before) return false;
  const request = (before + after.replace(/^,? /, "")).trimEnd();
  const verb = question.exec(request);
  return !!verb && topic.test(request.slice(verb[0].length));
}

export function laterEvidence(s: string) {
  // Carrying a document to a meeting is distinct from sending it ahead.
  // Require an explicit action and a known object even with a clear date.
  const carrying = inPerson.exec(s);
  if (carrying) {
    const obj = carrying[1].replace(/^(?:(?:an? )?(?:hard |paper )?cop(?:y|ies) of )/, "");
    return /^(?:a (?:hard|paper) )?CV$/.test(obj) || evidence.test(obj) || evidence.test(carrying[1]);
  }
  if (exercise.test(s) || laterQuestion(s)) return true;
  // A future condition has to govern the whole request. Explicitly
  // sending an item ahead of the appointment is a separate action.
  const passive = /^(.+?) (?:must|should|will need to) be (?:brought|shown|presented) (?:to|at|during) (?:the |your |an? )?(?:interview|induction|assessment centre)$/.exec(s);
  if (passive && evidence.test(passive[1])) return true;
  // A request by the panel after it reads the application cannot be a
  // prerequisite for the application it has already received.
  const subsequent = /^(?:once|after|when) (?:we(?:'ve| have)|(?:our|the) (?:panel|team) has) (?:read|reviewed|received) (?:your application|CV),? we(?:'ll| will| may) ask you for /;
  if (subsequent.test(s)) return evidence.test(s.replace(subsequent, ""));
  if (onAppointment.test(s)) return s.replace(onAppointment, "").split(" and ").every(t => inductionTask.test(t));
  if (/^(?:the )?successful (?:applicant|candidate)s? (?:must|will (?:need to|be required to)) (?:give|show|provide) (?:hr|the hr team) (?:with )?(?:a copy of )?(?:their |a )?(?:professional |qualification |registration ){0,2}certificates? before (?:starting work|taking up the post)$/.test(s)) return true;
  if (/^(?:applicants|candidates) invited (?:back )?(?:for|to) (?:an? |the )?(?:first |second |final )?interview will receive (?:a |an )?(?:separate |additional )?form to complete$/.test(s)) return true;
  const clauses = s.split(", ");
  if (clauses.length > 2 || (clauses.length === 2 && stage.exec(clauses[0])?.index !== 0)) return false;
  const body = clauses.length === 2 ? clauses[1].replace(/ before you start$/, "") : clauses[0];
  const when = stage.exec(body);
  const during = when ? body.slice(0, when.index) : body;
  if (!when && clauses.length === 1 && !selected.test(body)) return false;
  const action = during.replace(selected, "").replace(laterActor, "");
  if (/^will (?:complete|take) an? supervised (?:writing exercise|test|assessment) without (?:using )?ai(?: on the day)?$/.test(action)) return true;
  if (/^will explain (?:how|why) you (?:handled|resolved|dealt with) (?:a |an )?(?:difficult )?(?:situation|problem|issue)$/.test(action)) return true;
  if (clauses.length === 2 && /^will ask you to upload /.test(action)) return evidence.test(action.slice("will ask you to upload ".length));
  if (/^we (?:will )?require /.test(during) && !/\b(?:before|ahead of|to) /.test(when?.[0] ?? "")) {
    const object = during.replace(/^we (?:will )?require /, "");
    return evidence.test(object) || /^(?:a |your |the )?(?:completed |signed )?consent (?:form|slip) for (?:an? )?(?:criminal record|background|accessni|dbs) check$/.test(object);
  }
  const verb = instruction.exec(action);
  return !!verb && evidence.test(action.slice(verb[0].length));
}

// A dependent clause can explain a specific, adjacent request. Never
// search the entire advert for something that would make the clause fit.
export type Referent = "cv" | "letter" | "pair" | "cvOnly" | "optionalLetter" | "refusedLetter";

// Screening or forwarding a CV alone need not constrain the applicant.
// Only settle the scope with an adjacent instruction addressed to them.
export function confirmedExclusion(s: string, next: string) {
  if (/^(?:for the (?:first|initial) (?:sift|stage) )?we (?:use|review|assess|screen) CV (?:only|alone)$/.test(s)) {
    return /^(?:please )?SEND (?:CV|yours)(?: here| HERE)? and leave LETTER (?:box|field) (?:empty|blank)$/.test(next);
  }
  if (/^(?:our|the) client (?:has asked|requests?) that we SEND CV without LETTER$/.test(s)) {
    return /^(?:please )?(?:leave (?:yours|it) out|omit (?:yours|it)) when (?:applying|you apply)$/.test(next);
  }
  return false;
}

export function reference(s: string, prior: Referent | undefined, next = "") {
  // A pronoun may reaffirm the previous decision only when the letter
  // was its sole object. A qualification or a fresh demand needs review.
  if (prior === "optionalLetter") {
    const waiver = /^(?:there(?:'s| is) no (?:need|obligation|requirement) to (?:do so|SEND one)|(?:it|doing so) is (?:entirely )?(?:optional|voluntary|up to you))\b/.exec(s);
    const offer = /^(?:we (?:do )?accept one|you (?:may|can) SEND one|one (?:can|may) be (?:attached|submitted|included|uploaded))(?: (?:to|with) CV)?(?: at your discretion| if you (?:wish|like|prefer))?\b/.exec(s);
    const act = waiver ?? offer;
    if (act) return act[0] === s ? "optional" : "unclear";
  }
  if (prior === "refusedLetter") {
    if (rejectedObject(s) === "one") return "refused";
    prior = "cvOnly";
  }
  if (prior === "pair" && /^both(?: documents)? (?:are )?(?:required|essential|mandatory|compulsory)$/.test(s)) return "required";
  if (prior === "pair" && /^(?:(?:click apply(?: now)? to |please )?SEND|we(?:'ll| will)? (?:need|require)) both(?: documents)?(?: to us| HERE| to (?:consider|progress) your application)?$/.test(s)) return "required";
  if (prior === "letter" && /^(?:please )?SEND (?:it|this|that letter) (?:with|alongside|when (?:sending|submitting|uploading)) CV$/.test(s)) return "required";
  if (prior === "cvOnly" && /^(?:please )?SEND (?:CV|yours)(?: here| HERE)? and leave LETTER (?:box|field) (?:empty|blank)$/.test(s)) return "refused";
  if (prior === "cvOnly" && /^(?:please )?DONOT SEND LETTER or (?:any )?other attachments$/.test(s)) return "refused";
  if (prior === "cvOnly" && /^(?:we (?:want|need) everyone to be considered on the same basis and |we )DONOT accept letters separately$/.test(s)) return "refused";
  if (prior !== "cv") return;
  // A restriction on this stage or this particular role needs a positive
  // CV request, not just a bare reference to a CV in the advert.
  if (/^(?:please )?DONOT SEND LETTER at this (?:stage|point)$/.test(s)) return "refused";
  if (/^no LETTER(?: please)?,? at the (?:client|employer|company)'s request$/.test(s)) return "refused";
  if (/^we (?:DONOT|will not) accept LETTER for (?:[a-z-]+ ){0,3}(?:roles|jobs|vacancies|positions|posts),? including this one$/.test(s)) return "refused";
  if (/^there(?:'s| is) (?:a )?(?:space|room|field|box)(?: on the (?:next )?(?:screen|page|form))? for LETTER$/.test(s) &&
      /^you (?:can|may) leave (?:that|it) (?:blank|empty)$/.test(next)) return "waiver";
  if (/^there(?:'s| is) an option to SEND a (?:short )?(?:video|portfolio) instead of LETTER$/.test(s) &&
      /^neither is (?:required|essential|mandatory)$/.test(next)) return "waiver";
  if (/^(?:you(?:'re| are) welcome|feel free) to SEND LETTER if there(?:'s| is) (?:anything|something) else you(?:'d| would) like us to know$/.test(s)) return "optional";
  if (/^if you (?:haven't got|DONOT have) one(?: to hand)?,? LETTER will do(?: just as well)?$/.test(s)) return "optional";
}

// Read each list item together with its own status. Flattening removes
// bullets and line breaks, so never infer an "and" or a missing label from
// adjacency alone. The opener must govern *all* the items.
const item = /^(CV|LETTER)(?: (required|optional|not permitted))?$/;
const deadlineCell = /^(?:closing date|deadline) (?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?) )?(?:noon|midday|midnight|\d{1,2}(?:[. ]\d\d)? ?(?:am|pm)|\d{1,2}[. ]\d\d)$/;

// In a two-row table each cell must supply its own instruction. A slash
// between unlabelled items could denote a choice. Never infer a requirement
// from titles or column order, or discard a third, unrecognised row.
function table(s: string) {
  s = s.replace(/^(?:your application|application (?:documents|requirements)) [|/] /, "");
  const rows = s.split(/ [|/] /);
  if (rows.length === 3 && deadlineCell.test(rows[2])) rows.pop();
  if (rows.length !== 2) return;
  if (s.includes(" / ") && rows.every(row => /^(?:ASK|(?:please )?SEND) /.test(row))) return;
  const cells = rows.map(row => row.replace(/^(?:(?:please )?SEND|ASK) (CV|LETTER)$/, "$1 required")
    .replace(/^leave LETTER (?:box|field) (?:blank|empty)$/, "LETTER not permitted")
    .replace(/^(CV|LETTER) (?:is|are) /, "$1 "));
  return cells.every(cell => item.exec(cell)?.[2]) ? cells.join(" ") : undefined;
}

export function documentList(s: string) {
  if (s.includes(" | ") || s.includes(" / ")) {
    const cells = table(s);
    if (!cells) return;
    s = cells;
  }
  const heading = /^(required at (?:the )?(?:application stage|submission)|documents to SEND|application (?:documents|requirements|checklist)|what to SEND|how to apply|applications|(?:to be considered )?ASK (?:both )?(?:of )?the following(?: documents)?(?: to your (?:online )?application)?) /;
  s = s.replace(/^(?:(?:information for applicants|apply today) )+/, "")
    .replace(/ (?:the process (?:two|three|\d+) interviews|equal opportunities information available on request|thank you for your interest)$/, "");
  const head = heading.exec(s);
  if (!head && !/^(?:CV|LETTER) (?:optional|required|not permitted) (?:CV|LETTER) (?:optional|required|not permitted)$/.test(s)) return;
  const label = head?.[1] ?? "";
  let body = s.slice(head?.[0].length ?? 0);
  if (/^(?:✓|✔) CV (?:✗|✘) no LETTER(?: please)?$/.test(body)) return "refused";
  if (label === "applications" && /^CV only (?:please )?DONOT SEND LETTER$/.test(body)) return "refused";
  // A tick or cross governs only its own item. Do not turn an unchecked
  // slot on a blank form into a ban without an explicit instruction.
  if (label === "application checklist" && /^(?:✓|✔) CV (?:✗|✘) LETTER (?:- )?(?:please )?DONOT SEND (?:one|it)(?: (?:✗|✘) (?:copies of )?(?:certificates|references))?$/.test(body)) return "refused";
  const numbered = /^1 (.+) 2 (.+)$/.exec(body);
  if (numbered && (label.includes("ASK") || label.startsWith("required at "))) body = numbered[1] + " " + numbered[2];
  const pair = body.split(/ (?:and )?(?=CV\b|LETTER\b)/);
  if (pair.length !== 2) return;
  const [first, second] = pair.map(part => item.exec(part));
  if (!first || !second || first[1] === second[1]) return;
  const [cv, letter] = first[1] === "CV" ? [first, second] : [second, first];
  if (cv[2] && cv[2] !== "required") return;
  if (label.includes("both") && (letter[2] === "optional" || letter[2] === "not permitted")) return "unclear";
  if (letter[2] === "optional") return "optional";
  if (letter[2] === "not permitted") return cv[2] === "required" ? "refused" : "unclear";
  if (letter[2] === "required" || numbered || label.includes("ASK") || label === "what to SEND" || label === "documents to SEND" || body.includes(" and ")) return "required";
}

// A headed list can end with an unfamiliar bare noun. Require a new
// clause, heading, location or employment term to end the instruction.
const number = /^(?:\(?[3-9](?:$|\)| - )|(?:third(?:ly)?|lastly|finally|in addition|plus)\b)/;
const employment = /^(?:an? |our |the )?(?:(?:permanent,?|temporary,?|generous|new|part[- ]time|full[- ]time|flexible|annual|paid|immediate|fixed|competitive|friendly|company|free|on[- ]site|birthday|working|full|shift|formal|workplace|attractive|supportive|family) ){0,4}(?:salary|hourly rate|full[- ]time|part[- ]time|leave|parking|pension(?: scheme)?|benefits(?: package)?|workplace|environment|team|role|hours|allowance|term|job|opportunity|training|induction|uniform|start)(?: provided| available| negotiable)?$/;
const period = /^(?:(?:one|two|three|four|five|\d+(?:\.\d+)?) (?:current )?(?:days?|hours?|shifts?|years?|vacancies|weeks?)\b|(?:day|night|evening|morning) shift|(?:mon|tues|wednes|thurs|fri|satur|sun)day to )/;
const heading = /^(?:(?:closing date|deadline|applications close|interviews (?:will|are|by|take)|work starts)\b|(?:starting )?salary [£\d]|(?:next steps|your (?:benefits|duties|role)|no agencies(?: please)?)$)/;
const complete = /^(?:we(?: |'ll)|you(?: |'ll)|there |it |they )|\b(?:will|would|can|may|is|are|includes|offers|starts|opens|closes) /;

export function continuesList(s: string) {
  if (number.test(s)) return true;
  if (/^(?:(?:(?:an? )?(?:excellent )?(?:potential|chance|opportunity|opportunities) for |career )progression|an extra day off (?:on|for) your birthday|(?:please )?get in touch if you have (?:any )?questions|(?:opportunities for )?(?:learning and )?development|(?:please )?contact us (?:with|for) (?:any )?(?:questions|queries|enquiries))$/.test(s)) return false;
  if (/^(?:your (?!benefits$|role$|duties$)|we (?:need|require|expect|request|ask for) )/.test(s)) return true;
  if (heading.test(s) || employment.test(s) || period.test(s)) return false;
  if (isPlaceName(s.replace(/ (?:office|city centre)$/, ""))) return false;
  if (/\b(?:required|needed|necessary|must|compulsory|mandatory|enclosed|supplied|requested)\b/.test(s)) return true;
  return !complete.test(s);
}
