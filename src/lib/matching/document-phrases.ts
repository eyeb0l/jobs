import { applicationDecision, employer, submitted } from "./letter-logic";

// Select the object only after identifying the speaker and predicate.
// A waiver of a pair leaves the status of each document uncertain.
// A ban on a CV, including a ban on both, can never authorise a packet.
const meaning = {
  request: { cv: "neutral", letter: "required", pair: "required", accompanying: "required", cvOnly: "refused", choice: "optional" },
  permit:  { cv: "neutral", letter: "optional", pair: undefined, accompanying: "optional", cvOnly: undefined, choice: "optional" },
  waive:   { cv: undefined, letter: "optional", pair: undefined, accompanying: "optional", cvOnly: undefined, choice: undefined },
  forbid:  { cv: undefined, letter: "refused", pair: undefined, accompanying: "refused", cvOnly: undefined, choice: undefined },
} as const;
type Force = keyof typeof meaning;
type Noun = keyof typeof meaning.request;
type Frame = [Force, RegExp];

const join = / (?:and|&|plus|\+|with|along with|together with|as well as|alongside|accompanied by|in addition to) /;
function noun(object: string): Noun | undefined {
  if (object === "CV") return "cv";
  if (object === "LETTER") return "letter";
  if (/^only (?:CV and LETTER|LETTER and CV)$/.test(object)) return "pair";
  if (/^LETTER (?:(?:along )?with|alongside|in addition to) CV$/.test(object)) return "accompanying";
  if (/^(?:(?:just|only) CV|CV (?:only|alone|(?:please )?(?:- )?and nothing (?:else|more)|(?:without|not|no|instead of|rather than|in place of) LETTER))$/.test(object)) return "cvOnly";
  if (/^CV (?:(?:with or without|(?:on its own|alone) or with) LETTER|(?:and|(?:along )?with) optional LETTER)$/.test(object)) return "choice";
  const [a, b, extra] = object.replace(/^both /, "").split(join, 3);
  if (extra === undefined && ((a === "CV" && b === "LETTER") || (a === "LETTER" && b === "CV"))) return "pair";
}

const active: Frame[] = [
  ["request", /^(?:ASK|let us have|put SEND) /],
  ["forbid", /^(?:DONOT SEND(?: us)?|omit|leave out|skip|refrain from (?:adding|attaching|uploading|including|submitting|enclosing|providing|sending)) /],
  ["waive", /^(?:(?:you |applicants |candidates )?(?:need not|needn't|(?:DONOT|won't|will not) (?:have|need) to)|(?:there(?: is|'s) )?no (?:need|obligation|requirement) to) (?:SEND|write) /],
  ["waive", /^there(?:'s| is) no (?:need|requirement) for /],
  ["permit", /^(?:(?:you )?(?:can|may)|(?:you(?:'re| are) (?:welcome|free)|feel free) to) (?:also )?SEND /],
  ["waive", /^(?:(?:you )?(?:can|may)|(?:you(?:'re| are) (?:welcome|free)|feel free) to) (?:also )?(?:omit|skip|leave out) /],
  ["waive", /^(?:(?:you )?(?:can |may )?(?:choose|decide) whether to|it(?:'s| is) up to you whether (?:you|to)) SEND /],
  ["waive", /^(?:you )?(?:can|may) choose to SEND /],
];
const hiring: Frame[] = [
  ["request", /^(?:(?:also|do|will) )?(?:requires?|needs?|requests?|expects?|wants?|asks? for) /],
  ["request", /^(?:(?:would|should) like(?: to (?:receive|see)| you to SEND)?|(?:needs?|wants?) to (?:receive|see)) /],
  ["waive", /^(?:DONOT|does not|doesn't|won't|will not|no longer) (?:require|need|expect|insist on) /],
  ["forbid", /^(?:DONOT|does not|doesn't) (?:wish|want) to (?:receive|see) /],
  ["forbid", /^(?:(?:have|has) stopped|(?:are|is) no longer) (?:accepting|considering|permitting) /],
  ["permit", /^leave it (?:up )?to you (?:to decide )?whether to SEND /],
  ["permit", /^(?:is|are|would be) (?:happy|pleased|delighted) to (?:receive|accept|read|consider) /],
];
const pairedSubmission = new RegExp("^(CV|LETTER) (must|should|needs? to|has to|have to|can|may) be " + submitted + " ((?:along |together )?with|alongside|without) (CV|LETTER)$");
const passive: Frame[] = [
  ["request", / (?:(?:is|are) (?:also |both )?)?(?:required|requested|necessary|needed|obligatory|a requirement|a condition of (?:being considered|entry(?: to this (?:competition|recruitment exercise|selection process))?)|not optional)$/],
  ["request", new RegExp(" (?:must|should|needs? to|has to|have to|is to|are to) (?:also )?be " + submitted + "$")],
  ["forbid", / (?:(?:is|are) )?(?:prohibited|forbidden|banned|not (?:accepted|permitted|allowed|wanted))$/],
  ["forbid", new RegExp(" (?:DONOT|(?:must|should) never|(?:is|are) not to) be " + submitted + "(?: with CV)?$")],
  ["forbid", / (?:must|should) be (?:omitted|left out)(?: (?:from|of) (?:(?:all )?applications(?: including internal applications)?|(?:your|the) application))?$/],
  ["waive", / (?:(?:(?:is|are) )?(?:not|never)|isn't|aren't) (?:required|necessary|needed|obligatory|a requirement)$/],
  ["waive", new RegExp(" (?:does not|doesn't|DONOT) (?:need|have) to be " + submitted + "$")],
  ["waive", / (?:may|can) be (?:omitted|left out)$/],
  ["waive", / (?:(?:is|are) )?(?:(?:fully|entirely|absolutely|purely|completely|strictly|totally|very) )?(?:optional|voluntary|up to you|at your (?:own )?discretion|your (?:decision|choice|call))$/],
  ["permit", / (?:(?:is|are) )?(?:very )?welcome$/],
  ["permit", new RegExp(" (?:may|can) be " + submitted + "$")],
];

function parse(s: string, frames: Frame[]) {
  for (const [force, predicate] of frames) {
    const object = s.replace(predicate, "");
    if (object === s) continue;
    const name = noun(object);
    if (name) return meaning[force][name];
  }
}

const consent = / (?:(?:if|should) you(?: (?:prefer|like|wish|want|choose|would like)|'d like)(?: to(?: SEND one)?)?|at your (?:own )?discretion|if you (?:feel|think) it would (?:help|be useful))$/;
const reassurance = / (?:but|though|although) (?:you (?:can|may)|you(?:'re| are) (?:free|welcome) to (?:SEND one|do so)|(?:we(?:'re| are)|the (?:hiring )?manager is) happy to read one|we(?:'ll| will) (?:read one if supplied|give (?:you|your application) the same consideration either way)|(?:(?:it|this)(?:'s| is) )?(?:not (?:required|necessary|obligatory)|optional|(?:entirely )?up to you(?: whether you SEND one)?))$/;
const regardless = / even if (?:you can|(?:the )?(?:website|(?:job )?site|(?:online )?system|form|board) (?:suggests adding a letter|offers you one|gives you the option|lets you SEND one)|you(?:'ve| have) applied(?: to us)? before)$/;
const explanation = / (?:so (?:that )?applications can be (?:assessed|reviewed) anonymously|(?:in|with|as part of) (?:an|the|this|your) (?:application|submission)|to (?:your application|applications)|at any stage)$/;
const noSubmission = new RegExp("^no LETTER (?:should|must|may|can|is to|are to) be " + submitted + "$");

function predicate(s: string) {
  if (/^LETTER (?:must|should|needs to|has to) accompany (?:(?:your|the|every|each) (?:application|submission)|all (?:applications|submissions))$/.test(s)) return "required";
  if (/^(?:LETTER (?:DONOT|(?:must|should) never) accompany (?:CV|(?:your|the) (?:application|submission))|CV (?:DONOT|(?:must|should) never) (?:be accompanied by|come with) LETTER)$/.test(s)) return "refused";
  if (/^(?:CV (?:must|should|needs to|has to) (?:be accompanied by|(?:come|go) with) LETTER|LETTER (?:is required and )?(?:must|should|needs to|has to) (?:accompany (?:all )?|(?:come|go) with )CV)$/.test(s)) return "required";
  if (/^(?:CV (?:may|can) be accompanied by LETTER|LETTER (?:may|can) accompany CV)$/.test(s)) return "optional";
  if (/^(?:if|should) you (?:wish|like|prefer|choose) (?:please )?SEND LETTER(?: with CV)?$/.test(s)) return "optional";
  if (/^(?:there(?:'s| is) no (?:option|facility) to SEND LETTER|LETTER (?:is|are) excluded from all applications)$/.test(s)) return "refused";
  if (/^leave LETTER out(?: of (?:your|the) (?:application|submission))?$/.test(s)) return "refused";
  if (/^there is no (?:facility|option|way) (?:for (?:submitting|attaching|uploading)|to SEND) LETTER and (?:you )?DONOT SEND one(?: separately)?$/.test(s)) return "refused";
  if (/^no LETTER(?: thanks| thank you)?$/.test(s) || noSubmission.test(s)) return "refused";
  if (/^(?:leave LETTER(?: section| box| field)?|LETTER (?:box|field|section) (?:should|must) be left) (?:blank|empty)$/.test(s)) return "refused";
  if (/^no LETTER (?:is |are )?(?:required|needed|necessary|obligatory)$/.test(s)) return "optional";
  if (/^(?:(?:you )?(?:may|can) (?:leave LETTER(?: box| field)? (?:blank|empty)|leave LETTER out)|LETTER (?:box|field|section) (?:can|may) be left (?:blank|empty)(?: or used as normal)?)$/.test(s)) return "optional";
  if (/^(?:whether (?:or not )?you SEND LETTER is|LETTER\? (?:that|it)'s) (?:entirely )?(?:up to you|your (?:call|choice|decision))$/.test(s)) return "optional";
  if (/^(?:omitting LETTER|leaving LETTER out) (?:won't|will not|doesn't|does not) affect (?:shortlisting|your (?:application|chances(?: of an? interview)?))$/.test(s)) return "optional";
  const pair = pairedSubmission.exec(s);
  if (pair && pair[1] !== pair[4]) {
    const permission = pair[2] === "may" || pair[2] === "can";
    if (pair[3] !== "without") return permission ? undefined : "required";
    // Reversing the two nouns would waive or preclude the CV.
    if (pair[1] === "CV") return permission ? "optional" : "refused";
  }
  if (/^with or without LETTER CV (?:will (?:get a fair hearing|be considered)|is (?:welcome|accepted))$/.test(s)) return "optional";
  const event = /^(?:including|submitting|sending|enclosing|attaching|providing|uploading) (LETTER(?: with CV)? .+)$/.exec(s);
  if (event) return parse(event[1], passive);
  const actor = s.replace(employer, "");
  if (actor !== s) return parse(actor, hiring);
  // A predicate on the whole pair cannot override an item marked optional.
  const direct = parse(s, active);
  if (direct || s.includes("optional LETTER")) return direct;
  return parse(s.replace(/^LETTER (?:box|field|section) (?=(?:is )?optional$)/, "LETTER "), passive);
}

export function documentPhrase(s: string) {
  // Both the advert and the form can state that a letter is optional.
  // Resolve the two complete predicates independently. A bare label,
  // a qualification, or any other outcome leaves the full text intact.
  if (s.length <= 240 && !s.includes("CV") && s.indexOf("LETTER") !== s.lastIndexOf("LETTER")) {
    for (const cut of s.matchAll(/ (?:and )?(?=you |no LETTER\b|LETTER\b)/g)) {
      if (predicate(s.slice(0, cut.index)) === "optional" &&
          predicate(s.slice(cut.index + cut[0].length)) === "optional") return "optional";
    }
  }
  // "Not required for everyone" can leave a requirement for some.
  if (/ (?:from|for) (?:every|each|all|everyone)\b/.test(s) && /\b(?:DONOT|not|never|doesn't|isn't|aren't|won't)\b/.test(s)) return;
  const text = s.replace(/^(CV|LETTER) (?:however|by contrast|on the other hand) (?=is |are )/, "$1 ")
    .replace(/^with CV (?=(?:you )?(?:may|can) SEND LETTER$)/, "")
    .replace(/\bCV (and|(?:along )?with) (?:at your (?:own )?discretion|if you (?:choose|wish|like|prefer)) LETTER\b/, "CV $1 optional LETTER")
    .replace(/^(?:in the interests? of (?:consistency|fairness)|for consistency) /, "")
    .replace(/^we'd /, "we would ").replace(/^we're /, "we are ")
    .replace(/^(?:you|applicants|candidates) are not required to (?=SEND )/, "need not ")
    .replace(/^(?:you|(?:all )?(?:applicants|candidates)) are (?:expected|requested) to (?=SEND )/, "")
    .replace(/^(?:(?:each|every) (?:applicant|candidate)|everyone) (?:must|should|is (?:asked|required|expected|requested) to|needs to|has to) /, "")
    .replace(/^(?:ensure|make sure)(?: that)? you (?=(?:DONOT )?SEND )/, "")
    .replace(/^(?:please )?(?:you )?(?:also )?SEND(?: us| in| over)? /, "ASK ")
    .replace(/ (sent|submitted|provided|supplied|attached|uploaded) (?:by all (?:applicants|candidates)|to us)$/, " $1")
    .replace(/ (?:for all (?:applicants|candidates)|from (?:everyone(?: who applies| applying)?|(?:each|every) (?:candidate|applicant)|all (?:applicants|candidates)))(?=$| in addition to )/, "");
  // These modifiers can only explain the same act. Never let a voluntary
  // tail turn an explicit prohibition into a permission, or vice versa.
  const universal = text.replace(/ (?:(?:with|for) (?:every|each) (?:application|submission)|for (?:each|every) (?:applicant|candidate)|for everyone)$/, "");
  if (universal !== text) {
    const result = predicate(universal);
    if (result === "required" || result === "neutral" || result === "optional" && /\boptional$/.test(universal)) return result;
  }
  if (/\bat your (?:own )?discretion$/.test(text) && predicate(text) === "optional") return "optional";
  const ban = text.replace(regardless, "").replace(explanation, "");
  if (ban !== text) return predicate(ban) === "refused" ? "refused" : undefined;
  const offer = text.replace(reassurance, "").replace(consent, "")
    .replace(/^(?:if|should) you (?:wish|like|want) /, "")
    .replace(/ for (?:this (?:role|post|position|job|vacancy)|these (?:roles|posts|positions|jobs|vacancies))$/, "");
  const result = predicate(offer);
  if (offer === text || result === "optional") return result;
}

// Two complete demands can be coordinated in either order. Resolve a
// shared employer only after an affirmative CV request. Never distribute
// a negative or a single predicate across two independent objects.
export function coordinated(s: string, normalise: (clause: string) => string) {
  if (!s.includes("LETTER")) return;
  // A form label describes the field. A direct employer instruction can
  // still require or prohibit the one named document.
  const board = /^LETTER (?:is|are) optional on (?:the|this) (?:form|(?:job )?board|site) but (.+)$/.exec(s);
  if (board && employer.test(board[1]) && /\bone\b/.test(board[1]) && !/\b(?:LETTER|CV)\b/.test(board[1])) {
    const clause = board[1].replace(/\bone\b/, "LETTER");
    return documentPhrase(clause) ?? applicationDecision(clause);
  }
  if (!s.includes("CV")) return;
  if (/^(?:CV is (?:required|necessary|needed|obligatory) but LETTER (?:is not|isn't)|LETTER (?:is not|isn't) (?:required|necessary|needed|obligatory) but CV is)$/.test(s)) return "optional";
  const same = /^(CV|LETTER) (?:is|are) (?:required|needed|necessary|requested|obligatory) as (?:is|are) (CV|LETTER)$/.exec(s);
  if (same && same[1] !== same[2]) return "required";
  const [first, second, more] = s.split(/ (?:and|but) /, 3);
  if (!second || more !== undefined) return;
  const [cv, letter] = first.includes("CV") ? [first, second] : [second, first];
  if (cv.includes("LETTER") || letter.includes("CV")) return;
  if (cv === second && cv === "SEND CV") return;
  const speaker = employer.exec(cv)?.[0];
  if (speaker) {
    if (parse(cv.slice(speaker.length), hiring) !== "neutral") return;
    if (cv === first) {
      const clause = normalise(speaker + letter);
      const shared = documentPhrase(clause) ?? applicationDecision(clause);
      if (shared) return shared;
    }
  } else if (!/^(?:ASK CV|(?:please |do )?SEND CV|CV (?:(?:is|are) )?(?:required|necessary|needed|obligatory|requested))$/.test(cv)) return;
  const part = letter.replace(/^(?:you )?(?:must|should) (?:also )?(?=SEND )/, "");
  return documentPhrase(part) ?? applicationDecision(part);
}
