// Distinguish an ambiguous word from an application term by the words
// that govern it. The rest of the sentence, including any other occurrence
// of the same word, stays available to every instruction check.
type Sense = (left: string, right: string) => boolean;
const senses: Record<string, Sense> = {
  // "Apply your skills" and "apply with a CV" are different verbs.
  apply: (left, right) => /\b(?:experience|background) (?:in|of)$/.test(left) && /^(?:them|it|these|this|those)\b/.test(right) ||
    /\b(?:ability|skills|able|confidence) to$/.test(left) && /^(?:these|them|it|this) (?:in|to|across)\b/.test(right) ||
    /\b(?:mastery|expertise|experience) (?:in|of)$/.test(left) && /^(?:and (?:extending|adapting|improving) )?(?:an? |the )?(?:design system|framework|methodology|technique)\b/.test(right) ||
    /\b(?:kubectl|terraform)$/.test(left) ||
    /^(?:(?:your|these|our|their|this|new|existing|novel|innovative|appropriate|technical|professional|sound|good|commercial) ){0,3}(?:knowledge|understanding|judge?ment|learning|improvements|insight|critical thinking|models?|technology|theory|ideas?|techniques?|principles|best practice|expertise|skills|training|ai)\b/.test(right),
  application: (left, right) => /\b(?:web[- ]based|web|cloud|mobile|desktop|database|enterprise|software|saas|housing|payment|credit|loan|grant|scalable|ai|use cases and)$/.test(left) ||
    /\b(?:practical|commercial|technical|scientific)$/.test(left) && /^and (?:potential|business value|use|impact) of\b/.test(right) ||
    /\b(?:data[- ]intensive|data cent(?:re|er)|distributed|multi[- ]threaded)$/.test(left) ||
    /\b(?:understand|experience (?:with|in)|interest in|working with) (?:data|complex)$/.test(left) ||
    /^with (?:rest(?:ful)? )?api (?:endpoints?|integration)\b/.test(right) ||
    /\b(?:monitor|maintain|operate|debug|scale)$/.test(left) && /^(?:and |, )?(?:troubleshoot|optimise|improve|diagnose|in production)\b/.test(right) ||
    /^(&|and)(?: edge)? (?:testing|security|maintenance|development)\b/.test(right) ||
    /^,? and (?:software|hardware|apis|infrastructure)\b/.test(right) && /\b(?:technologies|systems|models|devices),$/.test(left) ||
    /\b(?:its|their|practical|commercial|scientific)$/.test(left) && /^to (?:the (?:world|field) of|real[- ]world|solving|problems in)\b/.test(right) ||
    /^(?:health|performance|architecture|code|development|monitoring|security|engineering|stack|teams?|of (?:emerging |novel |modern |the |leading-edge )?(?:technology|technologies|techniques|methods|ai|models|scientific|analytics|analytical|statistical|engineering|skills|knowledge))\b/.test(right) ||
    /\b(?:new|existing|client)$/.test(left) && /^(?:and|or) (?:features|services|databases|microservices|apis)\b/.test(right) ||
    /^(?:journey|process) (?:has|includes?|consists of) (?:\d+|two|three|four|five) (?:key |main )?(?:steps|stages|parts|interviews)\b/.test(right),
  // Use the business sense only if a customer, product or workplace
  // activity owns the portfolio.
  portfolio: (left, right) =>
    /\b(?:manage|oversee|lead|expand|grow|advance|develop|roadmap for)(?: (?:our|a|the|an|exploratory|high-stakes|research|commercial|existing|investment|client)){0,4}$/.test(left) && /^(?:of (?:work|products|customers|clients)|[,-]|with |across |in )/.test(right) ||
    /\b(?:(?:manage|grow|review|expand|maintain|develop) (?:the|our|a|an existing)|(?:across|within) (?:your|their))(?: (?:investment|loan|brand|business|partner|product|client|customer|property|asset|credit))?$/.test(left)
    || /\b(?:research|investment|loan|business|product|brand|property|asset)$/.test(left) && /^(?:management|strategy|growth|performance|company|companies)\b/.test(right)
    || /^(?:manager|management|strategy|growth|progression|projects|companies|drug discovery)\b/.test(right),
  response: (left, right) => /\b(?:incident|emergency|direct-|rapid|customer service|detection,)$/.test(left) ||
    /^(?:copywriting|times|patterns|quality|metrics|rates|teams?)\b/.test(right),
  sample: (left, right) => /\b(?:maintain|write|develop|writing|maintaining|documentation and|guides?,|tutorials?,)$/.test(left) && /^code\b/.test(right),
  answer: (left, right) => /\b(?:suggesting|proposing|recommending|finding)$/.test(left) && !/^(?:to|for|in|that)\b/.test(right),
  identify: (_, right) => /^(?:new |commercial |business )?(?:opportunities|markets|leads|sales prospects) (?:to|for|across|in)\b/.test(right),
  reference: (left, right) => /\b(?:bringing|using|sourcing)(?: fresh| creative| visual)?$/.test(left) && /^and /.test(right) || /^(?:points?|architecture|data|implementation|guide|library)\b/.test(right),
  video: (left, right) => /^(?:calls?|conferencing|games|editing|production)\b/.test(right) ||
    /\b(?:calls?|calling|e-?mail|phone),$/.test(left) && /^, (?:linkedin|social media|e-?mail|phone)\b/.test(right) ||
    /\b(?:appear|appearing|feature|featuring|presenting|starring) in (?:our|in-app|training|promotional|educational|marketing)$/.test(left),
  form: (_, right) => /^(?:an? |the )?(?:integral |key |essential |important )?part of\b/.test(right),
  document: (_, right) => /^(?:learnings|findings|progress|incidents|actions taken|workflows?|processes|outcomes|data sources|design decisions)\b/.test(right),
  proposal: (left, right) => /\b(?:team|agency|colleagues|clients) to deliver$/.test(left) && /^(?:that|which) .{0,55}\bclient/.test(right) || /\b(?:commercial|scientific|sales|funding|business|tender)$/.test(left) &&
    /^(?:and (?:roi|reports?|quotes?|budgets?|presentations?)|for (?:our |the )?(?:customers|clients|partners))\b/.test(right),
  one: (left, right) => /\b(?:teams?|customers|clients|colleagues|stakeholders) on$/.test(left) && /^side,? .{0,90}on the other\b/.test(right),
  doc: (_, right) => right.startsWith("-first"),
  anonymous: (_, right) => /^(?:mode|feedback|surveys?)\b/.test(right),
  yourself: (left, right) => /\b(?:take|taking)$/.test(left) && /^(?:too )?seriously\b/.test(right),
  through: (left, right) => /\b(?:development|design|manufacturing|planning|research|prototyping|production)$/.test(left) &&
    /^to (?:final )?(?:testing|delivery|deployment|production|sales|marketing|release|launch|completion|manufacturing)\b/.test(right),
  consent: (_, right) => /^-based (?:data|research|tracking|marketing)\b/.test(right),
  explain: (left, right) => /\b(?:investigations?|analysis|reports?|charts?|insights?|metrics) (?:that|which)$/.test(left) && /^(?:what|how|why) /.test(right) ||
    /\byou can$/.test(left) && /^what happens (?:to|between|when) /.test(right),
  say: (left, right) => /\byou can$/.test(left) && /^what (?:won|worked) and /.test(right),
  tell: (left, right) => /\b(?:metrics|logs|traces|figures|data|results)$/.test(left) && right.startsWith("us "),
  state: (left, right) => /^-of[- ]the[- ]art\b/.test(right) || /\b(?:the|current|future|present)$/.test(left) && /^of (?:the |our )?(?:art|code|codebase|market|industry|business|system)\b/.test(right),
  sign: (left, right) => /^-ups\b/.test(right) || /\b(?:optimise|improve|increase|lift|drive|reduce|user|single)$/.test(left) && /^-(?:up|in|on)\b/.test(right),
  page: (left, right) => /\b(?:build|publish|develop|design) (?:a|the)$/.test(left) && /^that /.test(right) ||
    /\bwhen a$/.test(left) && /^(?:loads?|looks?|feels?|needs?|performs?)\b/.test(right),
  bot: (_, right) => /^(?:traffic|detection|management|protection|mitigation)\b/.test(right),
  email: (_, right) => /^(?:security|marketing|campaigns?|automation|deliverability)\b/.test(right),
  give: (left, right) => /\b(?:you|they|customers|partners)$/.test(left) && /^us (?:a|the) (?:opportunity|chance) to /.test(right),
  list: (_, right) => /^(?:building|segmentation|management|view)\b/.test(right),
  write: (_, right) => /^(?:(?:and )?(?:good|clean|efficient|secure|maintainable|testable|scalable|production[- ](?:grade|ready)|well[- ](?:structured|documented|tested)|readable|robust|reliable),? ){1,6}code (?:that|and|to|for|using|in|with)\b/.test(right),
  respond: (left, right) => /\bwe (?:aim to|endeavou?r to|try to|will|are (?:not |un)able to)$/.test(left) && /^to (?:every|all) (?:applicants?|candidates?|applications?)\b/.test(right),
  bring: (left, right) => /\bwhat you(?:'ll| will)$/.test(left) &&
    /^(?::|ideally|(?:at least )?(?:\d+|one|two|three|four|five)\b.{0,18}\byears?\b)/.test(right),
  availability: left => /\b(?:hiring team|staff|product|resource|stock|service|system|high)$/.test(left),
};
const terms = new RegExp("\\b(?:" + Object.keys(senses).join("|") + ")(?:s|ing)?\\b", "g");
const direct = /\b(?:SEND|return|show|present|email|proof of|evidence of|require[ds]?|need(?! to work )|please|complete|applying|shortlist|without|only|refuse|accept|share|bring|give|tell us|link to|must|should|quote|state|enter|attach|upload|submit|DONOT|no)\b[^,|]{0,64}$/;
const governed = /\b(?:must|should|compulsory|mandatory|obligatory|to be (?:considered|included|sent|attached|uploaded)|when applying|to apply|before applying|(?:are |is |will be )?(?:not )?(?:accepted|allowed|permitted|rejected|considered|required|essential|needed|requested))\b/;

const direction = /\b(?:applicants?|candidates?|CV|LETTER|STATEMENT|apply|SEND|application|submission|please|show|share(?! (?:ideas|knowledge|insights)\b)|attach|bring(?! (?:new|fresh|innovative)[ ,])|link|require[ds]?|essential|provide|must|should|need to|upload|example of|mandatory|obligatory|compulsory|requested|necessary|needed|obligation|demand|expected|shortlisting)\b/;

export function workplaceTerms(s: string) {
  // A missing link between two things denotes a connection. Keep actual
  // omissions, such as "applications missing a link to your portfolio".
  if (s.includes("missing link")) s = s.replace(/\b(?:a|the) missing link between\b/g, "a bridge between");
  if (s.search(terms) < 0) return s;
  let hasDirection: boolean | undefined;
  return s.replace(terms, (word: string, index: number) => {
    const key = Object.hasOwn(senses, word) ? word : word.replace(/(?:s|ing)$/, "");
    const left = s.slice(Math.max(0, index - 88), index).trimEnd();
    const right = s.slice(index + word.length, index + word.length + 120).trimStart();
    // A portfolio described as experience is not itself an instruction.
    // Preserve any explicit request, including one after the noun.
    const description = key === "portfolio" && /^(?:showcasing|demonstrating|of live |that shows )/.test(right) && !(hasDirection ??= direction.test(s));
    // "Application of editorial standards" and "ability to explain
    // why a process works" describe the job, even beside a writing skill.
    if (key === "application" && /\b(?:understanding and|consistent|practical|correct|effective)$/.test(left) &&
        /^of (?:(?:our|the|[a-z]+'s) )?(?:(?:writing|editorial|legal|research|publication|professional|technical),? (?:and )?){0,4}(?:standards|guidelines|policies|procedures|rules|legislation)\b/.test(right)) return "WORK";
    if (key === "explain" && /\b(?:ability to|you can|and can)$/.test(left) &&
        /^(?:why (?:an?|the) [a-z-]+ (?:should |will |might )?(?:works?|fails?)|which (?:changes|features|improvements) (?:are|will|should))\b/.test(right)) return "WORK";
    if (key === "explain" && /\b(?:ability to|you can|and can)$/.test(left) &&
        /^(?:what|which|why|how|where|the)\b/.test(right) && !direction.test(left) && !direction.test(right)) return "WORK";
    if (!description && !senses[key]?.(left, right)) return word;
    // These senses have an explicit subject and complement. A modal
    // inside the complement need not govern the verb ("logs tell us
    // what we should change", "don't take yourself too seriously").
    if (key === "yourself" || key === "tell" || key === "explain" || key === "say" ||
        (key === "response" && /\bdirect-$/.test(left) && /^copywriting\b/.test(right))) return "WORK";
    if (key === "application" && /\bexperience (?:in|of|with) (?:[\w/-]+ ){0,6}(?:saas|data-intensive|distributed|multi-threaded)$/.test(left)
        && (!right || /^(?:software|solutions)(?:\/\w+)?$|^(?:is )?(?:required|essential|desirable)$/.test(right))) return "WORK";
    if (key === "application" && /\bexperience (?:(?:of|in) )?(?:building|maintaining|writing|developing|designing|testing|reviewing) (?:software|mobile|web|desktop|enterprise)$/.test(left)
        && (!right || /^(?:in [a-z+#-]+ )?(?:is )?(?:required|essential|desirable)$/.test(right))) return "WORK";
    if (direct.test(left) && key !== "form" && key !== "consent") return word;
    // A duty ending in "software" can be followed by "Applications
    // composed by ..." or a rejection rule for the actual application.
    if (key === "application" && /\b(?:composed|drafted|generated|written|discarded|binned|disqualified|by hand)\b/.test(right)) return word;
    if (governed.test(right)) return word;
    return "WORK";
  });
}
