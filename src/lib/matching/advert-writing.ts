import { writingBackground, writingFollowUp, writingRequest } from "../../../extension/advert.js";
import { employerProcessing } from "./advert-processing";

export const restriction = /\b(?:no|DONOT|not|unable|without|missing|lacking|reject\w*|declined|disqualif\w*|ignor\w*|instead|never|won't|refus\w*|only|forbid(?:s|den)?|prohibit(?:s|ed|ions?)?|ban(?:s|ned)?|avoid|barred|discourag\w*)\b/;
const automated = /\b(?:ai|artificial intelligence|(?:chat[ -]?)?bots?|co[ -]?pilot|gemini|claude|grammarly|automated|language models?|text generators?|(?:generative|writing) (?:assistants?|tools?|models?|software))\b/;
const employerUse = /\b(?:automated (?:processing|decision[- ]making|decisions?|tests?|testing)|ai (?:team|engineers?))\b/g;
const toolMentions = new RegExp(automated, "g");
export const mentionsTool = (s: string) => automated.test(s);
const submissionText = /\b(?:responses?|answers?|applications?|submissions?|LETTER|STATEMENT|CV|information supplied|(?:words?|text|content|material) (?:you SEND|submitted))\b/;
const drafting = /\b(?:compos(?:e|ing)|draft(?:ing)?|writ(?:e|ing)|prepar(?:e|ing)|generat(?:e|ing)) (?:the )?(?:it|them|either|yours|former|latter|both|text|content|documents?)\b/;
const waiver = /(?:^| and )there(?: is|'s) no need to tell us (?:if you do|whether you(?:'ve| have) done so)$/;

// A general permission and a rule allowing only a particular use have
// opposite effects on drafting. Parse the entire purpose, including any
// qualifier. A following sentence can still narrow this permission.
const permission = /^(?:(?:you|applicants|candidates) (?:can|may)|you(?:'re| are) welcome to|we (?:allow|permit|encourage|invite) (?:you|applicants|candidates) to|we (?:have no rule against|DONOT mind if you)) /;
const instrument = /\b(?:an? )?(?:(?:generative )?(?:ai|artificial intelligence|chatbot|language model)(?: (?:tools?|assistants?))?|writing (?:tools?|assistants?)|(?:outside )?writing service)(?:, including (?:an? )?ai(?: tools?)?,?)?\b/g;
const material = /\b(?:CV|LETTER|(?:your|their|the|an?) applications?|applications)\b/g;
const purpose = /^(?:to (?:help (?:(?:you|them) )?(?:to )?)?(?:prepare|draft|compose|write|edit|check|enhance|improve|polish|proofread|tidy up)|(?:for|when|while) (?:writing|drafting|composing|preparing|editing|checking|proofreading)(?: (?:and|as well as) (?:checking|proofreading|editing))?(?: when preparing)?) (?:DOC|it)(?: (?:if that's helpful|for this (?:post|role)|and achieve the best possible results))?$/;
const assisted = /^(?:written|drafted|prepared|produced|composed|edited) (?:by|using|with(?: the (?:aid|help) of)?) TOOL$/;

export const helpCue = /\b(?:ai|artificial intelligence|chatbot|language model|writing|someone|another person)\b/;
export function allowedHelp(s: string) {
  if (s.length > 320 || !helpCue.test(s)) return false;
  // Keep the relation between writer, tool and product. In particular
  // "may use" and "must use", or "by" and "without", are not equivalent.
  const phrase = s.replace(instrument, "TOOL").replace(material, "DOC");
  if (/^we DONOT mind if TOOL helps (?:you )?(?:to )?(?:write|draft|edit|prepare) DOC$/.test(phrase)) return true;
  if (/^(?:it(?:'s| is) (?:fine|ok|okay|acceptable) to|you (?:can|may)) (?:ask (?:someone else|another person) to help you (?:draft|compose|write) DOC,? or to use TOOL|use TOOL to (?:produce|write) (?:a|the) first draft or write the whole (?:letter|application) yourself)$/.test(phrase)) return true;
  const prepared = /^DOC (?:may|can) be /.exec(phrase);
  if (prepared) return assisted.test(phrase.slice(prepared[0].length));
  const accepted = /^DOC (.+) (?:is|are) (?:welcome|accepted|allowed)$/.exec(phrase);
  if (accepted) return assisted.test(accepted[1]);
  const accept = /^we (?:accept|welcome) DOC /.exec(phrase);
  if (accept) return assisted.test(phrase.slice(accept[0].length));
  const passive = /^(?:we (?:allow|permit) (?:the )?use of TOOL|TOOL (?:(?:may|can) be used|(?:is|are) (?:allowed|permitted))) /.exec(phrase);
  if (passive) return purpose.test(phrase.slice(passive[0].length));
  const opening = permission.exec(phrase);
  if (!opening) return false;
  const act = phrase.slice(opening[0].length);
  if (/^have (?:someone(?: else)?|another person) (?:draft|write|prepare|compose) DOC(?: for (?:you|them))?$/.test(act)) return true;
  const help = /^(?:(?:use|using) )?TOOL,? (?:freely )?/.exec(act);
  return !!help && purpose.test(act.slice(help[0].length));
}

// Match the whole competency. A heading like "Experience" can run straight
// into a separate instruction about writing the application without AI.
const unaidedTask = /^(?:ability to|you (?:must|should) be able to) (?:write|test|debug|maintain) (?:code|software|(?:automated|unit|integration) tests?)(?: in \w+)?(?: and (?:check|verify) (?:the )?results)? without (?:using|relying on) (?:an? )?ai(?: (?:assistants?|tools?))?(?: is (?:essential|desirable))?$/;

// Accept a restriction confined to a test only when it accounts for the
// whole clause. A second purpose can extend the rule to drafting.
const stage = /(?:(?:first|second|final|live|supervised|technical|practical|timed|behavioural|competency[- ]based|and) ){0,4}(?:tests?|interviews?|assessments?)/;
const when = new RegExp("^(?:during|at|in|for) (?:(?:the|your|an?) )?" + stage.source + "(?: at (?:interview|our (?:training|assessment) centre))?$");
const ban = /^(?:please |you )?(?:DONOT use|(?:won't|will not) be allowed to use|no) (?:an? )?(?:generative )?ai(?: tools?| assistant)?(?: (?:is|are) permitted)?$/;
const stageTitle = new RegExp("^" + stage.source + ": ");
const limitsStage = /^(?:our |the )?(?:no[- ]ai (?:rule|policy|restriction)|requirement to (?:work|write) without (?:using )?ai(?: assistance)?) applies (?:only )?to (?:the |your )?(?:(?:timed|practical|live|supervised|editing|technical|writing) ){0,3}(?:assessment|test|interview) only$/;

function limitedToInterviewOrTest(s: string) {
  if (s.length > 350) return false;
  if (/^if invited(?: back)? (?:to|for) (?:an? |the )?(?:second |final )?interview,? you(?: will|'ll) (?:prepare|give|write) a (?:short |brief )?(?:\w+ )?(?:presentation|pitch|report) without (?:using |the aid of )?ai$/.test(s)) return true;
  if (limitsStage.test(s)) return true;
  if (/^we (?:require|expect) (?:all |the )?(?:interview|supervised|induction) (?:exercises?|tests?|assessments?) to be (?:written|completed|taken) without (?:help from (?:other people or )?|using )?ai$/.test(s)) return true;
  if (stageTitle.test(s)) return ban.test(s.replace(stageTitle, ""));
  const rule = s.replace(/^if invited to take (?:an? |the )?(?:\w+ )?test,? /, "")
    .replace(/ unless expressly authorised$/, "")
    .replace(/^(?:a note on ai: )?we(?:'re| are) happy for you to use (?:it|ai) for research and interview prep(?:aration)?,? but (?:please )?DONOT use (?:it|ai) to (?:generate|give|write) answers /, "DONOT use ai ");
  const scope = rule.match(/\b(?:during|at|in|for) (?:[a-z-]+ ){0,6}(?:tests?|interviews?|assessments?)(?: at (?:interview|our (?:training|assessment) centre))?\b/);
  if (!scope || !when.test(scope[0])) return false;
  const rest = scope.index === 0 ? rule.slice(scope[0].length).replace(/^,? /, "")
    : rule.endsWith(scope[0]) ? rule.slice(0, -scope[0].length).trimEnd() : "";
  return ban.test(rest);
}

// A workplace policy can prohibit exactly the activity a candidate may
// perform on their own application. Require a workplace product and its
// owner. Neither an unqualified ban nor an extra object can match here.
const workProduct = /^(?:(?:articles|news stories|reports|client advice|case notes|bids|proposals) (?:in (?:this|the) (?:job|role)|(?:for|on behalf of) (?:clients|customers|patients|service users))|(?:client|customer|patient) (?:CV|records|reports|case notes|letters))$/;
function workplacePolicy(s: string) {
  const phrase = s.replace(instrument, "TOOL").replace(/^please note (?:that )?/, "");
  if (/^our (?:(?:editorial|company) (?:code|policy)|(?:legal|editorial) team) (?:does not (?:allow|permit)|prohibits) (?:the use of )?TOOL to (?:write|produce) (?:articles|news stories|reports|client advice)$/.test(phrase)) return true;
  if (/^TOOL-generated (?:coursework|assignments) (?:is|are) (?:banned|prohibited) (?:on|during) (?:this|the) (?:programme|course)$/.test(phrase)) return true;
  const rule = /^(?:we ask (?:staff|employees) not to use TOOL for|TOOL is (?:banned|prohibited) for (?:staff|employees) (?:writing|preparing|producing)|TOOL DONOT be used to (?:write|draft|compose|generate)) /.exec(phrase);
  if (rule) return workProduct.test(phrase.slice(rule[0].length));
  const activity = /^using TOOL to (?:write|draft|compose|generate) (.+) is (?:not permitted|prohibited|against our rules)$/.exec(phrase);
  return !!activity && workProduct.test(activity[1]);
}

export function writingNotice(s: string, previous: string) {
  return allowedHelp(s.replace(waiver, "") || previous) ||
    (s.length <= 350 && automated.test(s) && workplacePolicy(s));
}

// Attribute the speaker and the stage before interpreting e.g. "not" or
// "tell us". Do not inherit the stage for a fresh imperative.
export function stageNotice(s: string, previous: string, earlier: string) {
  if (/^(?:an? )?ai[- ]generated (?:answer|response) (?:DONOT|doesn't|does not) tell us (?:that|this)$/.test(s)) {
    return limitedToInterviewOrTest(previous) || limitedToInterviewOrTest(earlier);
  }
  if (/^some (?:technical )?(?:stages|interviews) (?:actively )?(?:allow|welcome) ai use,? others DONOT$/.test(s)) {
    return stageTitle.test(previous);
  }
  return /^where ai is part of the assessment, we(?:'ll| will) be interested (?:not just )?in the (?:outcome|result),? but in how you used it(?: - the tools you chose, your reasoning, and the decisions you made(?: along the way)?)?$/.test(s);
}

// A negative answer, a mandatory disclosure and a limit on the permitted
// use of a tool all rule out unattended drafting. Look for who produces
// what, even if the employer never names a specific technology.
const composition = /\b(?:(?:re)?(?:writ(?:es?|ing|ten)|wrote)|draft(?:s|ed|ing)?|(?:compos|prepar|complet|produc|creat|generat)(?:es?|ed|ing))\b/;
const proxy = /\b(?:(?:nobody|no one|anyone|someone) else|another person|other people(?= (?:DONOT|may not))|a (?:friend|relative|consultant|recruitment agency)|for you by|third part(?:y|ies)|ghostwriters?)\b/;
const editing = /\b(?:check|edit|proofread)(?:s|ed|ing)?\b/;
const authorship = /\b(?:human[- ]written|human authorship|sole author|original work by the applicant|candidate's own (?:words|wording)|(?:your|their|my|applicant's) own (?:unaided |original )?(?:work|words|wording)|(?:work(?: submitted)?|wording|text) must be (?:your|their) own|(?:entirely|solely|wholly) (?:my|your|their) own)\b/;
const assistance = /\b(?:(?:outside|external|third[- ]party|drafting|writing|no) (?:assistance|help|input)|(?:help|assistance|input) (?:from (?:a )?(?:third party|others|anyone)|to (?:draft|write|compose|prepare)))\b/;
const service = /\b(?:(?:CV|LETTER|application)[ -]writing|proofreading|ghostwriting|drafting|essay writing) services?\b/;
const software = /\b(?:software|programs?|computers?|machines?|technolog(?:y|ies)|tools?|automatically)\b/;
const ownership = /\b(?:sole writer|(?:your|their|my) original work|(?:must|should|to) be (?:yours|theirs|mine)|(?:originate|come) (?:with|from) (?:you|the applicant)|(?:entirely )?(?:your|their) own|unaided|unassisted|without (?:any )?(?:assistance|help|(?:outside|external) support))\b/;
const author = /\b(?:myself|yourself|yourselves|themselves|by (?:you|the applicants?|the candidate)|on (?:your|their|the applicant's) behalf|must be the (?:one|person) who)\b/;
const authorOnly = /\b(?:independently|personally|from scratch|by (?:the )?(?:applicant|candidate) alone|(?:for|by) you|a human|human being)\b/;
const disclose = /\b(?:disclos\w*|declar\w*|credit(?:ed)?|cited|flagged|recorded|logged|attributed|documented|referenced|acknowledg\w*|reported|explained|identified|itemised|append a transcript|keep a record)\b/;
const use = /\b(?:use[ds]?|using|usage|involvement|input|contributions?|generat(?:ed|ing)|prompts?|assistance|help|tools?)\b/;
const limits = /\b(?:(?:only|solely|exclusively|just|limited) (?:for|to)|(?:formatting|proofreading|research|(?:grammar|spelling|punctuation)(?: checks?)?)(?: purposes?)? (?:alone|only)|sole permitted use|permission excludes)\b/;

// An occupational idiom can be next to a different verb on a folded page.
// Remove just that expression when checking who wrote something.
const workIdiom = /\b(?:(?:plan(?:s|ning)?|(?:manag|schedul|organis|prioritis|shap)(?:es?|ing)|reflect on|pride in|(?:responsibility|accountability|accountable) for|(?:control|autonomy) over|(?:quality|standard|ownership) of) (?:your|their) own work|(?:your|their) own work (?:area|station|pattern|priorities))\b/g;
// "Challenge yourself" can be a duty, or the end of "complete the
// challenge yourself". A modal or infinitive marks the verb reading.
const reflexive = /\b(?:(?:(?:you can|and) be|develop|improve|(?:to|can|will) (?:challenge|stretch|respect|push)) (?:yourself|yourselves|themselves)|put yourself in|(?:time|speak up) for yourself|(?:manage|run|operate|optimise|build|deliver) (?:the |these |our )?(?:campaigns|systems|equipment|projects) yourself)\b/g;
const physical = /\b(?:\d+ ?(?:kgs?|lbs?|kilograms?|pounds?)|(?:move|lift|carry) (?:heavy )?(?:loads|items|equipment)|(?:able|ability) to work) without assistance\b/g;
const disclosure = /\b(?:tell us|say so|let us know|make us aware|advise us|declare|disclose|state|name|identify|describe|indicate|explain)\b/;
const identifyTool = /\b(?:list|identify|name|disclose|declare|report)(?: to us)? (?:all |any |the |which )?(?:software|tools?|assistance) (?:you (?:have )?)?used\b/;
const toolRequest = new RegExp("^(?:please |you (?:must|should) )?" + identifyTool.source + "$");
const composed = new RegExp(composition.source + "|\\b(?:answered|preparation|completion|fill(?:ed|ing)? (?:out|in))\\b", "g");

const convenience = /\b(?:easier|possible|difficult|convenient) for you\b/g;
const independent = /\b(?:alone|own|person applying)\b/;
const missingHelp = /\b(?:without assistance|received no (?:assistance|help))\b/;
const onlyAuthor = /\bbe the only author\b/;
const ghostwriter = /\bghost[- ]?writ(?:ers?|ten|ing)\b/;
const generatedText = /\b(?:(?:machine|auto)[- ](?:generated|written)|generated (?:responses?|answers?|content))\b/;

// A folded list of skills or experience can immediately follow a
// complete ownership rule. Check its predicate before reducing idioms.
const directRules = [
  /\b(?:(?:applicants?|candidates?|you) (?:must|should|need to|have to) |please )(?:complete|write|prepare|fill in) (?:each|every|all|the|these|this|your) (?:sections?|answers?|responses?|fields?|parts?|forms?) (?:independently|personally|alone|without help)\b/,
  /\b(?:answers?|responses?|submissions?|applications?|content|words?|wording|work|CV|LETTER|STATEMENT) (?:must|should|has to|have to) be (?:(?:wholly|solely|entirely) )?(?:your|their) own\b/,
  /\b(?:nobody|no[- ]one) (?:may |should |can |must |is (?:allowed|permitted) to )?(?:assist|help) (?:you|the applicant|the candidate) (?:with|in|to) (?:writing|preparing|drafting|completing|this|your)\b/,
  /\b(?:nobody|no[- ]one) (?:else )?(?:should|can|may|must) (?:fill (?:this|it) (?:out|in)|(?:complete|draft|write) (?:it|this)) for you\b/,
];

// Every positive path in personalWork needs one of these patterns.
// Include the words that trigger idiom replacements too. All patterns
// start at a word boundary and need no case folding or backreferences.
const authorshipCue = new RegExp("\\b(?:" + [
  ...directRules, restriction, disclosure, independent, convenience, composition, authorship, missingHelp,
  onlyAuthor, assistance, proxy, service, ghostwriter, ownership, identifyTool, generatedText,
].map(pattern => pattern.source).join("|") + ")");

// Require a link from the other writer to the application. Outsourcing
// our screening of applications or offering help is not a restriction.
function outsideHelp(s: string) {
  const report = disclosure.test(s), restricted = restriction.test(s);
  if (!restricted && !report && !independent.test(s)) return false;
  const phrase = s.replace(/\b(?:(?:the|an?|your|their|this|these|any|all|every|entire|part of) ){0,3}(?:CV|LETTER|STATEMENT|submissions?|applications?(?: forms?)?|(?:online )?forms?|answers?|responses?|letters?|documents?|sections?)\b/g, "DOC")
    .replace(composed, "WRITE")
    .replace(/\b(?:anyone|someone|somebody|others|another person|a third party|a professional writer|a paid service)(?: else)?\b/g, "OTHER");
  if (report && /\b(?:(?:any |all |the )(?:help|assistance) (?:(?:you|they) (?:have )?)?(?:received|had|used)|you (?:had|received) (?:help|assistance)|used a WRITE service|(?:helped|assisted|who else was involved in) (?:you )?(?:(?:(?:to|in) )?WRITE|with) DOC)\b/.test(phrase)) return true;
  if (/\bWRITE (?:by (?:the person applying|you alone)|DOC on your own(?! initiative\b))\b/.test(phrase)) return true;
  if (!restricted) return false;
  if (/\b(?:help|assistance|support)\b/.test(s) &&
      /\b(?:(?:not|never) (?:for |with |to )?|DONOT (?:get|receive|use) (?:any )?(?:help|assistance|support) (?:with |to |in )?)WRITE DOC\b/.test(phrase)) return true;
  if (/\b(?:DONOT|never) have DOC WRITE by\b/.test(phrase)) return true;
  if (/\b(?:use|accept|seek) (?:any )?(?:help|assistance)\b/.test(s) && /\b(?:apply|applying|DOC)\b/.test(phrase)) return true;
  if (/\b(?:use (?:a )?|external |paid |outside )(?:writing|drafting) services?\b/.test(s)) return true;
  return /\b(?:(?:delegat|outsourc)(?:e[sd]?|ing) (?:the WRITE of |WRITE )?DOC|OTHER (?:to )?(?:WRITE|word) DOC|DOC (?:(?:is|are|must|should|may|be|not|DONOT) ){0,3}(?:outsourced|delegated|(?:WRITE|made|submitted) (?:by OTHER|on (?:your|their) behalf|on behalf of)))\b/.test(phrase);
}

function personalWork(s: string) {
  if (!authorshipCue.test(s)) return false;
  if (directRules.some(rule => rule.test(s)) || outsideHelp(s)) return true;
  s = s.replace(/\b(?:your|their) own (?:transport|vehicles?|cars?|bikes?|pets?|dogs?|cats?|phones?|laptops?|computers?|equipment|caseload|workload|team|business|client base|initiative|schedule|skills|experience|qualifications|career|ideas|(?:technical|engineering|design|clinical) work)\b/g, "resources");
  s = s.replace(convenience, "accessible")
    .replace(/\b(?:apply|adapt|transfer) (?:new |these |those |their |our |the |proven ){0,2}(?:approaches|methods|techniques|ideas|insights|knowledge|learning|skills|best practices) to their own work\b/g, "use their skills");
  const writing = composition.test(s);
  if (toolRequest.test(s) || (identifyTool.test(s) && /\b(?:please|you (?:must|should)) (?:list|identify|name|disclose|declare|report)\b/.test(s))) return true;
  if (writing && /\b(?:only (?:humans?|people|the applicant|the candidate)|humans? (?:alone|only)) (?:may|can|must|should|are (?:permitted|allowed) to)\b/.test(s)) return true;
  const submission = submissionText.test(s) || /\b(?:the|this|that|your|each|my|all|any) (?:letters?|statements?|documents?|wording|text)\b/.test(s);
  const instruction = submission || /\b(?:SEND|asked|please|only|examples?|samples?|forms?|this|it)\b/.test(s);
  const governed = instruction || writing || automated.test(s)
    || /\b(?:apply|applying|applicants?|candidates?|submitting|submitted|must|should|require[ds]?|expect(?:ed)?|have to|need to)\b/.test(s);
  if (authorship.test(governed ? s : s.replace(workIdiom, "WORK"))) return true;
  const task = instruction || writing ? s : s.replace(physical, "WORK");
  if (missingHelp.test(task)) return true;
  if (writing && author.test(s.replace(reflexive, "WORK"))) return true;
  if ((submission || /\bforms?\b/.test(s)) && onlyAuthor.test(s)) return true;
  if (submission || restriction.test(s)) {
    if (assistance.test(s) || service.test(s) || ghostwriter.test(s)) return true;
    if (proxy.test(s) && (writing || editing.test(s))) return true;
  }
  if (service.test(s) && /\b(?:by|through|using)\b/.test(s)) return true;
  if (!submission && !/\b(?:write|complete|do|draft|prepare) (?:this|it|them)\b/.test(s)) return false;
  if (writing && /\b(?:your|their|the applicant's|the candidate's) (?:sole responsibility|responsibility alone)\b/.test(s)) return true;
  if (ownership.test(s) || (writing && (authorOnly.test(s) || software.test(s)))) return true;
  if (identifyTool.test(s)) return true;
  return generatedText.test(s);
}

// A separate reference can narrow an apparently unrestricted offer.
export function continuesToolRule(s: string, previous: string) {
  if (!automated.test(previous) && !allowedHelp(previous)) return false;
  // Keep the application check for a request about access. Its explicit
  // object means it cannot be a disclosure about using the tool.
  if (/^(?:please )?(?:let us know|tell us|inform us) if you have (?:a disability|(?:any )?(?:accessibility|access) (?:needs|requirements))$/.test(s)) return false;
  if (/^(?:subject to|provided that|as long as|on condition that) /.test(s) && allowedHelp(previous)) return true;
  if (/\b(?:we (?:want|need) to know|tell us|indicate) (?:if|how) you (?:do|did|use[ds]? it)\b/.test(s)) return true;
  if (/\b(?:your|their) own work\b/.test(s) && (allowedHelp(previous) || /\b(?:may|can|allowed|permitted)\b/.test(previous))) return true;
  if (identifyTool.test(s) || writingFollowUp(s, previous)) return true;
  if (/\b(?:note|statement|description) (?:on |of |explaining )?(?:where|when|how) and (?:where|when|how) (?:is|will be) (?:required|mandatory|compulsory)\b/.test(s)
      && (submissionText.test(previous) || allowedHelp(previous))) return true;
  if (/\bno (?:other|further) uses? (?:is|are|will be) (?:permitted|allowed|authori[sz]ed)\b/.test(s)) return true;
  if (/\bthe same (?:is|will be) (?:expected|required) (?:of|from) (?:you|applicants|candidates)\b/.test(s)) return true;
  if (/\b(?:this|it|that|such use) (?:must|should|has to|needs to) be\b/.test(s) && disclose.test(s)) return true;
  if (/\b(?:they|it|these|those|(?:(?:such|these|those) )?tools) (?:DONOT|(?:must|should|may|can|will) (?:never|only|not)) be (?:used|consulted|involved)\b/.test(s)) return true;
  if (/^(?:but |except |never |not )/.test(s) && composition.test(s)) return true;
  if (/\b(?:tell us|let us know|inform us|confirm|disclose|declare|say so|explain|give details)\b/.test(s)
    && /\b(?:if (?:so|you (?:do|did|have))|whether you|whenever you)\b/.test(s)) return true;
  if (/\b(?:(?:tell us|let us know) (?:afterwards|which tools? you used)|if you do,? (?:please )?let us know)\b/.test(s)) return true;
  if (/\b(?:SEND|record|keep|list|save|provide|share|copy|disclose) (?:all |the |your |any )?(?:original )?(?:prompts?|inputs?|outputs?|transcripts?)\b/.test(s)) return true;
  if (/\b(?:we (?:expect|require|ask) (?:you|applicants|candidates) to do (?:likewise|the same)|(?:you|applicants|candidates) (?:must|should) do (?:likewise|the same))\b/.test(s)) return true;
  if (/^(?:(?:but )?(?:never (?:to )?(?:write|draft|compose)|no (?:drafting|writing|generating))|its use is (?:restricted|limited) to)\b/.test(s)) return true;
  if (/\b(?:without (?:using )?(?:it|them|these|those)|(?:you|applicants|candidates) (?:DONOT either|must follow the same|should do likewise)|(?:expect|ask|require) you (?:not to either|to do likewise))\b/.test(s)) return true;
  if (/^(?:(?:but )?only (?:as|if|when|with|after|under|once)|(?:no|DONOT (?:use|include|submit)) (?:machine[- ]|auto[- ])?(?:generated|automated|artificial) (?:text|content|wording|answers?|responses?))\b/.test(s)) return true;
  if (/^(?:(?:and )?(?:nor|neither) (?:should|must|can|may|will) (?:you|applicants|candidates)|we (?:expect|require|ask) the same (?:from|of) (?:you|applicants|candidates)|(?:this|the same) (?:also )?applies to (?:you|applicants|candidates))\b/.test(s)) return true;
  if (/\b(?:applicants?|candidates?|you) (?:DONOT|may not|must never) (?:use|employ|consult) (?:it|one|them|these|such tools)\b/.test(s)) return true;
  if (/^(?:its use|using it|doing so) (?:will not|won't|does not) (?:affect|influence) (?:your|the) (?:score|application|chances)$/.test(s)) return false;
  if (/\b(?:content|words|wording|it) must be (?:your|their) own\b/.test(s)
      || (restriction.test(s) && /\b(?:it|its|this)\b/.test(s) &&
        (allowedHelp(previous) || /\b(?:wording|words|draft|write|writing|text|generate|compose)\b/.test(s)))) return true;
  if (limits.test(s) || /^(?:but )?not (?:to (?:write|draft|prepare)|for (?:writing|drafting|preparing|answers|applications))\b/.test(s)) return true;
  if ((disclose.test(s) && use.test(s)) || /\b(?:declare|disclose|acknowledge|report|explain|tell us about) (?:it|this|that|(?:any|your|every|each|the|all|such|its|their) (?:use|usage|assistance|input|contributions?))\b|\b(?:this|it) must be (?:declared|disclosed|reported)\b/.test(s)) return true;
  return /\b(?:use[ds]? (?:it|them|these)|do so)\b/.test(s) &&
    (restriction.test(s) || /\b(?:to (?:apply|prepare|write|draft|compose|complete)|say|tell us|confirm)\b/.test(s));
}

export function writingRule(s: string): "authorship" | "unclear" | undefined {
  if (writingBackground(s)) return;
  // Isolate an employer's own screening at the end of a folded passage.
  // Evaluate everything before it, including any applicant restrictions.
  const staff = /\bwe (?:may |will )?use (?:an? )?(?:ai|artificial intelligence|automated)\b/.exec(s);
  if (staff && employerProcessing(s.slice(staff.index))) s = s.slice(0, staff.index);
  s = s.replace(/\b(?:the )?answer (?:that )?(?:their|our|the) (?:digital )?assistant (?:writes|gives|generates|returns)\b/g, "the result")
    .replace(/\b(?:see|understand|know) how (?:an? |the )?ai (?:assistant|system|agent) uses (?:it|data)\b/g, "understand the system");
  const tool = automated.test(s);
  if (tool && limitedToInterviewOrTest(s)) return;
  const text = tool ? s.replace(toolMentions, "TOOL") : s;
  if (personalWork(s) || writingRequest(text)) return "authorship";
  if (!tool) return;
  if (submissionText.test(s) && /\b(?:ai[- ]free(?! (?:of|to|for)\b)|free (?:from|of) (?:the influence of |any )?(?:generative )?(?:ai|artificial intelligence))\b/.test(s)) return "authorship";
  if (/\b(?:must|should|needs? to) be (?:clearly )?acknowledged\b/.test(s)) return "authorship";
  if (/\b(?:record|acknowledge) (?:the |any |all )?(?:use|support|input|help|assistance) (?:of|from)\b/.test(s)) return "authorship";
  if (disclosure.test(s) && /\b(?:(?:used|relied on|drawn on) (?:generative )?ai|ai (?:has )?(?:helped|assist(?:ed)?))\b/.test(s)) return "authorship";
  if (/\b(?:which|what) (?:ai )?(?:tools?|software|assistants?) (?:did|have) you use[ds]?\b/.test(s)) return "authorship";
  if (/\b(?:may|can|welcome to|allowed to|permitted to) use\b/.test(s)
      && /\b(?:if|provided|as long as|subject to|on condition|after|once|unless)\b/.test(s)) return "authorship";
  if (/\b(?:be|remain|stay) (?:up[- ]?front|honest|open|transparent|clear) about (?!how (?:we|our (?:team|staff|company)) )/.test(s)
      && (use.test(s) || /\b(?:helped|assisted)\b/.test(s))) return "authorship";
  if (/\b(?:nam(?:e|ing)|list|identify|declare|credit|cite|state|report|disclose|note|details of)\b/.test(s)
    && /\b(?:tool|assistant|helped|used|using|assisted|prompt|assistance|contribution)\b/.test(s)) return "authorship";
  if (limits.test(s) || (disclose.test(s) && use.test(s))) return "authorship";
  if (drafting.test(s) || (submissionText.test(s) &&
      /\b(?:using|use[ds]?|by|written|draft\w*|generat\w*|tools?|prompts?|assistance|help)\b/.test(s))) return "authorship";
  if (/\b(?:steer clear of|resist|disclos\w*|declar\w*|refrain|authori[sz]\w*|invalidat\w*|applicants? must|(?:tell|inform|notify) us|must be (?:acknowledged|reported)|not permitted|disallow\w*|unacceptable|discarded|exclusion|withdrawn|breach|against (?:our|the) (?:recruitment )?(?:rules?|policy))\b/.test(s)) return "authorship";
  if (use.test(s) && /\b(?:acknowledge|identify|state|specify|report|say|indicate|explain|describe|list|confirm)\b/.test(s)) return "authorship";
  const context = s.replace(/\b(?:not (?:only|just)|technical or not|failure is not an option|never too far away|projects? (?:forward|SEND) without direct authority|without (?:breaking|lowering|compromising|sacrificing) (?:the bar|quality|accuracy|safety|reliability|design|performance))\b/g, " ")
    .replace(/\b(?:not (?:required|essential|necessary|a requirement)|no (?:previous|prior) (?:ai )?experience|DONOT (?:need|require) (?:prior |previous )?experience (?:of|in|with))\b/g, "");
  if (!restriction.test(context)) return;
  if (unaidedTask.test(context)) return;
  const remaining = context.replace(employerUse, "");
  if (/\b(?:use (?:it|them|these)|you (?:must|may|DONOT)|your application|drafting|written by|generated|permitted|allowed|prohibited|banned|forbidden)\b/.test(remaining)) return "authorship";
  if (!automated.test(remaining)) return;
  // On flattened pages a remote negation can concern an unrelated duty.
  // Keep the application on hold, but only block bulk writing for linked evidence.
  for (const phrase of remaining.split(/,| (?:and|but|although) /)) {
    for (const hit of phrase.matchAll(toolMentions)) {
      const nearby = phrase.slice(Math.max(0, hit.index - 120), hit.index + hit[0].length + 120);
      if (restriction.test(nearby)) return "authorship";
    }
  }
  return "unclear";
}
