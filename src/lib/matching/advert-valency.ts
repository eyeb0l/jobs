// A flattened sentence may contain several actions. Resolve a single word
// only when its governor and object describe work. Don't consume the next
// instruction, change the distances between words or modify a writing rule.
const roleStart = /^(?:(?:(?:the|an?|relevant|essential|desirable|previous|excellent|required) ){0,2}(?:skills|experience|knowledge|ability|post holder|job holder|understanding)|you(?:'ll|'re)?|(?:candidates|applicants) (?:must|should) (?:have|be able to)|your (?:role|position|job|responsibilities|duties)|what you(?:'ll| will)|as an? (?:[a-z]+ ){0,3}(?:adviser|officer|manager)|we (?:are looking for|seek) someone|(?:our|the) team (?:requires|needs|expects)|answer|provide)\b/;
const request = /\b(?:no|DONOT|without|now|today|please|kindly|tick|applicants?(?! (?:must|should) (?:have|be able to) )|applying|submit\w*|submissions?|send|upload|attach\w*|enclose|us|interview|shortlist\w*|considered|below|here|demonstrate|prove|show|asked|box(?:es)?|field|message|space|forms?|answers?(?! (?:all |the |customer )+questions\b)|responses?|written|statement|paragraph|assessments?|exercises?|panel|hiring|recruit\w*|e-?mail|(?:a|an) test|(?:your|an|this) application|applications? (?:code|pack|must|should|will|can only|are|received|accepted|rejected))\b/;
const audience = /^(?:to|for|from|by) (?:an? |our |each |all |every |new |senior |non-technical |the |design |service ){0,3}(?:customers?|clients?|staff|tenants?|residents?|colleagues?|teams?|users?|audiences?|management|stakeholders?|patients?|visitors?|others)\b/;
const modifiers = /\b(?:in|on|with|using|through|to|for|at|as|before|after|by|during|within|via|until|alongside)\b/g;
const workplace = /^(?:in (?:plain (?:english|language)|production|(?:client|patient|case) files|python|java)|using (?:javascript|python|java)|to (?:customer problems|our work)|at (?:the )?(?:service|help) desk|on behalf of clients|as part of (?:the|your) (?:job|role))\b/;
const ability = /\b(?:(?:able|ability|confidence|skills) to|(?:you|who|and) can) (?:clearly |effectively )?$/;
const role = /\b(?:you(?:'ll| will)(?: need to)?|your (?:job|role) is to) $/;
const occupation = /\b(?:customers?|clients?|systems?|users?|process|procedures?|services?|products?|plans?|technology|repairs?|business|team)\b/;
const personal = /\b(?:you|your|their|they|me|my|apply|role|job|position|question|criteria|requirements?|availability|salary|interest|reasons?|experience|qualifications?|suitability|opportunity|candidate)\b/;
const technical = /\b(?:develop|maintain|deploy|design|build|debug|monitor|engineer)(?:ing|ed)?(?:,? and (?:design|build|maintain|deploy|develop)(?:ing)?)?(?: (?:cloud|web|desktop|enterprise|software|mobile|secure|scalable|high|availability|native|modern|our|existing|distributed)){0,4} $/;
const support = /^(?:an? )?(?:(?:technical|practical|high[- ]quality|accurate|timely|clear|excellent|customer|and) ){0,4}(?:service|advice|support|help|training|information|expertise)(?: and (?:help|advice|support))? /;
const terms = /\b(?:explain|describe|present|answer|provide|supply|apply|applications?|documents?|evidence|portfolios?|proposals?|statements|files?)\b/g;

export function workplacePredicates(s: string) {
  // A noun followed by a fresh subject can otherwise read as "detail ... you".
  s = s.replace(/\b(attention to|eye for|into the) detail(?= (?:and )?you\b)/g, "$1 XXXXXX");
  if (s.search(terms) < 0 || !roleStart.test(s) || request.test(s)) return s;
  // Timing, an unknown audience or a medium can turn a skill into an
  // application task. Find the last unbound modifier once, even in a list.
  let limit = -1;
  for (const match of s.matchAll(modifiers)) {
    const phrase = s.slice(match.index, match.index + 90);
    if (!audience.test(phrase) && !workplace.test(phrase)) limit = match.index;
  }
  return s.replace(terms, (word: string, index: number) => {
    if (index < limit) return word;
    const left = s.slice(Math.max(0, index - 100), index);
    const end = index + word.length;
    const right = s.slice(end, end + 120).trimStart();
    const work = "X".repeat(word.length);
    if (/^(?:describe|present|explain)$/.test(word)) {
      if (/^(?:how|what|why|which|where)\b/.test(right) && !personal.test(right) &&
          (ability.test(left) || role.test(left) && occupation.test(right))) return work;
      if (/^your (?:reasoning|choices|findings|decisions)\b/.test(right) && (ability.test(left) || left === "you ") &&
          (audience.test(right.split(" ").slice(2).join(" ")) || /(?:,| and) (?:review|document|discuss|share)\b/.test(right))) return work;
    }
    if (word === "answer") {
      const who = right.replace(/^(?:(?:all|the|customer) )+questions (?:raised |we receive )?/, "");
      if (who !== right && (audience.test(who) || /^(?:customers|clients) (?:have|ask)\b/.test(who))) return work;
      if (/\b(?:what you(?:'ll| will) (?:do|be doing)|(?:job|key|your) (?:duties|responsibilities)):? $/.test(left) &&
          /^(?:the )?questions (?:that|which) (?:matter|drive|shape|inform|influence)\b/.test(right)) return work;
    }
    if (/^(?:provide|supply)$/.test(word) && support.test(right)) {
      const receiver = right.replace(support, "");
      const who = audience.exec(receiver);
      if (who && end + 1 + right.length === s.length && /^(?: at (?:the )?(?:service|help) desk)?$/.test(receiver.slice(who[0].length))) return work;
    }
    if (word === "apply" && /\bto $/.test(left) &&
        /^(?:(?:your|our|new|existing|technical|professional|sound|good) ){0,3}(?:skills|knowledge|judgement|understanding|methods|tools|experience)\b/.test(right)) return work;
    if (/^application/.test(word)) {
      if (technical.test(left) || /\bprocess(?:ing)? (?:loan|housing|grant) $/.test(left)) return work;
      if (/\b(?:knowledge|understanding|experience) of (?:the )?$/.test(left) && /^(?:lifecycle|development|architecture|stack|security|performance)\b/.test(right)) return work;
    }
    if (/^portfolio/.test(word) && /\b(?:manag(?:e|ing)|oversee|maintain|lead) (?:a|the|our) $/.test(left) &&
        /^of (?:(?:high|value|client|customer|investment|commercial) ){0,4}(?:accounts|products|services|clients|projects|customers)\b/.test(right)) return work;
    if (word === "evidence" && /\b(?:review|collect|gather|identify|assess|record|examine)(?:ing)? $/.test(left) &&
        /^of (?:risk|fraud|learning|progress|compliance|(?:customer|client) complaints|service improvements)\b/.test(right)) return work;
    if (word === "document" && /^technical requirements\b/.test(right)) return work;
    if (word === "documents" && /\b(?:experience (?:of )?writing|draft) (?:legal|technical) $/.test(left) && (audience.test(right) || workplace.test(right))) return work;
    if (word === "proposals" && /\b(?:draft|prepare) $/.test(left) && audience.test(right)) return work;
    if (word === "statements" && /\b(?:prepare|draft|drafting) (?:monthly account )?$/.test(left) && (/^of work\b/.test(right) || audience.test(right))) return work;
    if (/^file/.test(word) && /\b(?:case|client|patient)(?: records and)? $/.test(left) && /\b(?:record|update|review|identify|maintain) /.test(left)) return work;
    return word;
  });
}
