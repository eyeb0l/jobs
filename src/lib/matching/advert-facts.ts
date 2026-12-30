// A line break in a job board description might be a sentence boundary
// or just a wrapped line. To accept a split, recognise both statements.
// Each rule consumes its entire subject, verb, object and adjuncts.
// Unknown words, further conditions and extra objects prevent the split.
const staff = /^(?:we(?:'ll)?|(?:the|our) (?:(?:recruitment|recruiting|hiring|selection|hr|interview) )?(?:staff|team|panel|managers?|reviewers?|recruiters?|assessors?|analysts?)|a human) (?:will |can |may )?/;
const staffAction = /^(?:read|check|monitor|review|discuss|assign|allocate|arrange|perform|issue|offer|use|print|verify|show|confirm|assess|consider)s? /;
const records = /^(?:the |each |your |our |an? |two |all )?(?:(?:branch|interview|appointment|candidate|vacancy|job|staff|background|internal|recruitment) )?(?:declarations?|conditions?|identity|acceptance|checks?|selection|payslips?|dates|times|days|codes?|numbers?|initials|last (?:sheet|page)|vacancies|applications?|answers|CV|work samples?|ai (?:output|adoption))$/;
const time = / (?:after (?:shortlisting|receipt|appointment|probation|an? (?:conditional )?offer)|at (?:interview|induction|the end of the (?:day|week|month))|when you start work|to interview)$/;
const purpose = / (?:with (?:you|the team)|for (?:accuracy|our records|(?:our|the) (?:selection )?panel)|to (?:each (?:applicant|vacancy)|track recruitment)|independently|in internal records|across the business|by (?:phone|telephone|email))$/;

export const workingAlone = /^(?:ability to|you (?:should|must) be able to) work without assistance$/;

export function staffNotice(s: string) {
  return /^(?:(?:our|the) )?(?:staff|recruiters|employees|office|team) (?:must |will )?(?:seek |obtain |get |requires? )(?:permission|consent|approval) (?:before (?:contacting referees|working overtime)|for overtime)$/.test(s)
    || /^(?:our|the) (?:manager|director|team) will (?:counter)?sign (?:your|the) (?:terms|contract|agreement) (?:after appointment|on your first day)$/.test(s)
    || /^(?:we|our (?:office|team)) will (?:only )?contact (?:your )?referees (?:only )?after (?:an? )?(?:conditional )?(?:offer|interview)$/.test(s)
    || /^(?:our|the) (?:interviewers|panel members|recruiters|staff) (?:must|will) (?:declare|disclose) (?:any |their )?conflicts? of interest$/.test(s);
}

function staffStatement(s: string) {
  if (staffNotice(s)) return true;
  if (/^(?:(?:one|two|three|four|\d+) )?(?:(?:previous|hiring|recruitment|senior) )?(?:managers?|directors?|staff members?) will (?:sit on|join) (?:our|the) (?:selection|interview) panel$/.test(s)) return true;
  if (/^(?:our|the) (?:recruitment |hr )?(?:desk|office|team) is (?:open|available) (?:from )?(?:monday|weekdays)(?: to friday)?$/.test(s)) return true;
  const speaker = staff.exec(s);
  if (!speaker) return false;
  const action = s.slice(speaker[0].length);
  const verb = staffAction.exec(action);
  if (!verb) return false;
  const what = action.slice(verb[0].length).replace(time, "").replace(purpose, "");
  if (/^(?:read|review|assess|consider)/.test(action))
    return /^(?:(?:all|your|each|every) )?(?:CV|answers|applications?|conditions?|(?:each|every) part of your application|ai output)$/.test(what);
  if (/^(?:check|verify)/.test(action) && /^(?:your |the )?(?:references|qualifications|right to work|proof of identity)$/.test(what)) return true;
  if (/^show/.test(action)) return what === "you examples of our work";
  return records.test(what);
}

const atWork = /^(?:you(?:'ll| will)|(?:all )?(?:staff|employees) (?:will|must|should)|you (?:must|should)) (?:be able to |help )?/;
const activity = /^(?:report to|supervise|sort|read|review|maintain|manage|write|issue|deliver|test|receive|be (?:the )?(?:sole )?writer of) /;
const workplace = /^(?:(?:our|the|an?) )?(?:(?:night|day|customer service|line|incoming|staff|weekly|team|department|client|company) )?(?:team|manager|mail|newsletter|chatbot|software|content written by others|orders|reports|acknowledgements)$/;
const workContext = / (?:independently|from scratch|by hand|as part of (?:this|the) (?:job|role|post)|(?:for|to) (?:clients|customers|(?:the|our) (?:accounts team|branch)))$/;
function roleStatement(s: string) {
  if (!atWork.test(s)) return false;
  const clause = s.replace(atWork, "").replace(time, "");
  if (/^(?:work|liaise|collaborate|communicate|deal) (?:closely |directly |regularly )?(?:with|alongside) (?:other |our |the )?(?:clients|customers|patients|visitors|departments|staff|teams|suppliers|residents|tenants|service users|colleagues)$/.test(clause)) return true;
  if (clause === "work independently" || /^receive (?:an? )?(?:id|pass|uniform|laptop)$/.test(clause)) return true;
  if (/\b(?:must|should)\b/.test(s) && !s.includes("be able to")) return false;
  if (!activity.test(clause)) return false;
  const object = clause.replace(activity, "").replace(workContext, "").replace(workContext, "");
  return workplace.test(object);
}

const offered = /^(?:(?:an?|the|our) )?(?:(?:staff|online|optional|in-store|referral|office|recruitment|privacy|telephone) )?(?:discounts|briefing|training|bonus|notice|address|sponsorship|tools|screening) (?:(?:is|are|may be|will be) )?(?:available|provided|open|takes place)(?: (?:to (?:everyone|(?:all )?staff)|in store(?: exclusively)?|on request|after shortlisting|for this (?:role|post)))?$/;
const meeting = /^(?:at (?:the |your )?(?:interview|induction),? )?(?:please )?(?:ask about|discuss|choose|rank|bring|show) /;
const topic = /^(?:(?:a|your|the) )?(?:(?:expected|preferred|available) )?(?:pay|salary|teams?|shifts?|days?|start dates?|training|evidence of (?:your )?qualifications?)$/;
const later = /^(?:pay and |your |(?:full|part)[- ]time )?(?:available days|hours|start dates?|predicted grades|salary|pay|training) (?:are|is|can be|will be) discussed (?:at|during) (?:interview|induction)$/;
const courtesy = /^(?:please )?keep (?:a copy|the (?:vacancy|job) (?:code|reference)) for your (?:own )?records$/;
const invitation = /^(?:(?:you|(?:all )?(?:applicants|candidates)) (?:may|can) )?(?:(?:phone|call|ring|telephone|contact) (?:us|(?:the|our) (?:office|team|branch|manager)) for (?:more information|an? (?:informal|confidential) (?:discussion|chat))|arrange a visit with (?:our|the) team)(?: if you wish)?$/;
const assessment = /^(?:every word you submit|applications|your application|CV) (?:will be|are|is) (?:read|reviewed|assessed) by (?:our|the) (?:hiring |recruitment |selection )?(?:staff|team|panel)$/;

const qualification = /^(?:(?:relevant |previous |drafting |writing )?experience|membership of (?:an? )?(?:professional |trade )?body|(?:formal |relevant )?qualifications?|(?:proofreading|writing|editing) (?:skills|experience)) (?:is|are) (?:desirable|essential|preferred|helpful|advantageous)(?: for this (?:post|role|position))?$/;
const alternative = /^if you (?:qualified (?:abroad|overseas)|lack (?:a )?(?:degree|qualification|diploma)|are (?:a )?student),? /;
const equivalence = /^(?:equivalent|alternative) (?:experience|qualifications?|training) (?:is|are|will be) (?:accepted|acceptable|considered)$/;
const access = /^(?:(?:you|(?:all )?(?:applicants|candidates)) (?:can|may) (?:discuss (?:the|our) (?:privacy policy|recruitment process|working hours|benefits) with (?:our|the) team|get (?:help|support) (?:accessing|viewing|reading) (?:the|this) (?:job|vacancy|advert)(?: online)?|work at (?:either|any|both) (?:site|location|branch)s?|transfer to (?:an? |another )(?:site|location|branch) after probation)|an? (?:visit|call|chat)(?: (?:with|to) the (?:manager|team|office))? is optional)$/;
const description = /^(?:(?:this|the) (?:role|post|position|job) (?:covers|includes) (?:two|three|four|five|\d+) (?:branches|locations|sites|offices)|(?:proofreading|editing|writing|drafting|training) is part of (?:this|the) (?:role|post|position|job)|(?:our|the) (?:first |new )?(?:depot|branch|site|office|company) (?:opened|was founded|was established) in (?:19|20)\d\d)$/;
const publication = /^(?:(?:our|the) (?:jobs?|vacancies|posts|positions) are (?:listed|advertised|posted) on (?:this|the) (?:site|job board|website)|(?:all )?(?:wording|text|content) in (?:our|the) (?:job )?(?:adverts|postings|listings) (?:originates with|is written by) (?:the|our) (?:recruiting|recruitment|hiring) (?:team|staff))$/;
const visitor = /^(?:all )?visitors (?:are welcomed?|should report|must register) (?:with|at|to) (?:the )?(?:reception|front desk)$/;

// Preserve the stage on a standalone instruction. "At interview" cannot
// qualify a second action which has been appended to the first.
export function factualStatement(s: string) {
  if (workingAlone.test(s) || staffStatement(s) || roleStatement(s) || offered.test(s) || assessment.test(s)) return true;
  if (/^we offer (?:flexible (?:hours|shifts|working)|hybrid working|paid training)(?: to all staff)?$/.test(s)) return true;
  if (/^(?:work authori[sz]ation is (?:required|essential)|you (?:need|must have) a (?:valid )?work permit|you must pass a security clearance check after appointment|you will check customer consent as part of (?:the|your) (?:role|job))$/.test(s)) return true;
  if (later.test(s) || courtesy.test(s) || qualification.test(s) || access.test(s)) return true;
  if (description.test(s) || visitor.test(s) || publication.test(s)) return true;
  if (alternative.test(s)) {
    const fact = s.replace(alternative, "");
    return equivalence.test(fact) || later.test(fact);
  }
  if (/^(?:applicants|candidates) without (?:formal|relevant|previous) (?:qualifications|experience|training) are welcome$/.test(s)) return true;
  if (/^late (?:applications|submissions) (?:will be|are) (?:deleted|discarded)(?: unread)?$/.test(s)) return true;
  if (meeting.test(s) && (/^at /.test(s) || time.test(s))) return topic.test(s.replace(meeting, "").replace(time, ""));
  if (invitation.test(s)) return /\b(?:may|can|if you wish)\b/.test(s);
  return false;
}
