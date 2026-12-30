// Two independent questions: what happens to the application, and
// does it include a letter? Accepting one example does not require it.
type Decision = "reject" | "restrict" | "allow";
type Presence = "with" | "without";
const results = {
  reject: { with: "refused", without: "required" },
  restrict: { with: "required", without: "refused" },
  allow: { with: undefined, without: "optional" },
} as const;
const organisation = /(?:our|the) (?:(?:hiring|recruitment|selection|interview|shortlisting) )?(?:team|panel|committee|manager|employer|organisation|company|programme|university|college|school|charity|council)/;
export const employer = new RegExp("^(?:we|" + organisation.source + ") ");
const byEmployer = new RegExp(" by " + organisation.source + "$");

const reject = /^(?:(?:(?:will )?(?:have|has) to |will )?(?:automatically )?(?:rejects?|ignores?|disregards?|declines?(?: to (?:accept|consider))?|discards?|disqualif(?:y|ies)|rules? out|refuses?(?: to accept)?|prohibits?|forbids?|bans?)|(?:DONOT|does not|doesn't|will not|won't|never|no longer|(?:is|are|will be) unable to|(?:will not|won't) be able to) (?:accept|consider|progress|process|shortlist|review|read|permit|allow|entertain|want)) /;
const rejected = / (?:(?:will be|is|are) (?:automatically )?(?:rejected|ignored|disregarded|declined|ruled out|discarded|disqualified|invalid|ineligible|incomplete|not complete|(?:deemed|considered|treated as|regarded as|classed as|marked as) incomplete|returned (?:unread|without (?:consideration|being considered)))|(?:DONOT be|won't be|will not be|(?:is|are) (?:not|never|no longer)|isn't|aren't) (?:accepted|considered|shortlisted|reviewed|read|permitted|allowed|entertained|processed|taken forward)|(?:DONOT|won't|will not) (?:qualify|(?:proceed|progress|go forward)(?: (?:to|for) (?:interview|shortlisting))?))$/;
const accept = /^(?:will |can )?(only )?(?:accepts?|considers?|shortlists?|welcomes?|progress(?:es)?) (only )?/;
const accepted = / (?:(?:will |can |may )?(only )?(?:still )?be |is |are )(only )?(?:accepted|considered|shortlisted|processed|entertained|permitted|allowed)$/;

function decision(s: string): { kind: Decision; object: string } | undefined {
  const active = s.replace(/^we'll /, "we will ").replace(employer, "");
  if (active !== s) {
    const verb = active.replace(/^(?:explicitly|expressly|strictly) /, "");
    if (reject.test(verb)) return { kind: "reject", object: verb.replace(reject, "") };
    const yes = accept.exec(active);
    if (yes) return { kind: yes[1] || yes[2] ? "restrict" : "allow", object: active.slice(yes[0].length) };
    const forward = /^(?:will )?take (your application|CV|you) forward (only (?:if|when) .+)$/.exec(active);
    if (forward) return { kind: "allow", object: forward[1] + " " + forward[2] };
    const idiom = /^(?:will )?(?:return (.+) unread|(?:count|treat|regard) (.+) as (?:incomplete|an incomplete application))$/.exec(active)
      ?? /^(?:DONOT|won't|will not) take (.+) forward$/.exec(active);
    if (idiom) return { kind: "reject", object: idiom[1] ?? idiom[2] };
  }
  // Only the employer can be the agent of a passive decision.
  s = s.replace(byEmployer, "");
  // A screening-stage decision on the application can require a letter.
  // Ignoring the letter at that stage alone says nothing about submission.
  if (party.test(s)) s = s.replace(/ (not be considered|ineligible) for (?:consideration|interview|shortlisting)$/, " $1");
  if (rejected.test(s)) return { kind: "reject", object: s.replace(rejected, "") };
  // A refusal to read something rules it out. A promise to read it
  // does not, by itself, give permission to submit it.
  const unread = /^no (LETTER|applications? .+) (?:will be|is|are) read$/.exec(s);
  if (unread) return { kind: "reject", object: unread[1] };
  const yes = accepted.exec(s);
  if (!yes) return;
  const subject = s.slice(0, yes.index);
  // "Only applications containing a letter" restricts admission.
  // "Applications containing a letter alone" restricts the contents.
  // Neither ordinary packet can contain the letter on its own.
  if (/ (?:CV|LETTER) alone$/.test(subject)) return;
  const only = yes[1] || yes[2] || /^only | alone$/.test(subject);
  if (subject.startsWith("no ") && !only) return { kind: "reject", object: subject.slice(3) };
  return { kind: only ? "restrict" : "allow", object: subject.replace(/^only | alone$/, "") };
}

export function rejectedObject(s: string) {
  const frame = decision(s);
  if (frame?.kind === "reject") return frame.object;
}

export const submitted = "(?:submitted|sent|provided|uploaded|attached|enclosed|included|supplied|added|received|forwarded)";
const passiveCondition = new RegExp("\\b(if|when|unless) (no )?LETTER (?:(?:is|are) )?((?:not|isn't|aren't) )?" + submitted + "(?= |$)");
const party = /^(?:(?:an?|any|every|each|all|your|the) )?(?:applications?|submissions?|CV|(?:those )?(?:applicants?|candidates?)|anyone|everyone|those|you)(?: |$)/;
const withLetter = /^(?:with|containing|including|includes?|contains?|comes? with|(?:is |are )?accompanied by|SEND) LETTER$/;
const withoutLetter = /^(?:without|with no|lacking|missing|lacks?|omits?|(?:does not|doesn't|DONOT) (?:SEND|contain)|(?:fails?|forgets?) to SEND|(?:is |are )?(?:not accompanied by|unaccompanied by)) LETTER$/;
function condition(s: string): Presence | undefined {
  const detail = s.replace(/^(?:that |which |who )?(?:submitted |received |sent |arriving |arrives? )?/, "")
    .replace(/^(SEND|includes?|(?:does not|DONOT) SEND|(?:fails?|forgets?) to SEND) LETTER (?:with|alongside) CV$/, "$1 LETTER");
  if (withLetter.test(detail)) return "with";
  if (withoutLetter.test(detail)) return "without";
  const clause = /^(?:if|when|unless) (.+)$/.exec(s);
  if (!clause) return;
  const positive = /^(?:(?:you|they) SEND LETTER(?: with CV)?|(?:(?:it|your application|CV) )?(?:is )?accompanied by LETTER|(?:it|your application) (?:comes with|includes|contains) LETTER)$/.test(clause[1]);
  const negative = /^(?:you (?:omit|leave out|DONOT SEND|fail to SEND) LETTER(?: with CV)?|(?:it|your application) (?:lacks|does not (?:SEND|contain)) LETTER)$/.test(clause[1]);
  if (!positive && !negative) return;
  const present = s.startsWith("unless ") ? negative : positive;
  return present ? "with" : "without";
}

function outcome(s: string) {
  // Bind a detached condition only to a bare subject. The condition itself
  // still has to match in full, including its actor and polarity.
  const text = s.replace(/^only (if .+) will we (accept|consider|shortlist|process) (your application|you|CV)$/, "we will $2 $3 only $1")
    .replace(passiveCondition, (all, when, no, not) => no && not ? all : when + (no || not ? " you omit LETTER" : " you SEND LETTER"))
    // Deferring the reading of a letter says nothing about sending it.
    .replace(/ (?:at this stage|until (?:the )?(?:second|next) stage)$/, stage => /\bread\b/.test(s) ? stage : "")
    .replace(/^(applications without LETTER .+) so (?:please )?SEND one(?: with CV)?$/, "$1");
  const cause = /^(?:(missing|omitting|leaving out|failure to SEND) |(?:including|submitting|attaching|enclosing|providing|sending|uploading) )?LETTER will (?:disqualify you(?: from this recruitment exercise)?|invalidate your application|(?:lead to|result in) (?:automatic )?(?:rejection|disqualification))$/.exec(text);
  if (cause) return results.reject[cause[1] ? "without" : "with"];
  const lead = /^((?:with(?:out)?|(?:if|unless|when)(?: [A-Za-z']+){0,7}) LETTER(?: with CV)?) (.+)$/.exec(text);
  const tail = / ((?:(?:only )?(?:if|when)|unless|with(?:out)?) .+)$/.exec(text);
  let frame = lead ? undefined : decision(text);
  if (!frame && (lead || tail)) {
    frame = decision(lead ? lead[2] : text.slice(0, tail?.index));
    if (!frame || /\bmay\b/.test(text) || !party.test(frame.object) || frame.object.replace(party, "")) return;
    frame.object += " " + (lead?.[1] ?? tail?.[1]);
  }
  if (!frame) return;
  const { kind, object } = frame;
  if (kind === "reject" && (/^LETTER(?: (?:sent )?(?:with|alongside) CV)?$/.test(object) || object === "applications containing anything other than CV")) return "refused";
  if (!party.test(object)) return;
  const rest = object.replace(party, "");
  if (kind === "allow" && /^(?:whether or not you SEND LETTER|with or without LETTER)$/.test(rest)) return "optional";
  const only = /^only (?:if|when) /.test(rest);
  if ((only && kind !== "allow") || (kind === "allow" && /^(?:if|when|unless) /.test(rest))) return;
  const detail = only ? rest.slice(5) : rest;
  // A restriction can require the pair. A rejection or exclusion of the
  // pair may disallow the CV itself and must not authorise either packet.
  if ((only || kind === "restrict") && /(?:CV and LETTER|LETTER and CV)$/.test(detail)) {
    if (condition(detail.replace(/(?:both )?(?:CV and LETTER|LETTER and CV)$/, "LETTER")) === "with") return "required";
    return;
  }
  const relation = condition(detail);
  if (relation) return results[only ? "restrict" : kind][relation];
}

export function applicationDecision(s: string) {
  const result = outcome(s);
  if (result || /\b(?:LETTER|STATEMENT|EMAIL)\b/.test(s) || s.match(/\bCV\b/g)?.length !== 1) return result;
  // A necessary CV is compatible with either packet. A waiver or ban
  // on the CV cannot be used to grant permission to submit it.
  if (outcome(s.replace("CV", "LETTER")) === "required") return "neutral";
}

// An answer inherits its question's predicate. Saying no to a requirement
// waives it. Saying no to a permission prohibits it.
const answers = {
  need:   { yes: "required", no: "optional" },
  want:   { yes: "required", no: "refused" },
  permit: { yes: "optional", no: "refused" },
  omit:   { yes: "optional", no: "required" },
} as const;
function question(s: string) {
  if (/^(?:(?:do (?:i|we|you) (?:need|require)|(?:do i (?:need|have) to|must i) SEND) LETTER|is LETTER (?:required|necessary))$/.test(s)) return "need";
  if (/^do (?:we|you) want LETTER$/.test(s)) return "want";
  if (/^(?:(?:do (?:we|you) accept|(?:can|may) i SEND) LETTER|is LETTER (?:permitted|allowed|accepted))$/.test(s)) return "permit";
  if (/^(?:can|may) i (?:apply without|omit|skip) LETTER$/.test(s)) return "omit";
}

export function letterStatus(s: string) {
  const answer = /^([^?]+)\? (yes|no)(?: (?:- )?(.+))?$/.exec(s);
  const ask = answer && question(answer[1].replace(/ for this (?:role|post|vacancy|job)$/, ""));
  if (answer && ask) {
    const rule = answers[ask][answer[2] === "yes" ? "yes" : "no"];
    const rest = answer[3];
    if (!rest || (rule === "optional" && /^(?:it(?:'s| is) optional|but you (?:can|may) SEND one)$/.test(rest))) return rule;
    if (/^we .+ one$/.test(rest) && applicationDecision(rest.replace(/ one$/, " LETTER")) === rule) return rule;
    return;
  }
  if (/^(?:DONOT (?:forget|omit|leave out) LETTER|LETTER (?:is|are) not optional|LETTER DONOT be omitted)$/.test(s)) return "required";
  if (/^(?:DONOT SEND CV|CV DONOT be (?:sent|submitted)|CV (?:will not|won't) be (?:accepted|considered)) (?:with no LETTER|without LETTER|unless you SEND LETTER)$/.test(s)) return "required";
  if (/^(?:your application|applications|this (?:post|vacancy|role|job)) (?:does not|DONOT) (?:require|need) LETTER$/.test(s)) return "optional";
  if (/^(?:you )?(?:may|can) SEND CV (?:with no|without) LETTER$/.test(s)) return "optional";
  if (/^(?:if you (?:have no|DONOT have) LETTER|(?:missing |no )LETTER\?) no problem$/.test(s)) return "optional";
  if (/^(?:LETTER (?:is|are) never required|LETTER (?:is |are )?optional (?:for everyone|but (?:strongly )?recommended))$/.test(s)) return "optional";
  if (/^(?:no LETTER (?:accepted|permitted|allowed|wanted)|we DONOT want LETTER|LETTER must never accompany CV)$/.test(s)) return "refused";
  if (/^(?:no LETTER|DONOT SEND LETTER) (?:- )?(?:(?:simply |just )?SEND (?:us )?CV|CV only)$/.test(s)) return "refused";
  if (/^ASK (?:(?:just|only) CV not LETTER|(?:CV with )?no LETTER)$/.test(s)) return "refused";
}
