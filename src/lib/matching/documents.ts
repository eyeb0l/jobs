import { excludesExtras, excludesOtherRoute, instruction, possibleLetter } from "./document-instructions";
import { applicationDecision } from "./letter-logic";
import { confirmedExclusion, continuesList, reference, scopedRequest, type Referent } from "./advert-frames";
import { adjacent, afterDuty, clauses, contextual, draftingPermission, exceptionHeading, foldedFact, foldedInstruction, independentOfDrafting, jobFact, joinedFacts, joinedStaffNotice, listHeads, marker, noExtraWork } from "./advert-layout";
import { workActivity } from "./advert-activities";
import { mentionsTool, stageNotice } from "./advert-writing";
import { workplaceTerms } from "./advert-vocabulary";
import { additionalRequest, keepsToolContext } from "../../../extension/advert.js";
import { applicationTask, refersBack, evidenceDueNow, repeatPreparation } from "./application-tasks";
import { taskLanguage, background, boardRoute, deadline, otherConstraint, informational, standardRoute, submissionVerbs, writingRule, continuesToolRule, type Constraint } from "./advert-clauses";

/** Both workers always attach a CV. Preserve a ban on letters separately
 * so the tracker cannot infer one even if a different rule stops the form. */
export type AdvertDocuments =
  | { requested: true; letterRefused: false; packets: "both" }
  | { requested: false; letterRefused: true; packets: "cv" }
  | { requested: false; letterRefused: false; packets: "either" }
  | { requested: boolean; letterRefused: boolean; packets: "review"; reason: Constraint | "conflict" | "assessment" | "incomplete" | "length" };

export type LetterField = "absent" | "optional" | "required";
const choices = {
  cv:     { absent: "cv",     optional: "cv",     required: "review" },
  both:   { absent: "review", optional: "both",   required: "both" },
  either: { absent: "cv",     optional: "cv",     required: "both" },
  review: { absent: "review", optional: "review", required: "review" },
} as const;

export function chooseDocuments({ packets }: AdvertDocuments, field: LetterField) {
  return choices[packets][field];
}

export function documentWarning(plan: AdvertDocuments) {
  if (plan.packets !== "review") return null;
  const request = plan.requested ? " Check the requested letter or statement against the original advert." : "";
  if (plan.reason === "incomplete") return "Incomplete advert." + request;
  if (plan.reason === "length") return "Assessment and drafting only see the start of this long advert." +
    (request || " Check the full text before applying.");
  if (plan.reason === "conflict") return "The advert gives conflicting cover letter instructions.";
  if (plan.reason === "delivery") return plan.requested
    ? "Check how to apply and whether you need to write a letter or statement."
    : "Check how and where the employer accepts applications.";
  if (plan.reason === "response" && !plan.requested) return "Check for a specific answer or declaration before applying.";
  if (plan.reason === "authorship") return "Check the employer’s rules on AI and outside help before drafting anything." + request;
  if (plan.reason === "format") return plan.requested
    ? "Check the letter or statement instructions and any length or format limits."
    : "Check the length or format the employer asks for.";
  if (plan.reason === "assessment") return "Check the original advert for a possible letter or statement request.";
  return plan.requested ? "Check the requested letter or statement against the advert before applying."
    : "Check the advert’s document instructions before applying.";
}

// Structured and visible pages can express the same list with bullets,
// line breaks or spaces. Discard only recognised job attributes at the
// start of a sentence. Keep any condition attached to its object.
const rolePrefix = /^(?:(?:requirements|benefits|about the role|pay (?:&|and) conditions|paid breaks|flexible working|overtime available|(?:full|paid|on-the-job) training|(?:part|full)[ -]time|(?:flexible|weekend|evening|shift) (?:hours|work|shifts)|\d+ hours(?: per week)?) )+/;

type Signal = ReturnType<typeof instruction>["rule"] | Constraint | "writing";
const namedDocument = /\b(?:CV|LETTER|STATEMENT|EMAIL)\b/;

// Check the scope before recording a refusal. Reversing it after the
// fact could also remove an unconditional ban from a different passage.
const group = /^(?:for the [a-z-]+ (?:role|job|post|position) only|(?:for )?(?:internal|external|agency|existing|returning|new|current|first[- ]time|temporary|permanent) (?:staff|employees|members of staff|applicants|candidates)(?: only)?|for (?:[a-z-]+ ){0,3}(?:trainees|apprentices|graduates|contractors|volunteers|staff|employees|applicants|candidates|students|interns) only)$/;
const competing = /\b(?:vacancies (?:for|in)|(?:we(?:'re| are) (?:hiring|looking for|recruiting)|our vacancies (?:include|are)) (?:an? (?:[a-z-]+ ){1,5}(?:and|or) an? [a-z-]+|(?:[a-z-]+ ){0,4}[a-z-]+s (?:and|or) (?:[a-z-]+ ){0,3}[a-z-]+s))\b/;
const enquiry = /\b(?:for (?:an? (?:confidential|informal) (?:chat|discussion)|(?:more|further) information))\b/;
const alternative = /\b(?:(?:but |and )?(?:never|not) both|either (?:one|document|item) (?:is|will be)|(?:cannot|DONOT|won't|will not) (?:accept|process|want|require) both|reject both|(?:choose|select|pick) (?:one|either)|(?:accept|SEND|allow|want) either)\b/;
function qualifiesPrevious(s = "") {
  // A complete decision beginning "Unless you include a letter we
  // cannot consider you" is an independent demand. It can conflict
  // with an earlier ban, but cannot take that ban out of the record.
  if (/^(?:unless|only if) .*\bLETTER\b/.test(s) &&
      applicationDecision(s.replace(submissionVerbs, "SEND").replace(/, /g, " ")) === "required") return false;
  // A condition may come before the cancellation. "If you already
  // work here, ignore this instruction" qualifies the preceding rule.
  if (/^(?:this|that|it) (?:(?:only )?applies|does not apply|doesn't apply) (?:only )?(?:if|when|where|unless)\b/.test(s)) return true;
  // "If you have a portfolio, attach it" supplies its own object. It
  // adds a task and leaves the preceding letter rule in force. Keep
  // "If you have one, attach it" and group exceptions ambiguous.
  if (/^if you have (?:an? |your )?(?:(?:current|valid|full|online|professional) )?(?:driving licen[cs]e|(?:linkedin )?profile|portfolio|website|work sample|certificate),? (?:please )?(?:include|attach|upload|send|submit) it$/.test(s)) return false;
  if (/^(?:if|when|unless|for|except|where)\b/.test(s) &&
      /\b(?:(?:leave|keep) (?:it|one|the box|the field) (?:out|empty|blank)|(?:omit|skip|include|attach|upload|send|submit) (?:it|one|both))\b/.test(s)) return true;
  if (/\b(?:ignore|disregard|set aside|waive|override) (?:it|this|that|(?:the )?(?:above|previous|preceding)(?: (?:rules?|instructions?|requests?|requirements?|restrictions?|guidance))?)\b/.test(s)) return true;
  if (/\b(?:this|that|it|the above)(?: (?:rule|instruction|request|requirement|restriction))? (?:does not apply|doesn't apply|is (?:waived|withdrawn)|can be (?:ignored|disregarded))\b/.test(s)) return true;
  if (/\b(?:omit|skip|leave out|DONOT (?:send|include|attach|upload|supply)|(?:will not|won't|DONOT) accept) (?:the (?:former|latter|first|second)|both|either|item [1-9])\b/.test(s)) return true;
  if (/\bleave (?:the (?:former|latter|first|second)|both|either|item [1-9]) out\b/.test(s)) return true;
  if (/^(?:internal|external|existing|returning|new|current) (?:staff|employees|applicants|candidates) (?:DONOT|must|should|need not|may not) (?:leave|omit|skip|keep|SEND|supply|include|attach|upload|send|submit) (?:it|one|that|this|the)\b/.test(s)) return true;
  if (group.test(s) || /^(?:only )?(?:internal|external|existing|returning|new|current) (?:staff|employees|applicants|candidates) (?:DONOT|must|should|need not|may not|are exempt|do|do not)(?: do so)?$/.test(s)) return true;
  if (/^(?:this|the|that) (?:field|box) (?:must|should|has to) (?:be (?:left )?|remain |stay )?(?:empty|blank)$/.test(s)) return true;
  if (/^(?:please )?(?:(?:leave|keep) (?:it|the (?:field|box)|that (?:field|box)) (?:empty|blank)|omit (?:it|one)|leave (?:it|one) out)\b/.test(s)) return true;
  if (/\b(?:with(?:out)?|containing|including|missing|lacking) (?:one|it)\b/.test(s) &&
    /\b(?:discarded|ignored|refused|rejected|excluded|declined|screened out|ineligible|disqualified|not be (?:considered|accepted))\b/.test(s)) return true;
  if (/^(?:the )?(?:former|latter|first|second|item \d{1,2}|both|one|it|these|those)(?: (?:documents?|items?|attachments?))? (?:only|except|unless|if|when|for|not for)\b/.test(s)) return true;
  if (/^(?:except|unless|only (?:if|when|where|for)|not (?:for|if|when|applicable)|other than|apart from)\b/.test(s)) return true;
  if (/^(?:the above|this|that|these|both) (?:exclude|excludes|except|other than|only for|are only for|is limited to)\b/.test(s)) return true;
  // A benefit "available to everyone" may follow a narrower rule.
  // Only a universal subject of the rule itself settles the scope.
  const rule = /^(?:this|that|the) (?:rule|instruction|condition|requirement|restriction|option|concession|waiver|exemption) /.exec(s);
  if (rule && /\b(?:only|alone|reserved|excludes?|waived|is for|limited|applies|restricted|does not)\b/.test(s) &&
      !/^(?:applies to|is for) (?:everyone|all (?:applicants|candidates))$/.test(s.slice(rule[0].length))) return true;
  if (/^(?:(?:this|the above|it) (?:(?:only )?applies (?:only )?to|does not apply to|is (?:only )?for) (?!everyone$|all (?:applicants|candidates)$)|(?:this|that) is not the case|disregard (?:this|that) instruction)/.test(s)) return true;
  if (/^(?:DONOT (?:send|attach|include|upload|submit) (?:unless|if)|unrequested ones are rejected)\b/.test(s)) return true;
  return /^(?:[a-z'-]+ ){1,6}(?:(?:are|is) exempt|need not (?:apply|do so)|are (?:excluded|excepted)|will be (?:turned down|rejected) for omitting it)\b/.test(s);
}

// A page of jobs can repeat the same agency or employer boilerplate.
// Cache only context-free work. Whether the advert names a document
// affects follow-up requests, so it must also distinguish two readings.
type Batch = Map<string, ReturnType<typeof localSignals>>;
function localSignals(sentence: string, named: boolean, hasDocument: boolean) {
  const action = workplaceTerms(sentence.replace(submissionVerbs, "SEND"));
  const scan = named ? sentence : taskLanguage(sentence);
  const instructions = scan === sentence ? action : workplaceTerms(scan.replace(submissionVerbs, "SEND"));
  const writing = writingRule(action);
  const request = applicationTask(scan);
  const other = otherConstraint(scan, hasDocument, instructions);
  // Keep the more precise document, route and writing rules. An open
  // request for an answer can also appear without any named document.
  if (named || writing || request || other) return { action, writing, request, other };
  const tail = afterDuty(sentence);
  const follow = tail && (applicationTask(tail) ?? additionalRequest(tail) ??
    otherConstraint(tail, hasDocument, tail.replace(submissionVerbs, "SEND")));
  return { action, writing, request, other: follow || additionalRequest(scan) };
}

function signalsFor(sentence: string, named: boolean, hasDocument: boolean, batch?: Batch) {
  if (!batch || named || sentence.length > 512) return localSignals(sentence, named, hasDocument);
  const key = (hasDocument ? "1" : "0") + sentence;
  const hit = batch.get(key);
  if (hit) return hit;
  const result = localSignals(sentence, named, hasDocument);
  if (batch.size < 2048) batch.set(key, result);
  return result;
}

// Preserve the first source of each signal. A later positive instruction
// cannot cancel an earlier restriction, or turn a hint into permission.
function parse(description: string, batch?: Batch) {
  const parts = clauses(description);
  const heads = listHeads(parts);
  const hasDocument = parts.some(part => namedDocument.test(part.sentence));
  const firstHeading = parts.findIndex(p => p.heading && namedDocument.test(p.sentence));
  const otherHeading = firstHeading < 0 ? -1 : parts.findIndex(p =>
    p.heading && p.heading !== parts[firstHeading].heading && namedDocument.test(p.sentence));
  const multiple = parts.findIndex(p => competing.test(p.sentence) || /\b(?:two|multiple|several|both|different|(?:day|morning|evening|weekend) and (?:night|evening|weekend|day)|\d+) (?:vacancies|roles|positions|posts|jobs|shifts)\b/.test(p.sentence));
  const applyAt = parts.some(p => enquiry.test(p.sentence))
    ? parts.findIndex(p => standardRoute(p.sentence.replace(submissionVerbs, "SEND"))) : -1;
  const directives = parts.flatMap(({ sentence }, i) => namedDocument.test(sentence) && (scopedRequest(sentence) ||
    /\bCV\b/.test(sentence) && /\b(?:send|attach|submit|upload|apply|provide|need|require[ds]?|mandatory|accept|only)\b/.test(sentence)) ? [i] : []);
  const separateUpload = parts.find(({ sentence }) =>
    /^(?:(?:please |you (?:must|should) )?(?:send|submit|attach|upload) LETTER|LETTER (?:must|should) be (?:sent|submitted|attached|uploaded)) (?:separately|as a separate (?:file|attachment|document|pdf))$/.test(sentence));
  const rules = new Map<Signal, number[]>();
  let overridesAssessment = false;
  let unclassifiedLetter = false;
  let referent: Referent | undefined;
  let inRequiredList = false;
  let confirmedAt = -1;
  let trailingGroup = -1;
  let toolContext: { index: number; text: string } | undefined;
  let foldedAt = -1;
  for (const [index, part] of parts.entries()) {
    const previousObject = referent;
    referent = undefined;
    const named = namedDocument.test(part.sentence);
    const sentence = named ? foldedInstruction(part.sentence.replace(rolePrefix, "")) : part.sentence;
    const prior = parts[index - 1]?.sentence;
    const next = parts[index + 1]?.sentence;
    const before = adjacent(parts, index, -1), after = adjacent(parts, index, 1);
    const source = contextual(parts[before]?.sentence), following = contextual(parts[after]?.sentence);
    const parent = heads[index];
    const statement = sentence.replace(marker, "");
    const itemText = parent?.offset ? part.sentence.slice(parent.offset) : contextual(sentence);
    // A deadline can turn later evidence into an immediate task. Record
    // that exception even when this sentence is otherwise just a notice.
    const due = evidenceDueNow(itemText, source, following);
    if (due && !rules.has("unclear")) rules.set("unclear", [index, due < 0 ? before : after]);
    if (parent && !rules.has("unclear") && evidenceDueNow(itemText, parent.text)) rules.set("unclear", [index, parent.at]);
    if (!rules.has("format") && repeatPreparation(itemText, source)) rules.set("format", [index, before]);
    const groupAt = parent && group.test(parent.text) ? parent.at : group.test(source) ? before : -1;
    const heading = groupAt >= 0 && groupAt !== trailingGroup;
    const exception = heading || ((named || !!previousObject) && (qualifiesPrevious(following) || exceptionHeading.test(next ?? "")));
    const previousTool = toolContext;
    const grant = draftingPermission(statement);
    const folded = !!grant && grant.text !== statement && !parent && !inRequiredList && !heading;
    // Even an incidental mention can supply the object of "do not use
    // it". A separate fact about pay or hours need not sever that link.
    if (grant || mentionsTool(statement)) toolContext = { index, text: grant?.text ?? statement };
    else if (toolContext && !keepsToolContext(statement) && !independentOfDrafting(statement) && !exceptionHeading.test(statement)) toolContext = undefined;
    if (folded && foldedAt < 0) foldedAt = index;
    if (folded && grant.task && !rules.has(grant.task)) rules.set(grant.task, [index]);
    let ignored: boolean | undefined;
    const isNotice = (): boolean => ignored ??= !sentence || jobFact(sentence) || (!named && foldedFact(sentence))
      || ((informational(inRequiredList ? sentence : statement, prior) || workActivity(sentence, prior)) && !(exception && /\b(?:STATEMENT|LETTER)\b/.test(sentence)))
      || (!exception && noExtraWork(sentence))
      || folded
      || (sentence.includes("ai") && stageNotice(sentence, prior ?? "", parts[index - 2]?.sentence ?? ""));
    // Ordinary sentences have no effect unless they supply a signal.
    // Resolve notice scope before changing a list, reference or instruction.
    const signals = signalsFor(sentence, named, hasDocument, batch);
    const { action } = signals;
    const startsList = /(?:^|to be considered,? )(?:please |you (?:must|should) )?(?:SEND|we require) the following(?: documents| to your (?:online )?application)?:? 1$/.test(action);
    if ((named || previousObject || inRequiredList || startsList) && isNotice()) continue;
    const record = (signal: Signal | undefined, ...related: number[]) => {
      if (signal && !rules.has(signal) && !isNotice()) rules.set(signal, [index, ...related]);
      // A heading can raise the first warning by itself. Include the
      // actual restriction when a later item supplies it.
      else if (signal === "authorship" && related.length && !isNotice()) {
        const prior = rules.get(signal);
        if (prior?.length === 1 && related.includes(prior[0])) prior.push(index);
      }
    };
    if (hasDocument && alternative.test(action) && !named &&
        !/\b(?:one|either) (?:of (?:the |our )?)?(?:shifts?|days?|locations?|sites?|vacancies|roles?|offices?|hours|interviews?)\b/.test(action)) record("unclear");
    // An authorship restriction also controls bulk drafting. Evaluate it
    // independently of the document and route recognised in this clause.
    const standalone = !named && !parent && !inRequiredList;
    if (previousTool && continuesToolRule(contextual(action), previousTool.text)) record("authorship", previousTool.index);
    else if (source && continuesToolRule(contextual(action), source)) record("authorship", before);
    else if (parent && continuesToolRule(itemText.replace(submissionVerbs, "SEND"), parent.text)) record("authorship", parent.at);
    else if (signals.writing && !(standalone && !heading && joinedStaffNotice(sentence))) record(signals.writing);
    if (source && refersBack(itemText, source)) record("response", before);
    // Only reconsider standalone task signals. The author, document,
    // numbered list and cross-sentence checks use the complete passage.
    let ordinary: boolean | undefined;
    const task = (result?: Constraint) => {
      if (!result || result === "authorship" || !standalone || rules.has(result) || isNotice()) return result;
      ordinary ??= joinedFacts(sentence, source, following) && !alternative.test(source) && !alternative.test(following);
      return ordinary ? undefined : result;
    };
    record(task(signals.request));
    // A written answer may be the statement itself. A simple screening
    // question still only triggers the narrower response warning.
    if (/(?:^|\? )(?:please )?write your (?:answer|response) (?:yourself|in your own words)\b/.test(action)) {
      record("writing");
      record("response");
    }
    // If a list has an unrecognised item, retain its writing prompt
    // even when a number splits the list over several clauses.
    if (inRequiredList && /^(?:CV|LETTER|STATEMENT|EMAIL|[2-9])\b/.test(action)) {
      if (/^(?:LETTER|STATEMENT|EMAIL)(?: [2-9])?$/.test(action)) record("writing");
      inRequiredList = /(?:^| )[2-9]$/.test(action) || /^[2-9]$/.test(parts[index + 1]?.sentence ?? "");
    } else {
      inRequiredList = startsList;
      if (inRequiredList) record("unclear");
    }
    if (/\b(?:CV|applications)\b/.test(action) && excludesOtherRoute(action)) continue;
    const separateHeading = !!part.heading && otherHeading >= 0;
    const otherPurpose = applyAt >= 0 && applyAt !== index && enquiry.test(part.sentence);
    const differentRole = separateHeading || otherPurpose || (multiple >= 0 || directives.length > 1) && scopedRequest(part.sentence);
    const scoped = exception || differentRole;
    if (index === confirmedAt) continue;
    if (named && !scoped && next && confirmedExclusion(action, boardRoute(next.replace(submissionVerbs, "SEND"))) &&
        !qualifiesPrevious(contextual(parts[adjacent(parts, index + 1, 1)]?.sentence))) {
      record("refused", index + 1);
      confirmedAt = index + 1;
      continue;
    }
    if (excludesExtras(action)) {
      record(!scoped && (previousObject === "cv" || previousObject === "cvOnly") ? "refused" : "unclear");
      continue;
    }
    const linked = previousObject && reference(boardRoute(action.replace(deadline, "")), previousObject, next);
    if (linked && (scoped || linked === "unclear")) {
      record("unclear", ...(heading ? [groupAt] : exception ? [after] : []));
    } else if (linked) {
      // A waiver may take the form of a fact followed by permission to
      // leave a box empty. Its scope ends after that permission.
      if (linked === "waiver") {
        const qualifier = adjacent(parts, index + 1, 1);
        if (qualifiesPrevious(contextual(parts[qualifier]?.sentence))) record("unclear", index + 1, qualifier);
        else record("optional", index + 1);
      } else record(linked);
      overridesAssessment = true;
      continue;
    }
    if (action.includes("both") && /^(?:click apply(?: now)? to |please )?SEND both(?: documents)?(?: to us| HERE)?$/.test(boardRoute(action))) {
      if (prior?.includes("LETTER")) record("writing");
      record("unclear");
      continue;
    }
    // A pronoun can carry a writing request across a sentence boundary.
    // It is a prompt to read the instruction, never permission to attach.
    if (/^(?:otherwise,? |please |(?:(?:(?:external|new|other) )?(?:applicants|candidates)|others|everyone else) (?:must|should|are (?:required|asked) to) )SEND (?:one|that (?:letter|statement)(?: (?:together )?with CV)?)(?: for the [\w-]+ (?:role|post|scheme))?$/.test(action)) {
      const previous = hasDocument && prior && !namedDocument.test(prior) && qualifiesPrevious(prior) ? parts[index - 2]?.sentence : prior;
      if (previous && /\b(?:LETTER|STATEMENT)\b/.test(previous)) {
        record("writing");
        record("unclear");
        continue;
      }
    }
    if (hasDocument && /^(?:you )?DONOT need to SEND one$/.test(action)) {
      record("optional");
      continue;
    }
    // A background mention explains the document, not every other action
    // on the same line. Still check for delivery, anonymity and extra tasks.
    if (namedDocument.test(sentence) && !background(sentence)) {
      const { rule, writing, suggested, refused, list } = instruction(sentence, action, part.source);
      // A trailing "For staff only." can limit a complete rule. Once
      // applied it cannot also cancel an independent instruction after
      // it. The qualified rule still stops every automatic packet.
      if (!heading && following && group.test(following) && following.startsWith("for ") && following.endsWith(" only")
          && (rule === "required" || rule === "optional" || rule === "refused")) trailingGroup = after;
      if (list && next && continuesList(next) && !standardRoute(next.replace(submissionVerbs, "SEND")) && !informational(next, sentence)) record("unclear", index + 1);
      if (!scoped) {
        if (rule === "neutral" && !writing) referent = "cv";
        if (rule === "required") referent = sentence.includes("CV") ? "pair" : "letter";
        const justLetter = sentence.includes("LETTER") && !/\b(?:CV|STATEMENT|EMAIL)\b/.test(sentence);
        if (rule === "optional" && justLetter) referent = "optionalLetter";
        if (rule === "refused") referent = justLetter ? "refusedLetter" : "cvOnly";
      }
      // A heading can run into a CV-only instruction. A condition or
      // addressee can leave a genuine request for other applicants.
      overridesAssessment ||= writing || (
        parts.length === 1 && /^(?:location|job title): [a-z -]+ please SEND CV (?:only|alone)$/.test(action)
        && !/\b(?:if|unless|for|internal|external|current|existing|returning|staff|applicants?|candidates?)\b/.test(action)
      );
      if (suggested || part === separateUpload || (scoped && rule === "required")) record("writing");
      // A separate upload explains a restriction inside the CV. A ban
      // on the whole application still takes precedence.
      if (!scoped && refused && !(separateUpload && sentence === "CV DONOT include LETTER")) record("refused");
      if (separateHeading) record("unclear", index === firstHeading ? otherHeading : firstHeading);
      else if (differentRole) record("unclear", otherPurpose ? applyAt : directives.find(i => i !== index) ?? multiple);
      else if (exception) record("unclear", heading ? groupAt : after);
      else record(rule);
      if (rule !== "unclear") continue;
    }
    const constraint = task(signals.other);
    if (constraint && !isNotice() && possibleLetter(action)) unclassifiedLetter = true;
    record(constraint);
  }
  if (foldedAt >= 0 && !rules.has("authorship") &&
      parts.some((part, i) => i !== foldedAt && !independentOfDrafting(part.sentence))) {
    rules.set("authorship", [foldedAt]);
  }
  return { rules, overridesAssessment: overridesAssessment && !unclassifiedLetter, parts };
}

// Standalone checks can request a policy and then its source passages.
// Reuse only the analysis. Assessments, attachment decisions and mutable
// results belong to the caller.
// Keep at most one ordinary-sized advert, including its original offsets.
let last: { description: string; analysis: ReturnType<typeof parse> } | undefined;

function read(description: string) {
  if (last?.description === description) return last.analysis;
  const analysis = parse(description);
  last = description.length <= 16_384 ? { description, analysis } : undefined;
  return analysis;
}

export function advertDocuments(description: string, assessment: boolean | null = null): AdvertDocuments {
  return decide(read(description), assessment);
}

/** Resolve the decision and the exact source ranges from a single reading. */
function analyse(description: string, assessment: boolean, batch?: Batch) {
  // Job reads already cache the policy and offsets. Keep their text
  // out of the single-advert cache used by the standalone checks.
  const signals = parse(description, batch);
  const policy = decide(signals, assessment);
  return { policy, passages: documentPassages(description, policy, signals) };
}

export function analyseAdvert(description: string, assessment: boolean) {
  return analyse(description, assessment);
}

/** One per list query. The map contains text and must never outlive the
 * query. Positions, list membership, nearby instructions and the final
 * decision are always evaluated on the original advert. */
export function advertBatch() {
  const batch: Batch = new Map();
  return (description: string, assessment: boolean) => analyse(description, assessment, batch);
}

function decide({ rules, overridesAssessment }: ReturnType<typeof read>, assessment: boolean | null): AdvertDocuments {
  const required = rules.has("required");
  const letterRefused = rules.has("refused");
  const requested = required || rules.has("writing") || (!overridesAssessment && !letterRefused && assessment === true);
  const review = { requested, letterRefused, packets: "review" } as const;
  // Bulk writing needs to see authorship restrictions even if the employer
  // also gives conflicting instructions about which files to attach.
  if (rules.has("authorship")) return { ...review, reason: "authorship" };
  if (required && (letterRefused || rules.has("optional"))) return { ...review, reason: "conflict" };
  for (const reason of ["delivery", "format", "response", "unclear"] as const) {
    if (rules.has(reason)) return { ...review, reason };
  }
  if (required) return { requested: true, letterRefused: false, packets: "both" };
  if (requested) return { ...review, reason: "assessment" };
  if (letterRefused) return { requested: false, letterRefused, packets: "cv" };
  return { requested: false, letterRefused, packets: "either" };
}

/** Only the details page needs the original wording. Never invent textual
 * evidence for an incomplete capture or an assessment-only warning. */
export function documentPassages(description: string, plan: AdvertDocuments, signals?: ReturnType<typeof read>) {
  const reason = plan.packets === "cv" ? "refused" : plan.packets === "review" ? plan.reason : null;
  if (!reason || reason === "incomplete" || reason === "length" || reason === "assessment") return [];
  const { parts, rules } = signals ?? read(description);
  const sources: Signal[] = reason === "conflict" ? ["required", "refused", "optional"] : [reason];
  // The limit or delivery route can be in a different paragraph from
  // the writing task. Link to both so the applicant can check the scope.
  if (reason === "delivery" || reason === "format" || reason === "authorship") sources.push("required", "writing", "refused");
  if (reason === "format") sources.push("response");
  if (reason === "unclear" || reason === "response") sources.push("writing", "refused");
  const wanted = new Set(sources.flatMap(s => rules.get(s) ?? []));
  // The last ordinal in an unfinished list can end the preceding
  // sentence. Include the actual noun the applicant needs to check.
  for (const i of [...wanted]) {
    const clause = parts[i].sentence;
    if (/^(?:[3-9])$/.test(clause) || /\b(?:CV|LETTER)(?: \((?:required|optional)\))? [3-9]$/.test(clause)) wanted.add(i + 1);
  }
  return parts.flatMap(({ start, end }, index) => {
    if (!wanted.has(index)) return [];
    const text = description.slice(start, end);
    return [{ start: start + text.length - text.trimStart().length, end }];
  });
}
