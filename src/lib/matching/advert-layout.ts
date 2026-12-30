import { applicantInformation, employerProcessing } from "./advert-processing";
import { clientDuty, workDuties } from "./advert-duties";
import { afterActivity, workActivity } from "./advert-activities";
import { allowedHelp, helpCue } from "./advert-writing";
import { startsRequest } from "../../../extension/advert.js";
import { factualStatement, workingAlone } from "./advert-facts";
import { afterHeading, laterEvidence } from "./advert-frames";
import { evidenceDueNow } from "./application-tasks";
import { advertText, documentsIn, deadline, informational, otherConstraint, submissionVerbs } from "./advert-clauses";
import { instruction } from "./document-instructions";

// Lost paragraph breaks can turn a role description, an instruction and
// a footer into a single apparent condition. Look for a complete reading
// of *all* the words. Never cut at an arbitrary "please", bullet or capital.
const withdrawn = /^(?:(?:please )?(?:you )?DONOT (?:include|send|submit|upload|attach|provide)|we (?:DONOT|will not|won't|no longer) (?:accept|require|need|ask for)) (?:any )?(?:references|work samples|samples|portfolios?|(?:a )?photograph|copies of certificates)(?: or (?:copies of certificates|samples|references))?(?: with (?:the|your) application| at this stage| for this (?:post|job|vacancy|role))?$/;
const agency = /^(?:no (?:calls|enquiries|applications|CV) from (?:recruitment firms|agencies|recruiters)|no agency (?:calls|enquiries|CV))(?: please)?$/;
const closing = /^(?:we(?:'ll| will| may) close (?:this|the) (?:post|role|vacancy) early (?:if|once) we (?:fill|have filled) (?:all )?(?:the )?(?:interview slots|posts|places)|(?:the )?(?:post|role|vacancy) (?:may|will) close early)$/;
const waiver = /^(?:for this (?:round|stage),? )?(?:(?:you DONOT need to|there(?: is|'s) no need to|you needn't) (?:send|attach|include|upload|submit|provide|complete)|we (?:DONOT|won't|will not) (?:require|need|ask for)) /;
const extra = /^(?:(?:an?|any|your|the|two) )?(?:portfolio|photograph|(?:writing|work) samples?|(?:written |professional )?references|(?:copy|copies) of (?:your )?(?:(?:food hygiene|qualification|training) )?certificates?|(?:other|extra|additional) attachments?|(?:attached )?equal opportunities (?:monitoring )?form)(?: (?:at this (?:stage|point)|(?:with|in) (?:CV|(?:the|your) application)))?(?: when (?:you apply|applying)(?: with CV)?)?$/;
const contract = /^(?:this is |we offer |the (?:post|role|job|position) is )(?:an? )?(?:(?:full[- ]time|part[- ]time|permanent|temporary|fixed[- ]term|hybrid|flexible|remote|seasonal) ?){1,3}(?:post|position|job|contract|role|opportunity)?$/;
const requirement = /^(?:you (?:must|should|will need to) have |(?:a |an )?)(?:an? )?(?:current |valid |full |relevant |clean |uk ){0,3}(?:(?:driving )?licence|registration|qualification|diploma|degree|(?:the )?right to work(?: in the uk)?)(?: is (?:essential|required|desirable))?$/;
const experience = /^(?:(?:prior|previous|some|no) )?(?:experience|knowledge|understanding) (?:of|with|in) (?:(?:generative )?ai|artificial intelligence|software|machine learning|(?:import|customs|export) declarations|(?:online )?application forms|pdf editing)(?: (?:is )?(?:essential|desirable|preferred|required)(?: for this role)?)?$/;
const terms = /^(?:we (?:offer|pay) (?:a )?(?:competitive |good )?(?:salary|hourly rate|rates|pay|benefits)|(?:pay|salary) (?:is competitive|depends on experience)|(?:the )?(?:job|vacancy) (?:reference|code) (?:is )?[a-z]{1,6}[-/]?\d+|(?:the|our) (?:office|branch|reception) (?:is open|closes|opens) (?:on |early on )?(?:weekdays|weekends|monday|tuesday|wednesday|thursday|friday))$/;

// Each recognised fragment has to stand alone as a complete notice. A
// qualification or a later stage can have a wider scope when the break is
// missing, so keep those attached to any apparent ban.
export function jobFact(s: string) {
  return contract.test(s) || terms.test(s) || requirement.test(s) || experience.test(s);
}

export function noExtraWork(s: string) {
  // Declining to ask for a statement leaves a separate letter instruction
  // intact. An explicit ban could also cover that letter and needs review.
  return withdrawn.test(s) || /^no (?:(?:written|professional|personal) )?(?:references|work samples|certificates|portfolios) (?:are )?(?:required|needed|necessary)$/.test(s) ||
    (waiver.test(s) && extra.test(s.replace(waiver, ""))) ||
    /^we (?:DONOT|no longer) (?:ask for|need|require) STATEMENT(?: for this (?:post|job|role|vacancy))?$/.test(s);
}

function context(s: string) {
  if (agency.test(s) || closing.test(s) || noExtraWork(s) || jobFact(s) || factualStatement(s)) return true;
  if (/^(?:the )?(?:first |second )?interviews (?:will (?:take place|be held)|are scheduled) (?:in (?:early |mid[- ]?|late )?(?:january|february|march|april|may|june|july|august|september|october|november|december)|next (?:week|month))$/.test(s)) return true;
  if (/^closing date:? /.test(s)) {
    const date = s.replace(/^closing date:? /, " by ");
    if (date.replace(deadline, "") === "") return true;
  }
  return informational(s) || /^(?:you (?:can|may) use (?:generative )?ai|we (?:accept|welcome) applications from (?:all backgrounds|all sections of the community))$/.test(s);
}

const startRequest = / (?:please|kindly|CV|LETTER|no|how to apply|to apply|apply|application(?:s| documents| checklist)|you (?:can|may|must|should)|submit|send|upload|attach|include|provide|enclose|omit|we will not|DONOT)\b/g;
const startNotice = / (?:we|our|you|this|the|all|there|every|first interviews|second interviews|closing date|experience|no|at|after|if|before|when|during|a|an|permanent|part[- ]time|full[- ]time|salary|pay|applicants|candidates|staff|visitors|online|applications|telephone|sponsorship|ring|phone|contact|call|two|membership|drafting|proofreading|discuss|keep|choose|rank|ask|bring|available|in-store|late)\b/g;
// A leading condition can govern an adjacent refusal even when it
// looks like an independent statement. A future action by the employer
// or salary announcement after the instruction cannot change its scope.
const scope = /^(?:at interview|if|when|before|after|unless|invited|shortlisted|successful applicants|during)\b/;

// Check only when a recognised standalone job attribute borders
// another complete statement. No free-form tail is a job attribute.
const position = /(?:^| )(?:this is|we offer|the (?:post|role|job|position) is) (?:an? )?(?:permanent|temporary|seasonal|full[- ]time|part[- ]time|hybrid|remote|fixed[- ]term)(?: (?:post|position|job|contract|role|opportunity))?(?= |$)/;
export function foldedFact(s: string) {
  const found = position.exec(s);
  if (!found) return false;
  if (found.index > 0) return found.index + found[0].length === s.length && context(s.slice(0, found.index));
  return context(s.slice(found[0].length + 1));
}

export function foldedInstruction(sentence: string) {
  sentence = afterActivity(sentence);
  if (sentence.length > 600 || !/\b(?:CV|LETTER)\b/.test(sentence)) return sentence;
  const starts = [0], ends = [sentence.length];
  for (const hit of sentence.matchAll(startRequest)) {
    if (context(sentence.slice(0, hit.index))) starts.push(hit.index + 1);
  }
  for (const hit of sentence.matchAll(startNotice)) {
    const tail = sentence.slice(hit.index + 1);
    if (context(tail) || (/^closing date/.test(tail) && context(tail.replace(/ no .+$/, "")) && agency.test(tail.slice(tail.indexOf(" no ") + 1)))) ends.push(hit.index);
  }
  let result: string | undefined;
  for (const start of starts) {
    for (const end of ends) {
      if (start >= end || (start === 0 && end === sentence.length)) continue;
      const part = sentence.slice(start, end);
      if (!/\b(?:CV|LETTER)\b/.test(part)) continue;
      const { rule } = instruction(part, part.replace(submissionVerbs, "SEND"), part);
      if (rule === "unclear") continue;
      if (rule === "refused" && (scope.test(sentence.slice(0, start)) || scope.test(sentence.slice(end + 1))) && !part.startsWith("application checklist ")) continue;
      // Two bare headings cannot resolve an unlabelled list.
      if (/^what to (?:upload|send|attach|submit) (?:CV|LETTER) (?:CV|LETTER)$/.test(part) && sentence.startsWith(" closing date", end)) continue;
      if (result && part !== result) return sentence;
      result = part;
    }
  }
  return result ?? sentence;
}

// Keep offsets in the original text. Normalising accents, spaces or document
// names changes string lengths and would highlight the wrong words.
const boundary = /[!;！；]+|[.．](?=[\s•▪●]|$)|$/gu;
export function clauses(description: string) {
  const result: Clause[] = [];
  let start = 0;
  // A board can wrap either initial in C.V. or A.I. Mask the full stops
  // only while locating boundaries, preserving the original UTF-16 offsets.
  const masked = description.replace(/[ＡＣＶＩａｃｖｉ．]/g, c => c.normalize("NFKC"))
    .replace(/(?<!\.)\.{2,}(?=\s*(?:optional|required|mandatory|not permitted|prohibited)\b)/gi, match => " ".repeat(match.length))
    // Printed initials may include a soft hyphen or zero-width break
    // after the space. Ignore the same marks here as in advertText.
    .replace(/\b(?:c\.[\s•▪●\p{M}\u00ad\u200b-\u200d]*v|a\.[\s•▪●\p{M}\u00ad\u200b-\u200d]*i)\.?(?=s?\b|\W|$)/giu,
      match => match.replaceAll(".", " "));
  for (const end of masked.matchAll(boundary)) {
    const raw = advertText(description.slice(start, end.index));
    const after = end.index + end[0].length;
    if (raw) {
      const text = documentsIn(raw);
      const sentence = afterHeading(text);
      result.push({ start, end: after, source: raw, sentence, heading: text.slice(0, text.length - sentence.length) });
    }
    start = after;
  }
  return groupLists(result);
}

type Clause = { start: number; end: number; sentence: string; source: string; heading: string };
const letters = /[a-z]|i{2,3}|iv|vi{1,3}|ix/;
const label = new RegExp("(?:\\d{1,2}(?:\\.\\d{1,2}){0,2}|" + letters.source + ")");
const ordinal = new RegExp("^\\(?" + label.source + "\\)?$");
const condition = /(?:exceptions?|conditions|restrictions|(?:(?:but )?there(?: is|'s) )?(?:one|a) (?:condition|exception|restriction|caveat|rule))/;
const notice = "(?:(?:please )?note|important|" + condition.source + ")";
const bridge = new RegExp("^" + notice + "(?::(?: " + label.source + ")?)?$");
export const exceptionHeading = new RegExp("^" + condition.source + "(?::|$)");
const inlineHeading = new RegExp("^" + notice + ": ");
export const marker = new RegExp("^(?:[-*►✓]|[\\[(]?" + label.source + "(?:\\)|\\]| -|:|/)|\\d{1,2}(?:\\.\\d{1,2}){0,2}(?= (?:we|you|its|before|after|complete|a|for|this|internal|external|please)\\b)) ");

export function contextual(s?: string) {
  if (!s) return "";
  const text = s.replace(marker, "");
  return inlineHeading.test(text) ? text.replace(inlineHeading, "").replace(marker, "") : text;
}

// A numbered paragraph can start with a separate "2." and a heading.
// Look through them for vetoes only. Granting permission, resolving an
// optional field or consuming a list item still requires a direct match.
export function adjacent(parts: Clause[], index: number, step: -1 | 1) {
  let i = index + step;
  if (ordinal.test(parts[i]?.sentence ?? "") && parts[i + step]) i += step;
  if (bridge.test(parts[i]?.sentence ?? "")) {
    const heading = i;
    i += step;
    if (ordinal.test(parts[i]?.sentence ?? "")) i += step;
    if (!parts[i]) return heading;
  }
  return i;
}

// Keep the source of a restriction through consecutively numbered
// items. A gap, a fresh sentence or a restarted list ends its scope.
// An ordinal may be attached to the heading, its item or neither.
const detached = new RegExp("(?:^|(?::| -)? )(\\d{1,2}|" + letters.source + ")$");
const attached = new RegExp("(?:^|: )(?:[\\[(]?(\\d{1,2}|" + letters.source + ")[)\\]]|(\\d{1,2})) ");
const roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
function successor(token: string) {
  if (Number(token)) return String(Number(token) + 1);
  const at = roman.indexOf(token);
  return at < 0 ? String.fromCharCode(token.charCodeAt(0) + 1) : roman[at + 1] ?? "";
}

export function listHeads(parts: Clause[]) {
  const heads: { at: number; text: string; offset: number }[] = [];
  let at = -1, text = "", last = -1, next = "";
  for (let i = 0; i < parts.length; i++) {
    const prefix = attached.exec(parts[i].sentence);
    const line = prefix ? i : i - 1;
    const mark = prefix ?? (i ? detached.exec(parts[line].sentence) : null);
    if (!mark) continue;
    const token = mark[1] ?? mark[2];
    // In "1. Check the facts 2. Declare its use", the second
    // ordinal lives at the end of the first item.
    const prior = !prefix && !mark.index ? i - 2 : i - 1;
    if (token === "1" || token === "a" || token === "i") {
      const heading = parts[line].sentence.slice(0, mark.index);
      if (heading && !bridge.test(heading)) {
        at = line;
        text = heading;
      } else {
        at = adjacent(parts, line, -1);
        text = contextual(parts[at]?.sentence);
      }
    } else if (token !== next || last !== prior) {
      at = -1;
    }
    if (at < 0) continue;
    heads[i] = { at, text, offset: prefix ? prefix.index + prefix[0].length : 0 };
    last = i;
    next = successor(token);
  }
  return heads;
}

const numbered = /(?:^| )(?:the following(?: documents| to your (?:online )?application)?|required at (?:the )?(?:application stage|submission)):? 1$/;
const item = /^(?:CV|LETTER)(?: \((?:required|optional)\))?$/;

// Numbering may terminate a sentence ("1. CV. 2.") or run into the
// previous one ("1. CV 2."). Preserve the exact end of the last item,
// including any condition. Only the document grammar can approve the list.
function groupLists(input: Clause[]) {
  const out: Clause[] = [];
  for (let i = 0; i < input.length; i++) {
    const head = input[i], first = input[i + 1];
    if (first && numbered.test(head.sentence)) {
      const inline = first.sentence.endsWith(" 2");
      const second = i + (inline ? 2 : 3);
      const last = input[second];
      if (last && (inline || input[i + 2].sentence === "2") && item.test(first.sentence.replace(/ 2$/, ""))
          && /^(?:CV|LETTER)\b/.test(last.sentence)) {
        const parts = input.slice(i, second + 1);
        out.push({ start: head.start, end: last.end, heading: head.heading,
          sentence: parts.map(p => p.sentence).join(" "), source: parts.map(p => p.source).join(". ") });
        i = second;
        continue;
      }
    }
    out.push(head);
  }
  return out;
}

// A break can disappear between complete job facts. Restrict both sides
// to known actors and objects. A stage may belong on either side of the
// break ("Provide references • At interview we ..."), so never defer a
// request by borrowing its neighbour's time or place.
const subject = /(?:we|our|you|your|this|the|all|there|visitors|staff|employees|applicants|candidates|applications|training|experience|knowledge|salary|pay|an?|online|membership|sponsorship|telephone screening|every word|late (?:applications|submissions)|drafting|proofreading|writing|editing|in-store|available days|(?:full|part)[- ]time|work authori[sz]ation|one|two|three|four|managers?|directors?)\b/;
const startsFact = new RegExp("^" + subject.source);
const meeting = /(?:ask about|discuss|choose|rank) /;
const inPerson = /(?:(?:at|during) (?:the |your )?(?:interview|induction),? )?(?:please )?(?:bring|show|present) /;
const courtesy = /(?:please )?(?:keep|phone|ring|call|telephone|contact|arrange a visit) /;
const nextFact = new RegExp(",? (?:and )?(?=" + subject.source + "|" + meeting.source + "|" + inPerson.source + "|" + courtesy.source +
  "|if you |should you |please (?:contact|let) )", "g");
function fact(s: string) {
  if (applicantInformation(s)) return true;
  if (s.search(courtesy) === 0 || s.startsWith("if you ")) return factualStatement(s);
  return startsFact.test(s) &&
    (jobFact(s) || factualStatement(s) || employerProcessing(s) || workDuties(s) || workActivity(s) || clientDuty(s));
}

// If a duty has a complete subject and object, a direction straight
// after it can belong to the applicant. Only revisit the suffix for
// additional restrictions. Never shorten the text for a document decision.
const employee = /^(?:you(?:'ll| will| (?:must|should) be able to)|your (?:duties|role|day)|the (?:post holder|successful candidate)|(?:all )?(?:employees|staff)) /;
export function afterDuty(s: string) {
  if (s.length < 31 || s.length > 500 || !employee.test(s)) return;
  const limit = Math.min(140, s.length - 11);
  for (let i = s.indexOf(" ", 16); i !== -1 && i <= limit; i = s.indexOf(" ", i + 1)) {
    const tail = s.slice(i + 1);
    if (startsRequest(tail) && fact(s.slice(0, i)) && !fact(tail)) return tail;
  }
}

// Only a complete instruction with an unrelated object can be separated
// from a permission. "Please include a transcript [of the prompts]" and
// "You must declare it" still belong to the employer's writing policy.
const separateRequest = /(?:(?:please|you (?:must|should)) )?(?:(?:provide|give|supply|attach|include|upload|send) (?:your |two |three |an? )?(?:(?:professional |work |employment )?references?|referees?|portfolio|(?:earliest |preferred )?start date|availability|notice period|salary expectations|CV (?:as|in) (?:a )?(?:pdf|docx?)(?: format)?)|(?:state|declare|disclose) (?:any |your )?conflicts? of interest|e-?mail (?:your application|CV) to ADDRESS)/;
const requestEnd = new RegExp("(?:^|,? (?:and )?)(" + separateRequest.source + ")$");

// A board can run a permission into an unrelated job fact. The entire
// purpose of the permission and an independent subject and predicate
// must account for the words on either side. In particular "only",
// "at interview" or "if you disclose it" cannot be left over.
const permissionBreak = new RegExp(",? (?:and )?(?=" + subject.source + "|" + courtesy.source + "|ai |artificial intelligence )", "g");
function* noticeSplits(s: string) {
  let checked = 0;
  for (const cut of s.matchAll(permissionBreak)) {
    if (++checked > 16) break;
    yield [s.slice(0, cut.index), s.slice(cut.index + cut[0].length)] as const;
  }
}

function permission(s: string) {
  return allowedHelp(s) || /^you (?:can|may) use (?:generative )?ai$/.test(s);
}
// When a board joins a staffing requirement or a screening notice to
// another fact, check each speaker separately. A bare tool mention,
// an instruction about an applicant's own words or a partial clause
// cannot account for the rest of the sentence.
const screeningTool = /\b(?:ai|artificial intelligence)\b/;
function staffUse(s: string) {
  return workingAlone.test(s) || (screeningTool.test(s) && employerProcessing(s));
}
export function joinedStaffNotice(s: string) {
  if (s.length > 600 || !(screeningTool.test(s) || s.includes("work without assistance"))) return false;
  for (const [first, second] of noticeSplits(s)) {
    if ((staffUse(first) && fact(second)) || (staffUse(second) && fact(first))) return true;
  }
  return false;
}

export function draftingPermission(s: string) {
  if (s.length > 600 || !helpCue.test(s)) return;
  if (permission(s)) return { text: s };
  if (/\b(?:LETTER|STATEMENT|EMAIL|it|them|both|one)\b/.test(s)) return;
  const tail = requestEnd.exec(s);
  const task = tail && otherConstraint(tail[1], true, tail[1].replace(submissionVerbs, "SEND"));
  if (tail && task) s = s.slice(0, tail.index);
  for (const [first, second] of noticeSplits(s)) {
    if (permission(first) && (fact(second) || permission(second))) return { text: first, task };
    if (permission(second) && fact(first)) return { text: second, task };
  }
}

// A restriction might be separated from a permission by several unrelated
// paragraphs. Only release a folded permission if the rest of the advert
// consists of complete facts or straightforward document instructions.
export function independentOfDrafting(s: string) {
  return s.length <= 600 && (fact(s) ||
    /^(?:please )?(?:send|submit|upload|attach|include|provide) CV(?: only| and LETTER)?$/.test(s) ||
    requestEnd.exec(s)?.index === 0);
}

export function joinedFacts(s: string, source: string, following: string) {
  if (s.length > 600) return false;
  if (clientDuty(s)) return true;
  // An instruction to bring evidence must carry its own date and have
  // no earlier deadline. Never use a meeting to defer a neighbouring task.
  const atMeeting = (item: string) => item.search(meeting) === 0 && factualStatement(item) ||
    item.search(inPerson) === 0 && laterEvidence(item) && !evidenceDueNow(item, source, following);
  const starts = [0];
  let checked = 0;
  for (const marker of s.matchAll(nextFact)) {
    if (++checked > 16) return false;
    for (const start of starts) {
      const head = s.slice(start, marker.index);
      const next = marker.index + marker[0].length;
      const tail = s.slice(next);
      // A trailing date on the first action could belong to the next
      // one ("Choose your shift • At induction we verify your ID").
      if ((/^(?:at|during) /.test(head) || head.endsWith(" to interview")) &&
          atMeeting(head) && (fact(tail) || atMeeting(tail))) return true;
      if (!fact(head)) continue;
      if (fact(tail) || atMeeting(tail)) return true;
      starts.push(next);
      break;
    }
  }
  return false;
}
