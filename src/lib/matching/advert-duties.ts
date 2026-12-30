// A duty needs a workplace object of its own. Walk coordinated predicates
// and require a complete match for each, including any recipient. This is
// intentionally narrower than the words used to detect a possible task.
const transfer = /send|email|post|submit|upload|distribute|deliver|issue|forward|provide|circulate|supply|give|write/;
const work = /complete|prepare|check|process|record|enter|draft|maintain|update|arrange|organise|manage|answer|review|keep|resolve|handle|fill in|set up|explain|ask|remove|scan/;
const verb = "(?:" + transfer.source + "|" + work.source + ")";
const nextVerb = new RegExp("(?:, (?:and |then )?| (?:and|then) )(?=" + verb + " )");
const predicate = new RegExp("^(" + verb + ") (.+)$");
const actor = /^(?:as an? (?:employment|careers?|recruitment|training) (?:adviser|advisor|coach|officer|consultant),? )?(?:you(?: will|'ll)|the (?:post holder|successful candidate) (?:will|is to)|your (?:role|job) (?:is|will be) to) (?:also )?/;
const coaching = /^(?:(?:we|advisers(?: in our branches)?) )?(?:assist|help|coach|support|teach|advise) (?:young )?(?:students|pupils|people|clients|jobseekers|learners|school leavers|adults) (?:(?:with|in) (?:writing |preparing |drafting )?|(?:to )?(?:write|prepare|draft|tailor|adapt|put together) )(?:their )?(?:first )?(?:CV(?: and LETTER)?|LETTER|STATEMENT)(?: (?:for|to) (?:local |new |specific )?(?:roles|vacancies|jobs|employers))?$/;
const recipient = / (?:to|for|from) (?:the )?(landlords|customers|colleagues|clients|parents|suppliers|tenants|residents|patients|visitors|users|students|learners|staff|managers|(?:payroll|finance|sales) team|intranet|board|chair|senior management)$/;
const external = /^(?:landlords|customers|clients|parents|suppliers|tenants|residents|patients|visitors|users|students|learners)$/;
const routine = /^(?:daily|weekly|monthly|routine) (?:(?:stock|maintenance|safety|quality|performance|inspection|financial|monitoring) )?(?:forms|reports|returns|checks|records|audit|file|log|paperwork|rota)$/;
const business = /^(?:(?:customer|client|supplier|purchase|sales|stock|bank|finance) )?(?:orders|quotations|invoices|receipts|credit notes|payments|reconciliations|refunds|appointments|bookings|accounts|timesheets|emails|enquiries|procedures|booking confirmations|order updates|joining instructions|meeting papers|minutes|rota|incident reports|password resets|reminder letters)$/;
const correspondence = /^(?:a (?:brief |short )?(?:note|letter)|statements|reports|letters|advice|support|information|updates|questions|presentations|replacement documents|written confirmation of appointments)$/;
const explanation = /^(?:how (?:our |the )?(?:learning |booking )?(?:systems?|platforms?|services?|products?|repairs?) (?:works?|operates?)|what (?:the |our )?system does|what information (?:visitors|customers|clients|students|staff) (?:need|have) to (?:bring|do|provide)(?: with them)?|how to (?:fix|resolve) it|how to (?:operate|use) (?:the|our) (?:equipment|machines?|software|system)(?: safely)?)$/;

// Recognise a skill by its subject and the full topic of the explanation.
// “Explain how you would do the job” can be a request for a written answer.
const skill = /^(?:you (?:can|(?:must|should) be able to)|ability to) (?:explain|describe) /;
const audience = / (?:to|for) (?:our |the |new |non-technical )?(?:visitors|clients|customers|users|patients|teams|colleagues)$/;
function technicalSkill(s: string) {
  const ability = skill.exec(s);
  const task = ability ?? actor.exec(s);
  if (!task) return false;
  const content = s.slice(task[0].length);
  if (!ability && !content.startsWith("explain ")) return false;
  const topic = ability ? content : content.slice("explain ".length);
  const subject = topic.replace(audience, "");
  return explanation.test(subject) || (!!ability && topic !== subject && subject === "your reasoning");
}

function activity(part: string, role: boolean, prior: string) {
  const head = predicate.exec(part);
  if (!head) return false;
  const [, action, tail] = head;
  const who = recipient.exec(tail)?.[1] ?? "";
  const object = tail.replace(recipient, "").replace(/^the /, "");
  if (action === "explain") return (role || !!prior) && explanation.test(object);
  if (action === "answer" && role && /^questions (?:from|raised by) (?:clients|customers|patients|visitors)$/.test(tail)) return true;
  if (action === "ask") return role && /^questions to (?:identify|resolve|get to the root of) (?:a |the )?(?:problem|issue)$/.test(tail);
  if (action === "remove") return !!prior && /^(?:personal|identifying) (?:information|details) from (?:the )?(?:reports|records|minutes) (?:for|intended for) publication$/.test(tail);
  // "Upload them" needs a known antecedent in a workplace task.
  if (action === "scan") return role && /\bforms?\b/.test(prior) && /^(?:the )?(?:documents|forms)$/.test(tail);
  if (action === "upload") {
    if (role && /^scan (?:the )?(?:forms|documents)$/.test(prior)) return /^them to (?:an? |the )?(?:internal|team|office) (?:database|system)$/.test(tail);
    return role && /^(?:invoices|orders|meeting papers|minutes|rota) to (?:an? |the )?(?:internal system|intranet)$/.test(tail);
  }
  if (action === "check" && /^for duplicate (?:orders|invoices|entries)$/.test(tail)) return true;
  if (action === "check" && role && /^that (?:the )?(?:forms|records) are complete$/.test(tail)) return true;
  if (action === "prepare" && /^replies for review by (?:senior )?(?:officers|colleagues|managers)$/.test(tail)) return true;
  if (action === "complete" && /^(?:daily|monthly|weekly|routine) (?:audit|checks?) and make sure (?:each|every) (?:site|building|room) is ready for inspection$/.test(object)) return true;
  if (action === "submit") return !!who && routine.test(object);
  return object.split(" and ").every(noun => {
    if (external.test(who) && correspondence.test(noun)) return true;
    if (routine.test(noun)) return true;
    if (!business.test(noun)) return false;
    if (!transfer.test(action)) return true;
    return external.test(who) || (role || !!prior) && /^(?:booking confirmations|joining instructions|minutes|meeting papers|rota|order updates)$/.test(noun)
      || action === "post" && /^(?:sales|purchase) invoices$/.test(noun);
  });
}

// A job description may list activities as noun phrases. Unlike an
// imperative, each of these must be a complete workplace activity.
const responsibility = /^(?:(?:(?:main|key|your) )?(?:duties|responsibilities|tasks)|(?:(?:essential|previous|relevant) )?experience) (?:includes?|involves?|of) /;
const personnel = /^(?:(?:checking|obtaining|verifying) references|(?:reading|reviewing|shortlisting|screening) (?:CV|applications)|(?:drawing up|preparing|writing) interview questions|(?:filing|keeping|updating) (?:case notes|records)|(?:answering|handling|responding to) (?:telephone|customer|client) (?:calls|queries|enquiries))$/;
const writing = /^(?:drafting|writing|sending|preparing) (?:letters|statements|reports|updates|newsletters) (?:to|for) ([a-z]+)$/;
const hiring = /^we (?:need|are looking for) someone to /;
const staffRule = /^(?:in (?:this|the) (?:post|role|job),? )?(?:you|(?:all )?(?:staff|employees)) (?:must |will |should )?(?:follow|comply with) (?:our|the (?:company|trust|organisation)'s) (?:policy|rules|guidance) on (?:using|the use of) (?:generative )?ai to /;

export function workDuties(sentence: string) {
  if (sentence.length > 350) return false;
  if (technicalSkill(sentence)) return true;
  if (hiring.test(sentence)) return activity(sentence.replace(hiring, ""), true, "");
  if (responsibility.test(sentence)) {
    return sentence.replace(responsibility, "").split(/, (?:and )?| and /).every(item =>
      personnel.test(item) || external.test(writing.exec(item)?.[1] ?? ""));
  }
  if (staffRule.test(sentence)) {
    const task = sentence.replace(staffRule, "");
    return activity(task, true, "");
  }
  if (/^(?:all )?(?:staff|employees|teachers|carers) (?:take part in (?:the|our) (?:[a-z-]+ )?(?:scheme|programme) and )?(?:write|send|give) /.test(sentence)) {
    const task = sentence.slice(sentence.search(/\b(?:write|send|give) /)).replace(/ (?:at the end of (?:the|each) (?:day|shift|week)|every (?:day|week))$/, "");
    return activity(task, true, "");
  }
  const body = sentence.replace(actor, "");
  if (body !== sentence && /^(?:prepare|draft|write) (?:grant|funding|benefit) applications(?: and (?:submit|draft|prepare|write) STATEMENT)? (?:for|on behalf of) (?:clients|customers|residents|charities|service users|community groups)$/.test(body)) return true;
  if (coaching.test(body)) return true;
  if (/^(?:we (?:offer|provide|run)|you(?: will|'ll) (?:manage|run)) (?:an? )?(?:free )?CV writing service(?: for (?:school leavers|students|jobseekers))?$/.test(sentence)) return true;
  if (/^(?:no )?(?:previous )?experience (?:of )?(?:running|managing) CV writing service is (?:necessary|essential|required|desirable)$/.test(sentence)) return true;
  if (/^(?:the|our) team (?:prepares|produces|writes|publishes) (?:reports|publications) in (?:word and )?pdf$/.test(sentence)) return true;
  if (/^you(?:'ll| will) keep each (?:committee |client |monthly )?report to (?:one|two|three|\d+) pages?$/.test(sentence)) return true;
  if (/^(?:the company is|we are) (?:introducing|running|conducting) an anonymous (?:staff|employee|customer) survey$/.test(sentence)) return true;
  let prior = "";
  for (const part of body.split(nextVerb)) {
    if (!activity(part, body !== sentence, prior)) return false;
    prior = part;
  }
  return true;
}

const duties = /^your (?:duties|day|role|work) (?:will )?(?:include|involve)s? /;
const coachingVerb = /\b(?:(?:ask|remind|prompt|help|tell)(?:ing)?|advis(?:e|ing))/;
const helping = new RegExp("^(" + coachingVerb.source + ") (?:the |our )?(school leavers|[a-z]+) (on how to |how to |to )?(.+)$");
const paperwork = /^(?:sign|complete|fill (?:in|out)) (?:(?:the|their|an?) )?(?:(?:appropriate|relevant|necessary) )?(?:(?:consent|registration|claim|application) )?forms?$/;
const helpTask = /^(?:(?:fill (?:out|in)|prepare|complete) their (?:forms|applications)|obtain a reference number|complete the registration process)$/;
const particulars = /^(?:(?:confirm|check|update) their (?:contact|personal) details|(?:provide|supply|submit|show) (?:proof|evidence|a copy) of their (?:identity|address|income|invoice|qualifications))$/;
const meet = /^(?:see|welcome|greet|meet) (?:the |our )?([a-z]+)(?: by appointment)?$/;
const records = /^(?:check|update|record) their (?:(?:contact|personal) )?(?:details|letters|records|forms)$/;
const booking = /^(?:take payments|check bookings|book (?:follow[- ]up )?appointments)$/;

// “Help” can take a bare infinitive. “Tell” and “advise” here
// require an explanation of how a client completes their task.
function clientLink(verb: string, link: string | undefined) {
  if (verb === "advise") return link === "on how to ";
  if (verb === "tell") return link === "how to ";
  return link === "to " || (verb === "help" && !link);
}

// “You will ask patients to sign” assigns signing to the patient. Resolve
// “them” only through a matching service interaction. Parents may be asked
// to sign on an applicant's behalf, so their role remains ambiguous.
export function clientDuty(s: string) {
  if (s.length > 350 || !coachingVerb.test(s) || /\bparents\b/.test(s)) return false;
  const frame = actor.exec(s) ?? duties.exec(s);
  if (!frame) return false;
  let client = false, nested = false;
  for (const part of s.slice(frame[0].length).split(/, (?:and )?| and /)) {
    const request = helping.exec(part);
    if (request) {
      const [, action, who, link, what] = request;
      if (action.endsWith("ing") !== duties.test(s)) return false;
      const verb = action === "advising" ? "advise" : action.replace(/ing$/, "");
      if (!clientLink(verb, link)) return false;
      const assisted = verb === "help" || verb === "tell" || verb === "advise";
      const learner = assisted && (who === "applicants" || who === "school leavers");
      if (!external.test(who) && !learner && !(client && who === "them")) return false;
      if (!paperwork.test(what) && !particulars.test(what) && !(assisted && helpTask.test(what))) return false;
      nested = true;
      client = false;
    } else if (external.test(meet.exec(part)?.[1] ?? "")) client = true;
    else if (client && records.test(part)) continue;
    else if (booking.test(part)) client = false;
    else return false;
  }
  return nested;
}
