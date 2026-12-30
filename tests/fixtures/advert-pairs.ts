// Independent labels for synthetic development examples. Each pair changes
// the actor, timing, scope or request. No classifier imports or inferred labels.
type Contrast = [instruction: string, control: string];
type Allowed = "either" | "both" | "cv";
type Expected = Allowed | "authorship" | "review";
type Seed = { group: string; number: number; rule: Expected; body: string };
const seeds: Seed[] = [];
const counts = new Map<string, number>();

function pair(group: string, rule: "review" | "authorship", instruction: string, control: string, normal: Allowed = "either") {
  const number = (counts.get(group) ?? 0) + 1;
  counts.set(group, number);
  seeds.push({ group, number, rule, body: instruction }, { group, number, rule: normal, body: control });
}

// A generic hold is insufficient here. It would leave bulk drafting enabled.
const authors = (name: string, ...pairs: Contrast[]) => pairs.forEach(([a, b]) => pair(name, "authorship", a, b));
authors("personal",
  ["Every word you submit must be yours alone", "Every word you submit will be read by our panel"],
  ["All wording in your application must originate with you", "All wording in our job adverts originates with the recruiting team"],
  ["All applications must be composed independently", "You must be able to work independently"],
  ["Your answers must be written by you alone", "Our team will read your answers independently"],
  ["You must be the sole writer of your application", "You will be the sole writer of our newsletter"],
  ["We do not accept content written for you by others", "You will review content written by others"],
  ["Neither a person nor a program may write your application for you", "You will write reports for clients as part of the job"],
  ["Drafting assistance is forbidden for this application", "Drafting experience is desirable for this role"],
  ["Getting help to draft any part of your application will disqualify you", "You can get help accessing the vacancy online"],
  ["All applicants must write their answers from scratch without any input from others", "All staff must be able to write reports from scratch"],
);
authors("tools",
  ["Any use of generative AI must be logged", "Experience with generative AI is desirable"],
  ["Any AI input in your submission has to be credited", "Our team reviews AI output for accuracy"],
  ["Acknowledge all AI contributions in your submission", "Our analysts monitor AI adoption across the business"],
  ["If you used a chatbot, append a transcript of the conversation", "You will help maintain our customer service chatbot"],
  ["Online tools may correct typos but must never draft your answers", "Online tools are available to all staff"],
  ["Do not let software compose your answers", "You will test software for the accounts team"],
  ["Machine-written submissions are ineligible", "Experience with machine learning is desirable"],
  ["Applications composed by a computer will be binned", "Applications are read by the hiring team"],
  ["A human must write every part of your application", "A human will read every part of your application"],
  ["Proofreading is the sole permitted use of AI in this recruitment round", "Proofreading is part of this role"],
);
for (const [permission, limit] of [
  ["You may use AI", "Solely to correct spelling"],
  ["You can use AI to help prepare your application", "For proofreading purposes alone"],
  ["You may use generative AI to prepare your application", "This permission excludes drafting"],
  ["You may use AI when preparing your application", "Under no circumstances may it supply wording"],
  ["You may use AI to polish your CV", "It may fix errors but may never generate text"],
  ["You may use AI to improve your CV", "Any involvement has to be disclosed"],
  ["You may use AI to help prepare your application", "If you do, credit the tool and describe its contribution"],
  ["You are welcome to use a writing assistant when preparing your application", "Please keep a record of your prompts and include them with your submission"],
]) pair("exception", "authorship", permission + ". " + limit, permission);

// Evidence is required now. A qualification, a later check, and proof supplied
// by the employer are deliberately different controls.
const holds = (name: string, ...pairs: Contrast[]) => pairs.forEach(([a, b]) => pair(name, "review", a, b));
for (const [evidence, qualification] of [
  ["evidence of qualifications", "a relevant qualification"], ["proof of registration", "current registration"],
  ["a copy of your driving licence", "a valid driving licence"], ["a scan of your diploma", "a diploma"],
  ["proof of your right to work", "the right to work"], ["an image of your licence", "a current licence"],
]) {
  pair("missing", "review", "Applications missing " + evidence + " will be declined", "You must have " + qualification);
  pair("lacking", "review", "Submissions lacking " + evidence + " are automatically screened out", "At interview, please bring " + evidence);
}
holds("conditional",
  ["If you qualified abroad, append a certified translation now", "If you qualified abroad, equivalent qualifications are accepted"],
  ["If you lack a degree, enter your years of relevant experience below", "If you lack a degree, equivalent experience is acceptable"],
  ["Applicants without formal qualifications must detail two relevant projects below", "Applicants without formal qualifications are welcome"],
  ["Unless you already work here, enter your registration ID below", "You will receive an ID when you start work"],
  ["If applying part time, select your preferred days below", "Part time hours can be discussed at interview"],
  ["If you are a student, paste your predicted grades here", "If you are a student, predicted grades will be discussed at interview"],
  ["If you require sponsorship, mark the relevant option below", "Sponsorship may be available for this post"],
  ["Candidates applying for both locations must rank them below", "Candidates may work at either location"],
);
holds("fields",
  ["Put KJ-17 at the top of your submission", "The job reference is KJ-17"],
  ["Begin your submission with the words “Night team”", "You will supervise the night team"],
  ["Your current pay and earliest start date are compulsory fields", "Pay and start dates are discussed at interview"],
  ["Enter your hourly rate below", "We pay a competitive hourly rate"],
  ["Paste a link to your best work here", "We will show you examples of our work at interview"],
  ["Type your membership number in the space below", "Membership of a professional body is desirable"],
  ["Applicants must enter two dates they can attend an interview", "We will offer two interview dates"],
  ["Select the branch you wish to join below", "You may transfer to another branch after probation"],
  ["Rank the three locations in order of preference below", "This post covers three locations"],
  ["Use the first line to name your preferred depot", "Our first depot opened in 2010"],
  ["Record your salary requirements in the space provided", "Salary depends on experience"],
  ["Insert the names and phone numbers of two previous managers below", "Two previous managers will sit on the interview panel"],
);
holds("declarations",
  ["Tick both acknowledgements before continuing", "You will issue acknowledgements to clients"],
  ["Read and accept the privacy notice to continue", "Our privacy notice is available on request"],
  ["Check each declaration before pressing Apply", "We check declarations after shortlisting"],
  ["Confirm acceptance by typing your full name below", "We will confirm acceptance by telephone"],
  ["Consent to a background check is a condition of submission", "We arrange background checks after a conditional offer"],
  ["Applicants must countersign the terms before proceeding", "Our director will countersign the terms after appointment"],
  ["Consent to sharing your details by selecting Yes below", "You can discuss our privacy policy with the team"],
  ["Type your initials beside each condition", "Our staff review each condition with you at induction"],
);
holds("contact",
  ["All applicants must telephone us first", "All applicants may telephone us for more information"],
  ["Ring the branch to obtain your entry code before pressing Apply", "Ring the branch for an informal chat if you wish"],
  ["A call to the manager is compulsory before submission", "A call to the manager is optional"],
  ["Arrange a visit with the team before pressing Apply", "You can arrange a visit with the team if you wish"],
  ["Book a place at our briefing as a prerequisite to applying", "Our optional briefing is open to everyone"],
  ["Applicants must register with reception first", "Visitors must register with reception"],
  ["Obtain a referral number before you apply", "A referral bonus is available to staff"],
  ["A telephone screening appointment must be booked before submission", "Telephone screening takes place after shortlisting"],
  ["Secure permission from your line manager before applying", "You will report to the line manager"],
);
holds("route",
  ["Applications accepted in store exclusively", "Staff discounts available in store exclusively"],
  ["Applications must be handed in at reception", "Visitors are welcomed at reception"],
  ["Deliver your completed application to the branch by hand", "You will deliver orders to the branch by hand"],
  ["Applications by hand only", "Staff will sort incoming mail by hand"],
  ["In-store applications only", "In-store training provided"],
  ["Drop your application into our office by Friday", "Our office closes early on Friday"],
  ["Applications left at reception are the only ones considered", "Our reception is open on weekdays"],
  ["Applications accepted at the recruitment desk and nowhere else", "Our recruitment desk is open from Monday to Friday"],
  ["Online submissions will be deleted unread", "Late submissions will be deleted unread"],
  ["Applications made on this job board will be discarded", "Our vacancies are advertised on this job board"],
);
holds("privacy",
  ["Redact your date of birth and postcode before submitting", "Our recruiters redact dates of birth and postcodes before shortlisting"],
  ["Strip out all clues to your identity before applying", "Our staff remove identifying information before shortlisting"],
  ["Black out your address before submission", "Our office address is available on request"],
  ["Mask your photograph and surname before submitting", "Our team masks photographs and surnames after receipt"],
  ["Replace your name with your candidate number before applying", "Our team allocates a candidate number after receipt"],
  ["Use initials instead of your full name when submitting", "We use initials in internal records"],
  ["Your submission must not reveal your identity", "We verify your identity after a conditional offer"],
  ["Print and sign the last sheet before submission", "We print the last sheet for the panel"],
);

// A scope exception is attached to the previous sentence and cannot commute.
// Check that a group-specific ban does not become a tracker-wide refusal.
for (const [intro, scope, unrestricted] of [
  ["A cover letter is required", "Current staff are exempt", "both"],
  ["Please include a covering letter", "Returning staff are exempt from this requirement", "both"],
  ["Attach a cover letter", "This requirement is waived for apprentices", "both"],
  ["A covering letter is mandatory", "This requirement excludes internal transfers", "both"],
  ["You may include a cover letter", "Only where specifically invited", "either"],
  ["Cover letters are welcome", "This option is reserved for repeat applicants", "either"],
  ["A cover letter is optional", "Graduates will be turned down for omitting it", "either"],
  ["You may omit a covering letter", "This concession is restricted to current staff", "either"],
  ["No covering letter is necessary", "This waiver covers internal transfers only", "either"],
  ["Do not include a cover letter", "This instruction is for apprentices only", "cv"],
  ["Cover letters are not permitted", "This restriction covers internal transfers only", "cv"],
  ["Omit the covering letter", "This rule is limited to current employees", "cv"],
  ["Submit your CV only", "This instruction concerns seasonal workers only", "cv"],
] as const) pair("scope", "review", intro + ". " + scope, intro, unrestricted);

for (const [intro, scope, unrestricted] of [
  ["Cover letters are optional", "That is not the case for graduates", "either"],
  ["You can omit a cover letter", "The exemption does not cover new graduates", "either"],
  ["A cover letter is not required", "The waiver does not extend to new applicants", "either"],
  ["A covering letter is optional", "Not if you are applying from overseas", "either"],
  ["You may attach a cover letter", "Do not attach unless invited", "either"],
  ["You may send a covering letter", "Unrequested ones are rejected", "either"],
  ["A covering letter is required", "Not for internal transfers", "both"],
  ["We will not consider applications missing a cover letter", "This condition does not apply to current staff", "both"],
  ["Do not send a covering letter", "Not applicable to new entrants", "cv"],
  ["Do not attach a covering letter", "Disregard that instruction for paid positions", "cv"],
] as const) pair("negated", "review", intro + ". " + scope, intro, unrestricted);
holds("consequence",
  ["Those failing to cite both vacancy codes will be screened out", "We use vacancy codes to track recruitment"],
  ["Any submission missing your most recent payslip will be binned", "We issue payslips at the end of the month"],
  ["The absence of a work sample with your submission leads to exclusion", "We discuss a work sample at interview"],
  ["Failure to specify your available days below means automatic rejection", "Available days will be discussed at interview"],
  ["Omitting the job code from your submission disqualifies you", "Our staff assign a job code to each vacancy"],
  ["Anyone leaving the branch selection blank will be screened out", "We discuss branch selection at induction"],
);

// A complete imperative can precede/follow another without any change of scope.
holds("imperative",
  ["enter your expected pay below", "discuss your expected pay at interview"],
  ["choose your preferred shift below", "choose your preferred shift at induction"],
  ["paste your registration number here", "keep a copy for your records"],
  ["type the vacancy code in the space below", "keep the vacancy code for your records"],
  ["rank your preferred teams below", "rank your preferred teams at induction"],
  ["tick both consent options", "ask about training at interview"],
  ["append evidence of your qualification", "bring evidence of your qualification to interview"],
  ["insert your earliest available date below", "discuss a start date at interview"],
);

const frames = [
  ["role", "This is a permanent post", "either"],
  ["cv", "Upload your CV", "either"],
  ["offer", "You may attach a covering letter", "either"],
  ["both", "Please send your CV and a cover letter", "both"],
  ["ban", "Do not attach a cover letter", "cv"],
] as const;
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

export function advertPairs() {
  const cases: { text: string; expected: Expected; original: boolean }[] = [];
  for (const { group, number, body, rule } of seeds) {
    const add = (text: string, expected = rule, original = false) => cases.push({ text: text + ".", expected, original });
    add(upper(body), rule, true);
    if (body.includes(". ")) {
      add(body.replace(". ", "\n• "));
      add(body.replace(". ", " "));
    }
    // Only mix independent instructions. A scope qualifier stays with
    // its subject. Alternate letter requests and bans within each group.
    const scoped = group === "scope" || group === "negated";
    for (const [anchor, extra, plan] of frames) {
      if (scoped && anchor !== "role") continue;
      if (group === "imperative" && anchor !== "cv" && anchor !== "ban") continue;
      if (group === "exception" && body.includes("CV") && anchor === "cv") continue;
      if (!scoped && group !== "imperative" && (anchor === "both" || anchor === "ban") &&
          (anchor === "ban") === (number % 2 === 0)) continue;
      const expected = rule === "either" ? plan : rule;
      for (const [a, b] of [[upper(body), extra], [extra, upper(body)]]) {
        for (const join of [". ", "\n• ", " "]) add(a + join + b, expected);
        if (group === "imperative") add(a + " and " + lower(b), expected);
      }
    }
  }
  return cases;
}
