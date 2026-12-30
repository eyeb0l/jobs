// Treat a job as a sequence of actions on workplace objects. Requiring
// every predicate to consume its object and recipient keeps a new
// application instruction from inheriting an earlier verb's scope.
const heading = /^(?:(?:key |main |your |daily ){0,2}(?:duties|responsibilities|tasks)(?: (?:will )?include)?|what you(?:'ll| will) do|role purpose)(?: -|:)? /;
const position = /^(?:(?:as an? )?(?:(?:recruitment|interview|work|careers|training|funeral|customer|finance|support|panel|portfolio) ){1,2}(?:assistant|administrator|secretary|officer|manager|adviser|coach|arranger)(?:,| -)? )/;
const setting = /^(?:(?:in|as part of) (?:the |this )?(?:role|post|job|one-to-one meetings)|at the (?:print|service) counter|for (?:each|every) (?:new )?(?:referral|case)|(?:each|every) (?:day|week|month|year|january|february|march|april|may|june|july|august|september|october|november|december)|working with our (?:youth|advice|support) service),? /;
const employer = /^(?:we|our (?:advisers|team)) (?:also |often )?/;
const staff = /^(?:you(?:'ll| will)|(?:the )?(?:post holder|successful candidate) will|(?:the|this) (?:role|job|post) (?:includes|involves)) (?:also |often |need to )?/;
const customer = / for our (?:clients|customers)$/;
const learner = /^(?:each |the |our |new |young )?(?:clients?|students?|pupils?|applicants?|learners?|trainees?|school leavers|sixth formers|jobseekers|people|graduates?|adults?) /;
const study = /^(?:(?:CV|LETTER|STATEMENT)(?: and (?:LETTER|CV|interview skills))?|interview skills|(?:their )?applications)$/;
const teacher = /^(?:help|assist|teach|teaching|support|coach|show|train|advise|ask) /;
const topic = /^(?:(?:how|what) to |to |with (?:writing )?)?/;
const portal = / (?:using|on|via) (?:the |our )?(?:training|practice|demonstration) (?:site|portal|system)$/;
const classes = /^(?:run|deliver|lead|organise) (?:weekly |fortnightly |lunchtime )?(?:sessions|classes|training|workshops) on /;
const advice = /^provide (?:free )?(?:support|help|advice) with /;
const workshop = /^(?:this|the) (?:teaching|training) (?:post|role|job) (?:includes|involves) (?:a )?(?:weekly |monthly )?(?:writing|careers) (?:workshop|session|class)$/;
const practice = /^(?:writing|preparing|drafting|writing up) (?:CV|LETTER|STATEMENT)(?: and (?:writing |preparing |drafting )?(?:CV|LETTER|STATEMENT))?$/;

// A teaching verb takes its own student as the person performing the
// embedded action. Another imperative does not have that subject.
function coaching(s: string, previous: string, actor: boolean) {
  if (classes.test(s)) return practice.test(s.replace(classes, ""));
  if (advice.test(s)) return practice.test(s.replace(advice, ""));
  let task = s.replace(teacher, "");
  // An employer asking applicants to submit something is a request,
  // even when candidates happen to be students.
  const session = previous.replace(/^(?:job|careers|employment) (?:coach|adviser) /, "");
  const teaching = workshop.test(previous) || (classes.test(session) &&
    /^(?:how to apply for (?:work|jobs|apprenticeships|courses)|interview skills|job applications)$/.test(session.replace(classes, "")));
  if (s.startsWith("ask ") && (actor || !teaching || !/^each (?:learner|student|trainee) to /.test(task))) return false;
  if (task === s) return teaching && /^demonstrate how to (?:upload|prepare|combine) /.test(s) && portal.test(s) &&
    study.test(s.replace(/^demonstrate how to \w+ /, "").replace(portal, ""));
  if (task.startsWith("them ") && /\b(?:service|support) (?:for|to) (?:jobseekers|students|clients)\b/.test(previous)) task = "students " + task.slice(5);
  if (!learner.test(task)) return false;
  const lesson = task.replace(learner, "");
  if (/^(?:advise|show) /.test(s) && !/^(?:how|what) to /.test(lesson)) return false;
  const body = lesson.replace(topic, "");
  if (study.test(body)) return lesson.startsWith("with ");
  if (/^(?:name|choose|list|nominate|identify) their (?:professional |personal )?referees$/.test(body)) return true;
  const object = body.replace(/^(?:write|prepare|review|draft|upload|include in|tailor|submit) /, "");
  return (body !== object && study.test(object.replace(/ of (?:no more than |up to )?\d+ words$/, ""))) ||
    lesson.startsWith("how to ") &&
    /^answer (?:the )?(?:following )?question in (?:CV|STATEMENT|LETTER): (?:why|how) (?:have you (?:chosen|selected)|did you (?:choose|select)) (?:this|your) (?:course|subject|degree)\?$/.test(body);
}

const action = /^([a-z]+) (.+)$/;
const conjunction = /(?:, (?:and |then )?| (?:and|then) )(?!(?:CV|LETTER|interview skills|case studies|writing LETTER)\b)/;
const editorial = /^(?:case notes|(?:answer|reply|response) to (?:each|every) (?:complaint|enquiry)|letters of advice|product descriptions|client reports|job adverts)$/;

// Each predicate must have a typed object. A continuation can consume
// only the immediately preceding activity, e.g. a scan supplies a file,
// never a licence to upload an unspecified attachment.
type Topic = "training" | "service" | "case" | "funding" | "moderation" | "screen" | "file" | "finance" | "legal";
type From = Topic | "role" | "duties" | "procurement" | "any";
const procurement = /^(?:(?:we (?:employ|have)|join|work with) (?:a |our |the )?(?:team of )?)?(?:tender|procurement|bid) (?:writers?|managers?|officers?|team)$/;
const transitions: [From, RegExp, RegExp, Topic][] = [
  ["training", /^(?:rehearse|practise)$/, /^(?:interviews|presentations)$/, "training"],
  ["training", /^use$/, /^(?:online )?(?:job boards|training portals)$/, "training"],
  ["training", /^give$/, /^(?:written|verbal) feedback$/, "training"],
  ["training", /^answer(?:ing)?$/, /^(?:enquiries|questions)(?: by email)?$/, "training"],
  ["role", /^(?:write|draft|prepare)$/, /^(?:STATEMENT|LETTER|grant applications) (?:for|on behalf of) (?:our |the )?(?:clients?|residents?|tenants?)$/, "service"],
  ["duties", /^complete$/, /^(?:online )?(?:application|claim) form for (?:emergency |social )?(?:housing|benefits|grants)$/, "case"],
  ["case", /^provide$/, /^proof of (?:id|identity|address) on (?:our |the )?(?:client|tenant|resident)'s behalf$/, "case"],
  ["role", /^(?:prepare|draft|write)$/, /^(?:[\d,]+-word )?(?:funding|grant|benefit) applications$/, "funding"],
  ["funding", /^submit$/, /^them (?:via|through) (?:partner|funding|grant) (?:websites|portals)$/, "funding"],
  ["duties", /^remove$/, /^(?:posts|comments|messages) containing (?:personal|identifying) (?:details|information)$/, "moderation"],
  ["moderation", /^reject$/, /^requests to (?:write|prepare|draft) (?:another|a) (?:member|user)'s application(?: for them)?$/, "moderation"],
  ["duties", /^request$/, /^references from (?:candidates|applicants)$/, "screen"],
  ["role", /^review$/, /^(?:applicants|candidates)' (?:CV|LETTER|applications)$/, "screen"],
  ["duties", /^record$/, /^(?:answer|response) in full$/, "screen"],
  ["screen", /^check$/, /^(?:application )?forms are (?:signed|complete)$/, "screen"],
  ["screen", /^decide$/, /^whether (?:STATEMENT|CV|LETTER) (?:addresses|meets) (?:all )?(?:the )?(?:essential )?criteria$/, "screen"],
  ["screen", /^(?:issue|send)$/, /^(?:rejection|offer|appointment) letters (?:on behalf of (?:the )?hiring manager|to (?:applicants|candidates))$/, "screen"],
  ["screen", /^scan$/, /^(?:handwritten|interview|case) notes as (?:a )?(?:single )?pdf$/, "file"],
  ["file", /^upload$/, /^it to (?:the |our )?(?:secure|internal|network) (?:drive|system)$/, "file"],
  ["procurement", /^(?:submit|send|email)$/, /^(?:completed )?tender forms?(?: and case studies)? to (?:our )?(?:clients|suppliers|customers)(?: before (?:each|every) deadline)?$/, "finance"],
  ["duties", /^(?:submit|present)$/, /^written proposal to (?:the |our )?board for (?:each|every) (?:new )?(?:investment opportunity|project|case)$/, "finance"],
  ["duties", /^(?:prepare|provide|submit)$/, /^(?:statement of accounts|financial statements|budget proposal)$/, "finance"],
  ["finance", /^(?:prepare|submit)$/, /^(?:budget proposal|financial statements)(?: for the (?:year|month) ahead)?$/, "finance"],
  ["finance", /^answer$/, /^questions at (?:review|board|case) meetings$/, "finance"],
  ["any", /^(?:draft|prepare)$/, /^(?:witness statements|legal submissions|court orders)$/, "legal"],
  ["legal", /^attach$/, /^(?:LETTER|documents) to (?:each|the) (?:court )?bundle$/, "legal"],
  ["legal", /^lodge$/, /^(?:papers|documents) with (?:the )?(?:tribunal|court)$/, "legal"],
  ["duties", /^explain$/, /^(?:options|services|choices) to (?:each |every )?(?:client|family|patient)$/, "service"],
  ["service", /^collect$/, /^(?:signed|completed) forms$/, "service"],
  ["service", /^send$/, /^(?:letter|email) of confirmation within \d+ hours$/, "service"],
  ["any", /^convert$/, /^(?:incoming )?(?:artwork|booklets|brochures) to pdf before sending (?:it|them) to (?:our |the )?printers$/, "file"],
];

function activity(s: string, role: boolean, duty: boolean, prior: Topic | undefined, previous: string): Topic | undefined {
  if (coaching(s, previous, role)) return "training";
  const predicate = action.exec(s);
  if (!predicate) return;
  const [, verb, raw] = predicate;
  const object = raw.replace(/^(?:the|a|an|each) /, "");
  if (role && duty && /^(?:write|writing|draft|prepare)$/.test(verb) && editorial.test(object.replace(/ in your own words$/, ""))) return "service";
  for (const [from, operation, target, to] of transitions) {
    if (from !== "any" && from !== prior &&
        !(from === "role" && role) && !(from === "duties" && duty) &&
        !(from === "procurement" && duty && procurement.test(previous))) continue;
    if (operation.test(verb) && target.test(object)) return to;
  }
}

const reported = /^(?:customers|clients|students) (?:often )?ask you to /;
const intro = /^(?:work with|work alongside|assist) (?:the |our )?(?:grants|fundraising|finance) team to /;
const adjacent = / (?=(?:request|check|send|record|scan|upload) )/;
export function workActivity(sentence: string, previous = "") {
  if (sentence.length > 350) return false;
  if (previous.length > 350) previous = "";
  // Explicit staff policy covers employer-owned content only. A reference to
  // "these reports" must have a fully scoped workplace antecedent.
  const policy = /^(?:we ask (?:staff|employees|colleagues) not to |DONOT )use (?:generative )?ai to (?:write|draft|prepare) (.+)$/.exec(sentence);
  if (policy) {
    const staffPolicy = sentence.startsWith("we ask ") || (heading.test(previous) &&
      /^(?:check|review|edit) (?:spelling and grammar in )?(?:marketing copy|product descriptions|client reports)$/.test(previous.replace(heading, "")));
    const owned = /^our /.test(policy[1]) || customer.test(policy[1]);
    return staffPolicy && owned && editorial.test(policy[1].replace(/^our /, "").replace(customer, ""));
  }
  if (/^(?:generative )?ai(?: tools)? (?:is|are) (?:forbidden|banned|barred) (?:when|for) (?:writing|drafting|preparing) these (?:reports|notes)$/.test(sentence)) {
    const priorRole = previous.replace(setting, "");
    return priorRole !== previous && staff.test(priorRole) && /^(?:write|prepare|draft) (?:case notes|client reports|inspection reports)(?: in your own words)?$/.test(priorRole.replace(staff, ""));
  }
  let body = sentence.replace(heading, "").replace(position, "").replace(setting, "");
  const explicitlyFramed = body !== sentence;
  // An employer can offer help, but "we request references from
  // applicants" addresses the applicant. Do not assign it to a worker.
  if (employer.test(body)) return coaching(body.replace(employer, ""), previous, true);
  body = body.replace(staff, "");
  if (explicitlyFramed) body = body.replace(/^you (?:must|should) /, "");
  if (reported.test(body)) {
    const request = body.replace(reported, "");
    const combine = /^(?:combine|merge|join) (.+) into (?:one|a single) (?:file|pdf)$/.exec(request);
    return !!combine && study.test(combine[1]);
  }
  if (intro.test(body)) body = body.replace(intro, "");
  const duty = explicitlyFramed || /^(?:content |online |forum )?(?:moderator|editor)\b/.test(previous);
  let prior: Topic | undefined;
  if (body === sentence && !/^(?:run|deliver|organise|lead|provide|ask|help|assist|advise|support|coach|show|teach|train|demonstrate|draft|prepare|convert|remove) /.test(body)) return false;
  const parts = body.split(conjunction).flatMap(p => explicitlyFramed ? p.split(adjacent) : [p]);
  for (const part of parts) {
    const bound = activity(part, body !== sentence, duty, prior, previous);
    if (!bound) return false;
    // A form could be part of applying. Require an explicit third party.
    if (bound === "case" && !/ on (?:our |the )?(?:client|tenant|resident)'s behalf$/.test(body)) return false;
    prior = bound;
  }
  return true;
}

// Scope a fresh request only when both its new subject and the application
// it concerns are explicit. Do not split a conjunction inside a work task.
export function afterActivity(s: string) {
  if (s.length > 500 || !/\b(?:when applying|to apply) for this (?:job|position|role|post)$/.test(s)) return s;
  const split = /,? (?:and|but) (?=you (?:must|should) |please )/.exec(s);
  if (!split || !workActivity(s.slice(0, split.index))) return s;
  const head = s.slice(0, split.index);
  const tail = s.slice(split.index + split[0].length);
  if (/\b(?:CV|LETTER|STATEMENT)\b/.test(tail)) return tail;
  if (head.endsWith(" LETTER") && !/\b(?:CV|STATEMENT)\b/.test(head) &&
      /^please DONOT (?:send|attach|include) one when applying for this /.test(tail)) return tail.replace(" one ", " LETTER ");
  return s;
}
