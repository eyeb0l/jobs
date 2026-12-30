// Both ends must agree on what the worker inspected before it can act.
export const ADVERT_CHECKS = 3;

// Chrome serialises just this function for its isolated world. With no
// arguments it installs a page check. The importer passes plain text
// blocks. The module also exports the request rules below for the
// saved advert. No page content or contact details leave the checker.
export function advertNotices(lines, labels = [], help) {
  function requestLanguage() {
    // Ask what the employer expects the applicant to supply, without needing
    // to know the name of the item. A reply has a speaker and an addressee.
    // Information supplied through a form also has a destination.

    // Neither “in the field” nor “to form a view” identifies a form control.
    const place = /\b(?:in|on|into|under|using|to|beside|next to|out of|from) (?:the|an?|each|our|your|their|that|this) (?:(?:small|little|text|comments?|subject|message|first|last|second|details?|upload|separate|additional|employer|application) )?(?:box|(?:text|comments?|message|additional|application|details?|upload) field|field (?:below|above|provided|marked|labelled|called)|space (?:below|provided|beside|marked)|heading|subject line|sheet|drop[- ]down|file ?name|tab|form|attachment|inbox|subject|upload|flysheet)\b/;
    const submission = /\b(?:(?:in|with|alongside|on|as part of) (?:the|your|their|each|this|every) (?:reply|response|message|submission|application(?! process| stage| form)|entry|answers?)|(?:when|before) (?:you )?(?:apply|applying|click apply|send(?:ing)?|submit(?:ting)?))\b/;
    const question = /\b(?:why|how|which|where|what|whether|who|if you|when you|about a time|yourself|yes or no)\b/;
    const owned = /\b(?:you|your|yours|yourself|their|themselves|us)\b/;
    const details = /\b(?:dates?|times?|preferences?|hours?|days?|area|licence|choice|code|details|contact information|names?|initials?|costs?|numbers?|answers?|vacancy|interests?|statement|permission|referee|identity|identifying|candidate|personal)\b/;
    const material = /\b(?:notes?|examples?|illustrations?|explanations?|ideas?|lines?|account of|reports?|copies|summary|breakdown|links?|piece|list|evidence|clips?|videos?|photos?|photographs?|images?|samples?|recordings?|narrations?|proof|questionnaires?|proposals?|signatures?|recommendations?|pictures?|scans?|quotes?|quotations?|exercises?|files?|documents?|paperwork|reference|attachment|costing|profile|transcripts?|translations?|entry|form|message|application)\b/;

    // Keep the person asking separate from the owner of the material.
    const demand = /\b(?:we(?:'ll| will)? (?:need|require|want|expect)|we(?:'d| would) (?:like|welcome|appreciate)|we(?:'re| are) (?:after|asking for|keen)|let us (?:have|see)) (?:to (?:see|hear|read|have) )?/g;
    const obligation = /\b(?:applications?|entr(?:y|ies)|replies|reply|responses?|submissions?|answers?|documents?|files?|attachments?|messages?|subjects?|bids?|proposals?) (?:(?:(?:that |which )?(?:we (?:get|receive)|you (?:send|provide|submit|upload|attach))|for (?:[a-z'-]+ ){0,4}[a-z'-]+) )?(?:must|should|needs? to|have to|has to|DONOT|cannot|won't|will not) /;
    const addressee = /\b(?:would you mind |(?:could|can|would|will) you (?:please )?|(?:we (?:ask|require|expect|want|invite)|we(?:'d| would) like|we(?:'re| are) asking) (?:that )?(?:you|(?:all )?applicants|candidates|everyone) (?:to )?|(?:you|(?:all )?(?:applicants|candidates)) (?:must|should|need to|have to|are (?:to|required to|asked to|expected to)) |(?:please|kindly|remember to|be sure to|make sure (?:that )?you|DONOT forget to) )/g;

    const command = /^(?:submit|choose|pick|select|rank|tick|spell out|enter|paste|type|supply|attach|upload|mention|summari[sz]e|enclose|indicate|specify|describe|outline|address|record|state|name|say|list|answer|declare|disclose|return|initial|sign|insert|append|title|label|quote|mark|detail|identify|highlight|circle|nominate|write|confirm|fill in|reply|respond|set out|explain|reserve|book|show|give|put|include|keep|save|pop|send|drop|make|create|add|start|open|provide|tell|talk|leave out)\b/;
    const selection = /^(?:pick|choose|select|rank|specify|nominate|mark|indicate|state|tick|make (?:it )?(?:clear|obvious))\b/;
    const offered = /\b(?:which|whether|either|first|second|prefer(?:ence|ences)?|your (?:preferred|choices?|options?)|what|why|where|how|you(?:'d)? want|you (?:can|could|would|are able to) (?:work|attend|start|travel|do|commit)|dates?|patterns?|(?:yes|true) or (?:no|false))\b/;
    const routeVerb = /^(?:register|enrol|reserve|book|drop|pick up|post|pop|download|visit|start|send|e-?mail|return|come|take|collect|deliver|hand in|go through)\b/;
    const route = /\b(?:a message|(?:your|a|an) (?:[a-z-]+ ){0,2}(?:application|details|response)|in person|(?:by|via|over the) (?:phone|hand|post)|(?:to|at) (?:the|our) (?:branch|store|office)|portal|site|website|(?:recruitment |information |application )?pack|closing date|deadline)\b/;
    const late = /\b(?:interviews?|if we meet|induction|assessment centre|(?:practical|written|selection) test|(?:first|your first) day|on the day of|(?:after|following) (?:an? )?(?:conditional )?offer|(?:if|once|when) (?:you(?:'re| are) )?(?:invited|successful|shortlisted|appointed)|once you start)\b/;
    const optional = /\b(?:on (?:their|[a-z ]{1,20}'s) behalf|for (?:their|your) records|on behalf of|need not|no need|we (?:DONOT|won't|will not) (?:ask|require|expect)|DONOT (?:need|have) to|if you (?:need (?:any )?(?:help|support|assistance)|have (?:any )?questions|wish)|feel free to|you are welcome to)\b/;
    const cue = /\b(?:apply|applying|applications?|entries|entry|submission|reply|response|please|kindly|we|you|should|your|their|important|everyone|applicants|candidates|us|supply|would be|before|when|(?:is|are) (?:expected|essential|necessary|needed|required)|must|needs? to|has to|have to)\b/;
    const evidence = /^(?:(?:a|an|one|two|three|the|your) (?:[a-z-]+ ){0,4})?(?:notes?|examples?|illustrations?|explanations?|ideas?|piece|description|evidence|recordings?|copies|statements?|accounts? of|transcripts?|translations?)\b/;

    // Before checking whether the preceding words constitute a complete
    // duty, look for a possible direction, speaker, subject or list item.
    const opening = /^(?:please|kindly|a|an|one|the|each|every|all|our|your|you|we|it|its|it's|to apply|to be considered|to get|when|for this|could|would|no|DONOT|have|get|text|click|press|hit|account for)\b/;
    function startsRequest(s) {
      return command.test(s) || routeVerb.test(s) || opening.test(s);
    }

    // An imperative can be a job duty. Require the recipient or object of
    // the request itself. Qualifiers about the applicant can come later.
    // A post can be the job itself. Recognise role descriptions, but
    // keep "post title deeds to us" and unfamiliar postal instructions.
    const jobPost = /^post(?:$|-[a-z0-9]|:| (?:holders?|office|room|title|type|number|no|ref|of|based|available|is|will|includes?|currently|classification|advertised|covered by|supported by|open to|to (?:be|commence))\b| \d+(?:$|[,:-]| (?:is|will)\b)| (?:reference|details)(?:$|:| (?:[a-z]{1,5}[-/]?\d+|can|are|will|may|is)\b))/;
    const mail = /\b(?:(?<!reports )to (?:us|the|our|your)|your|addressed|deadlines?|closing date|before|by (?:post|hand|recorded|registered|first|second)|copies|samples?|examples?|evidence|forms?|documents?|certificates?|paperwork|applications?)\b/;
    const browsing = /^visit (?:our|the) (?:[a-z-]+ )?(?:site|website|portal) (?:for (?:(?:further|more) )?information|(?:and|to) (?:find out|learn|read) more|to view details of)\b/;
    const destination = /\b(?:apply|applying|applications?|book|submit|register|download|complete|upload|deadline|closing date)\b/;
    const prompts = /^(?:select your|rank|mark|tick|quote|open your|initial|save|send us|submit|upload|attach|put|include|drop|enclose|spell out|enter|supply|indicate|disclose|name|add) /;
    const addressing = /^(?:tell (?:the|our) (?:manager|panel|team)|give (?:a|an)|talk us through|show us|spell out|leave out|make (?:it )?(?:clear|obvious)|make sure (?:that )?(?:we|your|it))\b/;
    const specifiesReply = /\b(?:below|the following|your answer|your response|in writing|points? raised|items? listed)\b/;
    const supply = /^(?:supply|provide|enclose|attach|name|answer|outline|give|record|summari[sz]e|list|sign|return|create)\b/;
    const answer = /\b(?:you|your|yourself|us|the following|below|about a time)\b/;
    // The board can have its own checked yes/no sponsorship control.
    // A separate direction to report a status or expiry is extra work.
    const report = /^(?:state|declare|disclose|report|confirm|indicate|specify|give|supply|provide|record|include|write(?: down)?|enter|tell us) /;
    const workStatus = /^(?:your (?:current )?(?:immigration status|(?:uk |work )?visa|passport|work permit|right[- ]to[- ]work|sponsorship)|(?:(?:your|any) need for|(?:if|whether) you (?:will |would |currently )?(?:need|require)) (?:a )?(?:(?:(?:work )?visa )?sponsorship|work permit|(?:work )?visa))\b/;
    const expiry = /^(?:the date (?:on which )?|when )your (?:[a-z-]+ ){1,3}(?:expires?|runs? out|is due to expire)\b/;

    function imperative(s, addressed = false) {
      if (/^(?:drop us a line|send us a message) (?:for (?:further|more) information|if you have any questions)$/.test(s)) return;
      if (!destination.test(s) && (browsing.test(s) ||
          /^visit (?:our|the) (?:careers )?(?:site|website) (?:to (?:read|view)|for) (?:the |a )?(?:detailed |full )?job description$/.test(s))) return;
      if (/^(?:start|make|open|save|create) (?:an|your|the) (?:online )?application(?: (?:online|here|below|now|today|in minutes|and return later|using the button below)){0,2}$/.test(s)) return;
      // “Post holder” and “Post Office clerk” have no route. Look for
      // evidence in the object, never the word that supplied the verb.
      const via = routeVerb.exec(s);
      if (via) {
        const object = s.slice(via[0].length).trimStart();
        if (via[0] === "post") {
          if (!jobPost.test(s) || mail.test(object)) return "delivery";
        } else if (route.test(object)) return "delivery";
      }
      if (/^quote (?:the )?(?:word |code |reference )?\S+ (?:when|on|if|in) (?:getting in touch|calling|responding|applying|contacting|your)\b/.test(s)) return "response";
      if ((selection.test(s) && offered.test(s)) || /^write (?:either |yes |no )/.test(s)) return "response";
      if (report.test(s)) {
        const detail = s.replace(report, "");
        if (workStatus.test(detail) || expiry.test(detail)) return "response";
      }
      if (/^(?:click|press|hit) /.test(s) && /\b(?:and|then) (?:choose|select|pick|enter|write|mark|tell|say|state)\b/.test(s)) return "response";
      const action = command.exec(s);
      if (!action) return;
      if (addressing.test(s) && (question.test(s) || owned.test(s))) return "response";
      if (place.test(s) || submission.test(s) || /\b(?:your|a) (?:[a-z-]+ ){0,2}(?:entry|application|response|message|reply|submission)\b/.test(s)) return "response";
      // "Name badges" and "Quote for repairs" have no requested object.
      const object = s.slice(action[0].length + 1);
      if (addressed && specifiesReply.test(object)) return "response";
      if (/^(?:attach|enclose|upload) (?:something|anything) you\b/.test(s)) return "response";
      const direct = addressed && answer.test(object);
      if (direct && question.test(object)) return "response";
      if ((prompts.test(s) || direct || (addressed && supply.test(s))) &&
          (material.test(object) || details.test(object))) return "response";
      if (/^(?:pop|put|send) (?:us |me )?(?:your|the|an?|one|two|these|three|\d+) /.test(s) &&
          / (?:in|to|with) (?:us|(?:the|our|your) \S+)\b/.test(s)) return "delivery";
    }

    const attributes = /^(?:contain|show|indicate|give|include|demonstrate|specify|say|read|come|mention|state|make clear|explain|detail|highlight|bear|carry|open in|be (?:in|editable|signed|approved|marked|addressed|sent|accompanied by)|go forward (?:until|unless))\b/;
    const prefix = /^(?:(?:[0-9]+[):.]?|-|and|also|then|to apply,?) )?(?:(?:please|kindly|simply|also|now|just|first) )?/;
    const openingStep = /\b(?:begin|start|make|open|complete|create) (?:an|your|the) (?:online )?application (?:by (?!the (?:closing date|deadline))|on (?!this (?:site|page))|through |using (?!the (?:apply )?button)|with )/;
    const entry = /\b(?:as part of applying|(?:when|before) (?:you )?(?:apply|applying)|to (?:apply|enter (?:the )?(?:application|selection|recruitment) process))\b/;
    const employer = /^(?:(?:in|as part of) (?:the|this|your) (?:role|job|duties|post)|(?:experience|knowledge|understanding|ability|(?:recognised|relevant) qualification) (?:of|in|with|to))\b/;

    // New evidence can stop an otherwise ordinary application. Bound the
    // distance between signals so unrelated sections of a long advert cannot
    // supply a subject and an object for the same request.
    function additionalRequest(s) {
      if (s.length > 220) return;
      const body = s.replace(prefix, "").replace(/^(?:DONOT (?=leave out)|it's (?:important|essential|necessary) to |(?:before|when) [^,]+, )/, "");
      const atEntry = entry.test(s);
      if (!atEntry && !cue.test(s) && !command.test(body) && !routeVerb.test(body)) return;
      if (optional.test(s) || employer.test(s)) return;
      const recruitment = /\b(?:recruit\w*|selection|assessment|interview|process|panel|candidate|applicants?|applications?)\b/.test(s);
      if (!recruitment && !atEntry && !submission.test(s) &&
          /^(?:every|at the end of each|after each|each) (?:day|shift|month|week|visit|lesson|run|meeting|monday|tuesday|wednesday|thursday|friday)\b/.test(s)) return;
      // Applying by booking an interview is an immediate action, even
      // though the interview itself comes later.
      if (openingStep.test(s)) {
        if (/\b(?:call\w*|text\w*|contact\w*|send\w*|book\w*|choos\w*|select\w*|visit\w*|fill\w*|external|separate|another|system|portal|website|site)\b/.test(s)) return "delivery";
        if (/\b(?:with|using) (?:your|an?|the|this|our)\b/.test(s)) return "response";
      }
      if (atEntry) {
        if (/\b(?:reserve|book|register|telephone|attend|collect|download|compulsory|mandatory)\b/.test(s)) return "delivery";
        if (/\b(?:bring|show|share|supply|present|provide|complete|take)\b/.test(s) &&
            (material.test(s) || details.test(s) || /\b(?:identification|tests?|exercise)\b/.test(s))) return "response";
      } else if (late.test(s) && !submission.test(s) && !/\bto (?:the|our) interview panel\b/.test(s)) return;
      if (/^(?:to (?:find out|learn) more|for (?:more|further) information)\b[^,]*,? (?:please )?visit (?:our|the) (?:careers )?(?:site|website)$/.test(s)) return;
      const intent = imperative(body);
      if (intent) return intent;

      // An application as the subject of an obligation can specify the
      // content indirectly. “Applications will not be reviewed” cannot.
      const about = obligation.exec(s);
      if (about && attributes.test(s.slice(about.index + about[0].length))) return "response";
      if (/\b(?:is|are) (?:needed|required|expected) (?:alongside|together with|in addition to)\b/.test(s)) return "response";
      if (/\b(?:supporting information|statement|submission|answer) (?:must|should|needs? to) (?:cover|address|explain|demonstrate)\b/.test(s)) return "response";
      if (/\b(?:include|give|state|provide|record) (?:the |your )?(?:issue|expiry|expiration) date of\b/.test(s)) return "response";
      if (place.test(s) && (details.test(s) || /\b(?:put|mark|goes|should|make sure|type|enter|opening|reply)\b/.test(s))) return "response";
      if (submission.test(s) && /\b(?:ask|reply|answer|supply|tell|provide|talk|upload|mark|application form|complete|record|agree|permission)\b/.test(s) &&
          !/^we (?:store|process|use|review|keep) (?:the |any )?information you provide (?:in|on) your application(?: securely)?$/.test(s)) return "response";

      for (const hit of s.matchAll(addressee)) {
        const task = s.slice(hit.index + hit[0].length);
        if (!/^(?:can|will) you/.test(hit[0])) {
          const request = imperative(task, true);
          if (request) return request;
        }
        if (routeVerb.test(task) && submission.test(s) && !/\binformal (?:chat|visit|tour|event|open (?:day|evening))\b/.test(task)) return "delivery";
        if (/^(?:could you|would you mind)/.test(hit[0]) && owned.test(task)) return "response";
      }
      for (const hit of s.matchAll(demand)) {
        const object = s.slice(hit.index + hit[0].length);
        if (/^(?:what|how|why|whether|which) you\b/.test(object) && /\b(?:hear|see|read)\b/.test(hit[0])) return "response";
        // "We need a writer who can produce reports" asks for a person.
        // Limit the object to the noun phrase before a purpose or relative.
        const [head] = object.split(/ (?:who|which|with|to|and|that|where|when|you|how|what|why)\b/, 1);
        if (!/^(?:your|their|an?|the|one|two|some|copies|proof|evidence|details|examples|information)\b/.test(head)) continue;
        if (/^(?:your|their) (?:time|ideas|help)$/.test(head) && !/\b(?:for|on|about)\b/.test(object)) continue;
        if (material.test(head) || (details.test(head) && owned.test(object))) return "response";
      }
      if (evidence.test(s) && /\b(?:would be (?:appreciated|helpful)|(?:is|are) (?:expected|necessary|required|needed|essential)|needs? to (?:go|come)|is your entry)\b/.test(s)) return "response";
      if (/\b(?:talk|take|walk|guide|run) (?:us|(?:our|the) (?:panel|team)) through\b/.test(s)) return "response";
      if (/\b(?:an?|one|the) (?:second|additional|extra|separate|other) (?:attachment|upload|document|file|form|application|step)\b/.test(s) &&
          /\b(?:before|also|check|make sure|ask|need|require|include|ensure|send|attach|provide|complete|must|should|expected)\b/.test(s)) return "response";
      if (/\b(?:you|your|applicants?|applications?|applying|submission|candidate|entry|selection|shortlist\w*|those|only)\b/.test(s) &&
          /\b(?:countersign\w*|co-sign\w*|endorse[ds]?|signed (?:by|off)|express permission|bearing .{0,40}signature)\b/.test(s)) return "response";
      if (/\bagree to\b/.test(s) && /\bbefore we (?:can )?(?:accept|consider|process)\b/.test(s)) return "response";
      if (/\b(?:applicants?|candidates?|you) to have (?:spoken|talked|been in touch|met|made contact)\b/.test(s) &&
          /\b(?:we (?:expect|ask|require)|before|first)\b/.test(s)) return "delivery";

      if (/\b(?:log (?:in|into)|(?:set up|create) (?:an?|your) (?:candidate )?account)\b/.test(s) &&
          /\b(?:apply|before|must|need|have to|finish|complete|submit)\b/.test(s)) return "delivery";
      if (/\b(?:ordinary|registered|first[- ]class) (?:post|mail)\b/.test(s) &&
          /\b(?:applications?|entries|forms?|submit|send|return|by|only)\b/.test(s)) return "delivery";
      if (/^(?:to (?:apply|be considered)|to get your name on)\b| (?:when getting in touch|to apply)$/.test(s) &&
          /\b(?:pop|collect|download|send|message|drop|pick up|text|quote|return|post|enrol|book)\b/.test(s)) return "delivery";
    }

    // A negation can govern a job qualification or a claim about a field
    // of research. Prove the complete predicate. In particular "no AI
    // experience needed" and "no AI assistance permitted" share a prefix.
    const expertise = /\b(?:(?:a |an )?(?:degree|background|(?:prior |hands-on |first-hand |previous )?(?:experience|knowledge)|expertise|familiarity) (?:(?:in|of|with) |(?=building|training|developing))(?:(?:working with |building |training |developing )(?:our )?)?FIELD(?: (?:products|models|systems|tools|development|research|engineering))?|(?:any |prior |previous )?FIELD (?:experience|knowledge|expertise))\b/g;
    const profession = /\b(?:an? |another )?FIELD (?:specialist|engineer|researcher|expert|scientist|consultant|developer)\b/g;
    const method = /\b(?:scaling|building|training|testing|improving|developing|optimi[sz]ing) (?:up )?(?:(?:existing|new|bigger|better|larger|more|powerful|FIELD|language) ){0,3}(?:models|systems|datasets|algorithms)\b/g;
    const feedback = /\b(?:integrating|incorporating|adding|embedding) (?:diverse |different |more )?(?:human|expert|user|customer) (?:feedback|experience|perspectives|behaviou?rs|judgement)(?: and (?:experience|perspectives|behaviou?rs|judgement))? (?:into|to|in) FIELD (?:development|research|training|evaluation|design)\b/g;
    function writingBackground(s) {
      if (s.length > 320) return false;
      // Someone checking pupils' work and someone applying for a job can
      // both be addressed as "you". Require the teaching duty, a second
      // writer and a school assignment before ignoring "unaided".
      if (/\b(?:students|pupils|learners|trainees)\b/.test(s)) {
        const task = s.replace(/^(?:you(?:'ll| will)|the post ?holder will) (?:check|ensure|verify|make sure) (?:that )?(?:the |our )?(?:students|pupils|learners|trainees) /, "STUDENTS ");
        if (/^STUDENTS (?:write|complete|prepare|finish) (?:their |the )?(?:course ?work|assignments|essays|homework) (?:unaided|unassisted|independently|without (?:outside |external )?(?:help|assistance))$/.test(task)) return true;
      }
      if (/\bwithout (?:outside |external )?(?:help|assistance)$/.test(s)) {
        const duty = s.replace(/ without (?:outside |external )?(?:help|assistance)$/, "")
          .replace(/^(?:(?:the post ?holder|staff) (?:will )?|you(?:'ll| will) |(?:we require an? )?ability to |(?:you|candidates|applicants) (?:must|should) be able to |the role is to )/, "WORK ");
        if (/^WORK (?:work|diagnoses? faults|solves? problems|supports? customers|prepares? reports|completes? checks)$/.test(duty)) return true;
      }
      if (!/\b(?:ai|artificial intelligence|language models?)\b/.test(s)) return false;
      const field = s.replace(/\b(?:ai|artificial intelligence)\b/g, "FIELD");
      if (/^no FIELD(?: tools?| systems?)? (?:was|were) used to (?:draft|prepare|write|create) this (?:job )?(?:advert|advertisement|posting|description)$/.test(field)) return true;
      const skill = field.replace(/\blanguage models?\b/g, "FIELD").replace(profession, "PERSON").replace(expertise, "SKILL");
      if (/^no SKILL (?:is )?(?:necessary|needed|essential|required)$/.test(skill)) return true;
      if (/^SKILL (?:is(?: (?:helpful|useful|beneficial|desirable),? but)? not|isn't) (?:essential|mandatory|necessary|compulsory|required)$/.test(skill)) return true;
      if (/^(?:you (?:DONOT (?:need|have) to|need not)|we (?:DONOT|won't) (?:ask|require|expect|need) you to) be PERSON(?: or (?:come from|have) (?:an? )?(?:technical|engineering|science|research|retail|e-?commerce|commercial|business) background)?$/.test(skill)) return true;
      if (/^(?:you (?:DONOT|won't) (?:need|require)(?: to (?:have|bring))?|we (?:DONOT|won't) (?:require|expect|need)(?: you to have)?) SKILL$/.test(skill)) return true;
      if (/^we(?:'re| are) not (?:looking for|seeking) PERSON$/.test(skill)) return true;
      if (/^we welcome applications from (?:people|applicants|candidates) (?:with or )?without SKILL$/.test(skill)) return true;
      const business = field.replace(/\b(?:an? )?(?:(?:software|technology|hardware|FIELD) )?(?:consultancy|agency|company|startup|start-up)\b/g, "FIRM");
      if (/^we(?:'re| are) (?:not FIRM|FIRM,? not FIRM)$/.test(business)) return true;
      const research = field.replace(method, "METHOD").replace(feedback, "METHOD");
      return /^(?:we (?:believe|think|expect) (?:that )?)?(?:the )?(?:next |future )?(?:big |major )?(?:leap|progress|breakthroughs?|advances?|improvements?) in FIELD(?: (?:capabilities|performance|research|development|safety|reliability))? (?:won't|will not|does not|doesn't) (?:come|arise|result) (?:just |solely |only )?from METHOD(?: alone)?(?:,? but (?:also )?from METHOD)?$/.test(research);
    }

    // A policy can name the author, the consequences of getting help,
    // a limited permission or the disclosure required of the applicant.
    // The callers normalise tool names to TOOL before matching these roles.
    const author = /\b(?:(?:writer|author) (?:must|should) be (?:you|the applicant)|only human (?:authors?|writers?) (?:are|will be) (?:accepted|allowed|permitted)|original work of (?:the )?(?:person applying|applicant|candidate))\b/;
    const personal = /\b(?:every word|answers?|responses?|text|wording|words?|work|submissions?|applications?|drafts?|declarations?|written content|CV|LETTER|STATEMENT|cv|letters?|statements?|everything you (?:send|submit|SEND|write)) (?:must|should|has to|have to|to) (?:be (?:all |entirely |solely )?(?:yours|your own|their own)|come from you alone|(?:have )?originate(?:d)? (?:with|from) you)\b/;
    const product = /\b(?:forms?|CV|LETTER|STATEMENT|cv|letters?|applications?|submissions?|responses?|answers?|applying|apply|applicants?|candidates?|your entry)\b/;
    const writing = /\b(?:draft(?:ing)?|writ(?:e|ing)|compose|complete|fill in|tell us|prepare)\b/;
    const delegation = /\b(?:in (?:your|the applicant's|the candidate's) own voice|unassisted|unaided|(?:must|may) (?:never|not) be outsourced|(?:refrain from|avoid) (?:getting|seeking|using) (?:any )?(?:outside )?help)\b/;
    const prohibition = /\b(?:DONOT|not|don't|never|no|cannot|avoid|forbidden|banned|prohibited|without|won't)\b/;
    const sanction = /\b(?:discarded|binned|thrown out|screened out|eliminated|excluded|disqualif\w*|reject(?:s|ion|ed)?|voids?|invalidat\w*|ineligible|removed from (?:the (?:process|shortlist)|consideration)|rule[ds]? (?:you|them|an? applicant) out)\b/;
    const involved = /\b(?:us(?:e[ds]?|ing) (?:of )?(?:(?:an?|any|generative|large) ){0,3}TOOL|(?:by|with|rel(?:y|ies|ied|ying) on|(?:reads?|sounds?) like) (?:an? )?TOOL|TOOL[- ](?:generated|written|drafted|assisted|assistance|input|use))\b/;
    const generated = /\b(?:(?:(?:machine|auto)[- ]|TOOL[- ])?generated|synthetic) (?:prose|text|content|material|words?)\b/;
    const otherWriter = /\b(?:(?:put together|written|produced|generated) by an? (?:algorithm|machine|computer)|(?:machine|computer|assistant|automated agent) (?:to )?(?:fill|write|draft|prepare|answer)|digital assistants?|automatic writing aids?|generative technology|machine intervention|online generators?|tools? (?:that|which) generate (?:new |the |your )?(?:text|content|answers?))\b/;
    const limited = /\b(?:(?:restrict|confine|limit|keep) (?:the |your )?(?:use of )?(?:an? )?TOOL(?: (?:use|usage|tools?))? to|(?:use of )?TOOL(?: (?:tools?|use|usage))? (?:is |must be )?(?:restricted|confined|limited) to)\b/;
    const proofreading = /\b(?:proofread(?:ing)?|spell[- ]?check(?:ing)?|spelling|grammar|typos?|revision)\b/;
    const bound = /\b(?:(?:not|never) (?:to |for )?(?:writ(?:e|ing)|draft(?:ing)?|creat(?:e|ing)|generat(?:e|ing)|composition)|nothing (?:else|more|beyond that))\b/;
    const promptsUsed = /\b(?:(?:include|SEND|give|supply|provide|attach|list|note|share) (?:your |the |any |all |every )?(?:original )?prompts?|(?:a )?(?:copy|record|list) of (?:any |the |all |your )?prompts? (?:you )?used)\b/;
    const disclosure = /\b(?:make (?:it )?clear|made clear|identify|flag|(?<!track )record|mark|label|note|tell|explain|describe|detail|say|give an account|let (?:us|the panel) know|acknowledge|disclose|made known|credited|transparent about)\b/;
    // A short answer to a heading or a question can have no subject or verb
    // of its own. Resolve it only against a linked mention of a tool.
    const refusal = /^(?:(?:(?:the )?use of (?:these|those|such) (?:tools|systems)|their use|its use|using them|using it|doing so|that|this) (?:is|would be|will be) )?(?:(?:strictly|expressly|absolutely|certainly) )?(?:no|not (?:permitted|allowed|accepted|authorised|acceptable)|prohibited|forbidden|banned|unacceptable)(?: (?:for|in|when|while|during|on|to) .+)?$/;

    const extended = /\b(?:(?:the )?same|this|that|it|these|those)(?: (?:rule|policy|restriction|condition|ban|rules|restrictions))? (?:also )?(?:appl(?:y|ies)|extends?|covers?|goes for) (?:also )?(?:(?:to|at|during|for|in) )?(?:(?:all|every|any|the|your|their|our|written|initial|submitted|application) ){0,4}(?:CV|LETTER|STATEMENT|cv|cover(?:ing)? letters?|supporting statements?|you|candidates?|applicants?|stages?|applications?|submissions?|documents?|responses?|answers?|materials?)\b/;
    const reportPrefix = /^(?:(?:if|when) (?:used|so|you do),? )?(?:(?:all )?(?:you|applicants|candidates) (?:must|should|need to|have to|are required to) |please |we ask (?:that )?you (?:to )?)?/;
    function reportUse(s) {
      const request = s.replace(reportPrefix, "").replace(/ if (?:so|you do)$/, "");
      if (/^(?:name|list|identify|specify) (?:the|all|each|any) (?:tools?|assistants?|software|models?)(?: (?:you )?used)?$/.test(request)) return true;
      if (/^(?:SEND|send|submit|include|write) a (?:brief |short )?note (?:saying|to say|confirming) (?:so|this)$/.test(request)) return true;
      return /^(?:say (?:so|which tools? you used)|(?:declare|disclose|mention|report|acknowledge|indicate) (?:this|that|it|such use)|(?:(?:tell|inform|notify) us|let us know)(?: afterwards| how| which tools? you used)?|do the same)$/.test(request);
    }

    // Approval for overtime, consent to contact referees and permission to
    // work are independent of using a tool to write an application. Require a
    // link between the condition and the tool or the act of using it.
    const approval = /\b(?:permission|consent|agreement|approval|(?<!security )clearance|exemption|(?<!work )(?<!employment )authori[sz]ation)\b/;
    const limitedUse = /\b(?:(?:its|their|such) use (?:is |will be )?(?:restricted|confined|limited) to|(?:proofreading|grammar|spelling) and nothing (?:else|more))\b/;
    function toolCondition(text) {
      if (approval.test(text) && /\b(?:before (?:you )?us(?:e|ing)|to use|for(?: using| use of)?) (?:an? |any )?TOOL\b/.test(text)) return true;
      if (approval.test(text) && /\b(?:us(?:e|ing)|use of) (?:an? |any )?TOOL(?: (?:tools?|assistants?|systems?))?,? (?:is subject to|requires?|(?:you )?(?:will )?(?:must|need|have to))\b/.test(text)) return true;
      if (/\b(?:agree|ask us|check with us) before (?:you )?us(?:e|ing) (?:an? )?TOOL\b/.test(text)) return true;
      if (/\b(?:clear (?:any |your )?use of TOOL|TOOL(?:[- ]assisted)? (?:use|assistance|drafting|writing) (?:requires?|depends on|has to be approved|needs? (?:to be )?approved|must be (?:approved|made known)|is (?:confined|restricted) to))\b/.test(text)) return true;
      if (/\b(?:TOOL users? must|(?:every|any|all|your) TOOL (?:prompts?|contributions?|usage)|(?:keep|list|save|record) .{0,40}\bTOOL prompts?)\b/.test(text)) return true;
      if (/\b(?:use|using|used) TOOL\b/.test(text) &&
          /\b(?:we (?:need|want) to know|(?:specify|name|identify) (?:the |which )?model|(?:say|tell us) which|indicate (?:how|where|when))\b/.test(text)) return true;
      return limitedUse.test(text) || /\bTOOL (?:(?:is (?:allowed |permitted )?)?for|(?:may|can) (?:help|assist) with) [a-z -]{1,40} (?:alone|only)\b/.test(text);
    }

    // These facts can separate a tool from a later condition. This only
    // keeps the reference alive. The fact itself still gets a full check.
    function keepsToolContext(s) {
      if (s.length > 160) return false;
      if (/^(?:(?:this is a|the (?:role|post|job) is) )?(?:permanent|temporary|full[- ]time|part[- ]time)(?: (?:role|post|position|job))?$/.test(s)) return true;
      if (/^we (?:have|offer|provide) (?:flexible (?:working|hours)|(?:free |staff )?parking|remote work)$/.test(s)) return true;
      const row = s.replace(/\b\d+(?:[.,:]\d+)*(?:k|am|pm)?\b/g, "N").replace(/ *(?:[-–—]| to ) */g, " to ");
      return /^(?:(?:your|the|starting|annual) )?(?:salary|pay|hourly rate):? (?:is |will be )?(?:competitive|[£€$]?N(?: to [£€$]?N)?(?: (?:per (?:annum|hour|year|week)|a (?:year|week)|pa))?)$/.test(row)
        || /^(?:(?:your|the|working|weekly|contracted) )?hours:? (?:(?:are|will be) )?N(?: to N)?(?: (?:hours? )?(?:per|a) week)?$/.test(row);
    }

    function writingFollowUp(s, previous, linked = true) {
      if (linked) {
        if (limitedUse.test(s) || extended.test(s) || reportUse(s)) return true;
        if (/^(?:only|solely|exclusively|just) (?:for|to) /.test(s) && proofreading.test(s)) return true;
        if (/\b(?:insist on|require|expect|ask for) (?:full |a )?(?:disclosure|declaration|acknowledgement)\b/.test(s)) return true;
        if (refusal.test(s) || /^(?:(?:please|you|applicants|candidates) )?DONOT (?:do (?:it|so)|(?:use|rely on) (?:it|them|these|those))\b/.test(s)) return true;
        if (approval.test(s) && !/^(?:you|applicants|candidates) (?:need|require|must have) (?:permission|authori[sz]ation) to work in the (?:uk|united kingdom)$/.test(s) &&
            /\b(?:obtain|ask|seek|before|first|prior|required|necessary|must|need)\b/.test(s)) return true;
        if (/\b(?:disclosure|declaration|acknowledgement) (?:is )?(?:required|mandatory|compulsory|essential)\b/.test(s)) return true;
      }
      if (promptsUsed.test(s)) return true;
      if (/\b(?:(?:any|all|its|their|such) use (?:needs? to|must|has to) be (?:approved|declared|disclosed)|(?:declare|disclose|explain|acknowledge) (?:its|their|any|such) use)\b/.test(s)) return true;
      if (/\b(?:(?:do not|don't|DONOT|never|must not|should not|may not|cannot) (?:use|rely on) (?:it|them|these tools)|(?:it|they) (?:must not|may not|cannot) be used)\b/.test(s)) return true;
      if (/^(?:(?:and|but) )?(?:nothing (?:more|else|beyond that)|no other use)$/.test(s)) return proofreading.test(previous);
      return product.test(s) && prohibition.test(s) &&
        /\b(?:(?:allow|permit|use|rely on) (?:them|it|these|those)|(?:their|its) (?:output|help|input|use))\b/.test(s);
    }
    function writingRequest(s) {
      if (author.test(s) || personal.test(s)) return true;
      if (delegation.test(s) && (writing.test(s) || product.test(s))) return true;
      if (/\b(?:delegate|outsource) (?:any part of |the drafting of )?(?:the |your |this )?(?:application|answers?|responses?|writing)\b/.test(s) && prohibition.test(s)) return true;
      if (/\boutside (?:help|assistance)\b/.test(s) && (prohibition.test(s) || sanction.test(s))) return true;
      if (/\b(?:declar(?:e|ing|ation)|confirm|certify|certifying) (?:that )?(?:the|your|this) work is (?:entirely )?yours\b/.test(s)) return true;
      if (/\b(?:had|received|got) help (?:with |in )?(?:drafting|writing|preparing|completing)\b/.test(s) &&
          /\b(?:explain|outline|say|state|tell|describe|declare|disclose)\b/.test(s)) return true;
      if (/\b(?:outside|external) (?:contributions?|rewriting|drafting|editing)\b/.test(s) && prohibition.test(s)) return true;
      if (otherWriter.test(s) && (prohibition.test(s) || sanction.test(s))) return true;
      if (generated.test(s) && (prohibition.test(s) || /\b(?:marked|labelled|labeled|identified|declared|checks? for|screens? for)\b/.test(s))) return true;
      if (/\b(?:if|when) you use (?:software|tools?) to (?:write|draft|compose)\b/.test(s) && /\b(?:name|identify|declare|disclose)\b/.test(s)) return true;
      if (promptsUsed.test(s) && /\b(?:required|mandatory|compulsory)\b/.test(s)) return true;
      if (!s.includes("TOOL")) return false;
      if (toolCondition(s) || (sanction.test(s) && involved.test(s))) return true;
      if (/\b(?:(?:permission|approval) to use (?:an? )?TOOL|TOOL (?:use|assistance) requires? (?:permission|approval))\b/.test(s)) return true;
      if (limited.test(s) || (proofreading.test(s) && bound.test(s))) return true;
      // "Look for AI engineers" is recruitment. Inspecting a submission
      // for generated text reverses the roles of the tool and the reader.
      if (/\b(?:screen|check|test|look|scan)s? (?:applications? |submissions? )?for (?:the use of (?:generative )?TOOL|TOOL[- ](?:generated|written|drafted|assisted))\b/.test(s)) return true;
      if (/\b(?:keep|leave) (?:any |your |an? )?TOOL(?: (?:tools?|assistants?))? (?:out of|(?:switched |turned )?off|away from)\b/.test(s) && product.test(s)) return true;
      if (promptsUsed.test(s) || /\b(?:log|record|copy) of (?:your |all )?(?:interactions|conversations|chats) with\b/.test(s)) return true;
      if (/\b(?:an account|details|a description|a summary|an explanation) of (?:any |how |where |whether )/.test(s) &&
          /\b(?:TOOL (?:helped|assisted)|use of TOOL|TOOL (?:use|assistance|input))\b/.test(s)) return true;
      if (!disclosure.test(s)) return false;
      return /\b(?:how|whether|if|where|when) (?:you (?:have )?(?:used?|relied on)|(?:an? )?(?:it|TOOL) (?:is |was |has )?(?:used|helped|contributed))\b/.test(s) ||
        /\b(?:TOOL[- ](?:input|contribution|assistance|help|involvement)|(?:input|assistance|help) from (?:an? )?TOOL|role .{0,46}played|(?:text|passages?|words?) (?:written|came|generated)|(?:your|the|my) use of TOOL)\b/.test(s);
    }
    return { startsRequest, additionalRequest, writingBackground, keepsToolContext, writingRequest, writingFollowUp };
  }

  const language = requestLanguage();
  if (lines === "requests") return language;

  // The vacancy was assessed without this text. A request outside it
  // requires review even if the form could provide the requested file.
  const tool = /\b(?:ai|gen[ -]?ai|chat[ -]?gpt|llms?|language models?|artificial intelligence|copilot|gemini|claude|grammarly|(?:chat ?)?bots?|text generators?|(?:generative|writing|automated) (?:tools?|assistants?|models?|software))\b/;
  const toolMentions = new RegExp(tool.source + "|\\bautomated(?= (?:assistance|help|input)\\b)", "g");
  const documentName = /\b(?:cv'?s?|resumes?|curricul(?:um|a) vitae|cover(?:ing)?[ -]?(?:letters?|notes?|messages?|e-?mails?)|letters? of (?:application|interest|intent|introduction|motivation)|(?:personal|supporting|application|covering|motivation(?:al)?) statements?|statement of (?:suitability|interest|motivation|support))\b/;
  const material = /\b(?:referees?|references?|portfolios?|samples?|certificates?|documents?|attachments?|files?|forms?|questions?|questionnaires?|declarations?|transcripts?|videos?|showreels?|photographs?|photos?|headshots?|proposals?|statements?|translations?|consent|acknowledgements?|fields?|payslips?|letters?|(?:pieces?|examples?) of (?:published )?work|paragraphs?|signed (?:permission|consent))\b/;
  const detail = /\b(?:salary|notice period|availability|criteria|criterion|person specification|examples?|(?:proof|evidence|a scan|an image) of|your (?:name|address|contact details)|registration link|(?:a|your|the) link to|link to your|(?:copies|a copy) of|a few (?:words|lines)|(?:details|names?) of|(?:review|account|record) of your|pictures?|case stud(?:y|ies)|supporting material)\b/;
  const request = /\b(?:send|supply|submit|include|attach|upload|provide|enclose|append|download|return|add|accompan\w*|(?:apply(?: here| online| now)?|applying) with|forward|request|ask for|(?:we'd|we would) like|looking for)\b/;
  const constraint = /\b(?:no|not|cannot|can't|don't|won't|never|only|without|(?<!annual )(?<!maternity )(?<!paternity )leave|omit|skip|reject\w*|refus\w*|accept\w*|necessary|please|keep|requires?|maximum|pages?|words?|(?<!\w\.)(?:pdf|docx?))\b/;
  const mandatory = /\b(?:must|should|shall|needs?|needed|mandatory|compulsory|essential|required|sole|prerequisite|have to|has to)\b/;
  const submission = /\b(?:applications?|submissions?|answers?|responses?|reply|replies)\b/;
  const adverse = /\b(?:screened out|turned down|excluded|declined|discarded|deleted|binned|rejected|disqualif\w*|invalidat\w*|exclusion|rejection|ineligible|unacceptable|not be (?:accepted|considered|shortlisted))\b/;
  const heading = /\b(?:how (?:to|do i) apply|(?:to apply|applying) for (?:this|the) (?:job|role|post|position|vacancy)|application (?:instructions|process|requirements|details))\b|^to apply(?:$|[:,?!-])/;

  function authorship(s, mentioned, previous) {
    if (language.writingRequest(s.replace(toolMentions, "TOOL"))) return true;
    if (mentioned && language.writingFollowUp(s, previous)) return true;
    // A statement about the employer alone is neutral. A reciprocal
    // direction can use that same statement as its only mention of AI.
    if (mentioned && /\b(?:you|applicants?|candidates?)\b/.test(s) &&
        /\b(?:do (?:likewise|the same)|follow (?:suit|the same (?:rule|policy|practice))|(?:nor|neither) (?:should|may|can|must))\b/.test(s)) return true;
    if (/\b(?:own (?:words|work)|(?:entirely|wholly|solely) (?:my|your|their) own|(?:must|should) be (?:(?:my|your|their) own|yours)|sole author|(?:must|should) be (?:your )?original (?:work|writing|content)|(?:entirely|wholly|solely) yours|must (?:come from|originate with) you|unaided|unassisted|ghostwriters?|human[- ](?:authorship|written))\b/.test(s)) return true;
    if (/\b(?:(?:without|no) (?:outside |external |third[- ]party |automated )?(?:assistance|help|drafting|writing)|(?:assistance|help) from (?:a )?third part\w*)\b/.test(s)) return true;
    if (/\b(?:(?:re)?(?:writ(?:es?|ing|ten)|wrote)|draft(?:s|ed|ing)?|(?:compos|prepar|complet|produc|creat)(?:es?|ed|ing)|(?:edit|proofread)(?:s|ed|ing)?)\b/.test(s) &&
        /\b(?:on (?:your|their) behalf|myself|yourself|yourselves|themselves|personally|independently|on (?:your|their) own|alone|by (?:you|them|the (?:applicants?|candidates?))|(?:no one|nobody|anyone|someone) else|another person|anyone|other people|(?:by|nor) a (?:computer|program(?:me)?)|a human|for you|third[- ]part(?:y|ies)|a (?:friend|relative|consultant)|must be the (?:person|one) who)\b/.test(s)) return true;
    if (/\b(?:writ(?:e|ing)|draft(?:ing)?|compos(?:e|ed)|produc(?:e|ed)|generated|input)\b/.test(s) &&
        /\b(?:software|technology|program|online tools?|automated|automatically|computer|machine learning|help|assistance)\b/.test(s) &&
        (submission.test(s) || adverse.test(s))) return true;
    if (/\b(?:proofreading|writing|editing) services?\b/.test(s) && constraint.test(s)) return true;
    if (/\b(?:(?:machine|auto|software)[- ](?:generated|written)|generated (?:by (?:a )?machine|answers?|responses?|content)|tool to (?:generate|draft|write))\b/.test(s)) return true;
    if (mentioned) {
      // A permitted use can precede a restriction. Bind an immediate
      // reference to the tool or the writing, not any unrelated prohibition.
      if (/\b(?:drafts?|drafting|write|writing|written|edit|editing|proofread(?:ing)?|(?:its|their|such) use|use (?:it|them)|be used|used (?:to|for))\b/.test(s) &&
          (adverse.test(s) || /\b(?:no|not|never|don't|cannot|can't|forbid\w*|prohibit\w*|disallow\w*|avoid|only|banned|except|other than|apart from|unless)\b/.test(s))) return true;
      if (/\b(?:it|this|that|they|these) (?:is|are) (?:strictly )?(?:not (?:allowed|permitted)|disallowed|forbidden|prohibited|banned)\b/.test(s)) return true;
      if (/\b(?:(?:you|applicants|candidates) (?:(?:may|can|must|should) not|cannot|can't)$|(?:not|cannot|don't|can't) either|(?:declare|disclose|acknowledge) (?:it|this|any|whether)|(?:doing|do) so|(?:expect|require) the same (?:of|from) you|not an option for you|(?:only|solely) (?:to|for|when)|(?:editing|proofreading|spelling|research) only|(?:neither|nor) (?:should|may|can|must) you)\b/.test(s)) return true;
    }
    return tool.test(s) && (adverse.test(s) || /\b(?:no|not|don't|cannot|never|must|should|your|using|used|generated|draft\w*|write|written|permitted|prohibit\w*|forbid\w*|ban\w*|allowed|disallow\w*|declar\w*|disclos\w*|flagged|credited|cited|acknowledg\w*|reported|withdrawn|against|breach|steer clear|avoid|alone|only|disqualif\w*|rejection|say so|free)\b/.test(s));
  }

  function condition(s, previous) {
    // A consequence or an exception can be the only evidence that an
    // answer is compulsory. A later exception can qualify the last item.
    if (adverse.test(s) && (submission.test(s.replace(/\blate (?:applications?|submissions?)\b/g, "")) ||
        /\b(?:without|fail\w*|miss\w*|lack\w*|absen\w*|omit\w*|leaving)\b/.test(s))) return true;
    if ((documentName.test(s) || documentName.test(previous)) && /\b(?:except|unless|reserved for|exempt|leave (?:it|them) out|only if|not (?:if|the case)|not applicable|disregard|omit\w*)\b/.test(s)) return true;
    if (/\b(?:different|separate|alternative) (?:procedure|process|route|arrangements?)\b/.test(s) &&
        /\b(?:employees|staff|candidates|applicants|applications)\b/.test(s)) return true;
    if (submission.test(s) && (mandatory.test(s) || /\b(?:exclusively|nowhere else|by hand|goes with|accompanies)\b/.test(s))) return true;
    if (/\b(?:before|prior to|ahead of|prerequisite (?:to|for)|condition of)\b/.test(s) &&
        /\b(?:apply|applying|submission|submitting|uploading|sending|your application)\b/.test(s)) return true;
    return /\b(?:initial call|telephone bookings?|registration slot|login|attendance|booking at)\b/.test(s) &&
      (mandatory.test(s) || /\bpart of (?:the|our) (?:selection|application) process\b/.test(s));
  }

  function delivery(s) {
    if (/\b(?:to apply|when applying|applications? (?:go|sent|submitted) to)\b/.test(s) &&
        /\b(?:e-?mail|portal|website|online test|click here|via|through)\b/.test(s)) return true;
    if (/\bapply (?:online|here|now) (?:via|through|at|using|on)\b/.test(s)) return true;
    if (/\bsubmit (?:your |the )?(?:completed )?application (?:online|electronically|directly)\b/.test(s)) return true;
    if (/\b(?:apply|submit|submissions?|applications?(?: submitted| made)?) (?:only )?(?:by|via|through|at|using|on|in writing|in person|directly to)\b/.test(s)) return true;
    if (/\b(?:(?<!\brespond to )written applications? to|text (?!messages\b)["']?[\w-]+["']? to \+?\d+)\b/.test(s)) return true;
    if (/\b(?:application packs?|before (?:you apply|applying|submitting|submission)|prior to applying|e-?mail (?:us|your application)|register on|only accept applications|only (?:online|electronic|paper|postal) applications)\b/.test(s)) return true;
    if (/\b(?:applications? [^.!?;]{0,60}(?:only|not accepted|must|should|on our|via|through|emailed|in person)|(?:not|don't|cannot|unable to) (?:accept|consider) (?:online |electronic )?applications?)\b/.test(s)) return true;
    if (/\b(?:e-?mail|post) (?:us |me )?(?:your|an?|the|both|all|completed|directly)\b/.test(s) &&
        (documentName.test(s) || material.test(s) || submission.test(s))) return true;
    if (s.includes("@") && /\b(?:send|apply|e-?mail|submit|forward|applications? to)\b/.test(s)) return true;
    if (/\b(?:to apply|applying|express interest|(?:submit|start) your application|only (?:way|route)|registration)\b/.test(s) &&
        /\b(?:link|website|system|(?:vacancies|careers) (?:page|site)|portal|qr code|phone|call|ring|speak to|telephone)\b/.test(s)) return true;
    if (/\b(?:walk in with|entry pack|(?:hand|post|drop|deliver) (?:your |the )?(?:completed )?application|applications? (?:are )?accepted (?:in|at))\b/.test(s)) return true;
    if (/\b(?:contact(?! details)|call|(?:tele)?phone|ring|register|speak to|e-?mail)\b/.test(s) &&
        /\b(?:must|first|before|to request|to obtain)\b/.test(s)) return true;
    return /\b(?:request (?:an? |the )?pack|hand[- ]deliver|send (?:both|these) by post|(?:do not|don't) (?:use the )?apply)\b/.test(s);
  }

  // Submitting can grant consent without a checkbox. Exempt only the
  // observed guest-form clause in its original context. The worker
  // separately verifies the entire section and its link destinations.
  function agreement(s, previous) {
    if (s === "by applying for a job listed on nijobfinder you agree to our terms and conditions and privacy policy" &&
        previous.endsWith("when you apply for a job we will send your application to the named employer, who may contact you")) return false;
    if (/\b(?:i|you|applicants?|candidates?) (?:also |hereby |automatically )?(?:agrees?|consents? to|authori[sz]es?|opts?[ -]in|gives? (?:your |my )?(?:permission|consent))\b/.test(s)) return true;
    const submitting = /\b(?:applying|submission|submitting|sending|clicking|pressing)\b/.test(s);
    if (submitting && /\b(?:authori[sz]es?|consents? to|agree(?:ment|ing)|(?:allows?|permits?) us|(?:give|grant|provide)s? (?:your |our |us )?(?:permission|consent)|opts? (?:you |me )?in|subscribed)\b/.test(s)) return true;
    if ((submitting || /\b(?:i|you|applicants?|candidates?) (?:also |hereby )?(?:accept|acknowledge)\b/.test(s)) &&
        /\b(?:accept(?:ance|ing)?|acknowledg\w*)\b/.test(s) && /\b(?:privacy|terms|conditions|policy)\b/.test(s)) return true;
    // Sharing may be stated as an automatic consequence, with no
    // agreement verb or instruction addressed to the applicant.
    if (!/\b(?:your|their) (?:cv|resume|profile|application|(?:contact )?details|data)\b/.test(s)) return false;
    if (/\b(?:searchable|made public|publicly (?:visible|available)|(?:visible|accessible|available) to (?:all|every|other|registered)|(?:shared|distributed|forwarded) (?:with|to)|(?:share|publish|distribute|forward)s? (?:your|their))\b/.test(s)) return true;
    return /\b(?:recruiters?|employers?|third parties|partners?|people outside)\b/.test(s) &&
      /\b(?:(?:gain|have|get|grants?) access to|(?:can|will|may|to) (?:view|access|search|see) (?:your|their)|(?:visible|accessible|available) to (?:employers|recruiters))\b/.test(s);
  }

  function response(s, previous) {
    // A fact becomes an instruction if the next sentence makes the
    // applicant repeat it, even without naming the destination.
    if (/\b(?:role|vacancy|application|job) (?:ref(?:erence)?|code|number|id)\b/.test(previous) &&
        /\b(?:(?:must|should|has to|needs to) (?:also )?(?:appear|be (?:cited|included|mentioned|quoted|stated|shown))|required (?:in|on|with) (?:all |your |the )?(?:correspondence|applications?|submissions?|messages?))\b/.test(s)) return true;
    // Look for requests tied to an answer space, even for unknown objects.
    if (/\b(?:(?:mention|enter|insert|note|quote|reference|repeat|state|put|type|use|copy|write|include|add) (?:it|this|that|the above)(?: (?:code|reference|number|phrase|word))?|(?:it|this|that)(?: (?:code|reference|number|phrase|word))? (?:must|should) (?:appear|be (?:included|mentioned|quoted|stated))) (?:in|into|on|at|to) (?:(?:the|your|each|every|all|first) ){0,2}(?:message|subject|box|field|letter|application|answer|response|submission|page|correspondence|file|form)\b/.test(s)) return true;
    if (/\b(?:mention|reference|include|use|enter|type|repeat|insert|quote|add) (?:this|that|it) (?:when (?:applying|you apply)|below|here)\b/.test(s)) return true;
    if (/\b(?:enter|type|insert|put|paste|select|tick|mark|rank|choose|name|sign|record|detail|present|answer|summari[sz]e|confirm|disclose)\b/.test(s) &&
        /\b(?:below|here|field|space provided|top of|bottom of|beside|in(?:to)? (?:the|your) (?:message|application|box))\b/.test(s)) return true;
    // A work type can also be the literal answer requested by the board.
    if (/\btype [^.!?;]{1,32} (?:in(?:to)?|on|as) (?:the|your) (?:application|form|subject|cv|cover(?:ing)? letter|answer|preference)\b/.test(s)) return true;
    if (/\b(?:must|should|required to) (?:enter|type|insert|put|paste|select|tick|rank|specify|choose|sign|answer|disclose)\b/.test(s)) return true;
    if (/\b(?:(?<!we )(?<!will )(?:tick|check|countersign|sign|consent to|read and accept)|(?:you|applicants|candidates) will (?:sign|countersign|tick))\b/.test(s) &&
        /\b(?:terms|conditions?|consent|acknowledgements?|declarations?|privacy|sharing)\b/.test(s)) return true;
    if (/\b(?:reply with|disclose (?:your|any)|let us have|link us to|confirm your|give us|sketch out how|put your name forward)\b/.test(s)) return true;
    if (/\b(?:quote|tell us|let us know|(?:explain|describe|outline|state|say|specify|set out|mention|name|indicate|identify) (?:why|how|which|when|what|your|a little)|(?:start|begin|open) .{1,40} with|answer (?:when|the|these|in)|give the reason|list any)\b/.test(s)) return true;
    if (/\b(?:write (?:a |one )?(?:paragraph|note|statement)|please confirm|confirm (?:whether|that|you)|(?:attach|provide|send|upload) (?:your |a )?(?:current )?driving licence)\b/.test(s)) return true;
    if (/\b(?:(?:please|must|when you apply) (?:answer|list)|sign and date|(?:use|open with) the word|we want to hear (?:how|why))\b/.test(s)) return true;
    return /\b(?:existing|current|internal|external) (?:staff|applicants|candidates|employees) (?:are )?exempt\b/.test(s);
  }

  function format(s) {
    if (/\b(?:signed by hand|typed submissions|handwritten|hand[- ]written|(?:only|signed) applications|wet signature)\b/.test(s)) return true;
    if (/\byour contact details\b/.test(s) && (adverse.test(s) ||
        /\b(?:redact\w*|mask\w*|hide|strip\w*|exclud\w*|omit\w*|remov\w*|eras\w*|suppress\w*|delet\w*|prohibit\w*|banned|forbidden|disallow\w*)\b/.test(s))) return true;
    if (/\b(?:anonymous|anonymi[sz]ed?|(?:reveal|hide|mask|redact) your (?:identity|name)|(?:identifying|personal) (?:information|details)|file ?name|file size|combined size|subject line|(?:opening|first) line|name both files|save (?:in|as))\b/.test(s)) return true;
    if (/\b(?:omit|remove|leave off|replace) (?:any |the )?(?:your|their)\b/.test(s)) return true;
    if (/\b(?:naming convention|word format|(?:name|mark) (?:each|all|both|your) (?:files?|uploads?)|(?:use|complete|follow) (?:our|the|this) (?:attached |mandatory |provided )?template)\b/.test(s)) return true;
    if (/(?<![\w.])pdfs?\b/.test(s) && /\b(?:only|not|must|should|required|please)\b/.test(s)) return true;
    return /\b(?:\d+|one|two|three|single)[ -](?:a4 )?(?:pages?|words?|characters?|sides?|sheets?)\b|\b\d{1,2} ?pt\b/.test(s);
  }

  // Discard only the words that describe a known activity. Exempting a
  // whole block would let a second, unrelated direction disappear with it.
  const background = [
    // Employer-side screening and document handling.
    /\b(?:we|our (?:(?:recruitment )?team|organi[sz]ation|company)|the panel) (?:(?:do|does|will) not |don't |will )?uses? (?:(?:generative )?ai(?: or automated tools)?|artificial intelligence|automated tools) (?:to (?:help )?(?:screen|sift|review|assess|shortlist) (?:applicants|applications|candidates|cvs?)|for (?:screening|shortlisting))\b/g,
    /\b(?:we|our team) (?:may |will )?use (?:a )?(?:chat ?bots?|ai) to (?:answer|handle) (?:(?:customers?|clients?|applicants?)'?s? )?questions\b/g,
    /\b(?:we|our (?:staff|team|panel)) (?:will )?(?:remove|redact) (?:identifying|personal) (?:information|details)\b/g,
    /\b(?:the|our) (?:recruitment )?team (?:will )?removes? your name from your cv\b/g,
    /\b(?:we|our team) (?:will )?(?:combine|join|merge|convert) (?:them|your (?:files|documents)) (?:into|to) (?:one|a|a single) (?:pdf|document|file)\b/g,
    /\breferences will (?:only )?be taken up after an? (?:conditional )?offer\b/g,
    // Skills, duties and events after shortlisting.
    /\bapply (?:your|my) (?:experience|skills|knowledge)\b/g,
    /\bno (?:prior |previous )?experience (?:is )?(?:necessary|required)\b/g,
    /\b(?:ai is not used for (?:screening|shortlisting)|(?:no (?:prior |previous )?)?ai experience (?:is )?(?:not )?(?:essential|necessary|required))\b/g,
    /\b(?:(?:knowledge of|experience (?:with|of)) (?:chatgpt|ai|artificial intelligence)|(?:experience|skills) in (?:ai|machine learning)) (?:is )?(?:essential|necessary|required)\b/g,
    /\b(?:your role (?:involves|includes)|you will) (?:develop|maintain|train|build)(?:ing)? (?:the |our )?(?:ai|chatbot) systems?\b/g,
    /\b(?:applicants?|candidates?|you) (?:must|should) have (?:a minimum of |at least )?(?:\d+|one|two|three|four|five) years?[' ]+experience\b/g,
    /\b(?:an? )?(?:enhanced )?(?:dbs|access ?ni|background|criminal records?) checks? (?:is |are )?required\b/g,
    /\b(?:(?:your )?duties include|your role involves|the interview will include|(?:at|during) (?:the )?(?:interview|induction),? (?:please )?bring)\b/g,
    /\b(?:ability to|(?:are|must be) able to) work without assistance\b/g,
    /\b(?:at (?:the )?interview you will|shortlisted candidates will) (?:complete|sit) (?:a |an )?(?:unaided |supervised )?(?:exercise|test)(?: without help)?\b/g,
    /\b(?:you will|you'll) keep (?:each |our )?(?:client|committee|staff|board) (?:reports?|briefings?|agendas?) to (?:one|two|three|\d+) pages?\b/g,
    /\b(?:visitors?|customers?|guests?) (?:must|should) (?:register|call|contact)\b/g,
    // Board facts, preferences and optional help.
    /\b(?:your (?:personal )?(?:information|details|data) (?:will |may )?(?:only )?be used (?:only )?for recruitment|no agencies(?: please)?|no (?:weekends|(?:night )?shifts?)|(?:first|last) name required)\b/g,
    /\b(?:please )?(?:sign in to (?:view|save|bookmark) (?:this|the) (?:job|vacancy)|(?:e-?mail|send) me (?:similar|matching) jobs)\b/g,
    /\bif you have (?:any )?questions,? (?:please )?contact (?:us|our team)\b/g,
    /\bif you (?:require|need) (?:any )?(?:reasonable )?adjustments,? (?:please )?let us know\b/g,
    /\b(?:please )?contact (?:us|our team) if you need (?:further )?(?:help|assistance) with your application\b/g,
    /\b(?:to arrange an informal (?:chat|discussion)|for (?:queries|enquiries)),? (?:please )?email (?:us|[\w.+-]{1,64}@[\w.-]{1,250})\b/g,
  ];

  function withoutBackground(text) {
    let s = text;
    for (const phrase of background) s = s.replace(phrase, "");
    // Keep the noun. "Include the" or "must be quoted" can still refer
    // to a fact even when its label and value were in separate blocks.
    s = s.replace(/\b(?:salary *(?:[:-] *)?(?:not (?:specified|disclosed|stated|provided|available)|(?:available )?on request)|benefits include (?:an? )?(?:competitive |attractive )?salary)\b/g, "salary")
      .replace(/\b(?:role|vacancy|application|job) (?:ref(?:erence)?|number|id|code)(?: is|:)? #?(?=[\w/-]{0,63}\d)[\w/-]{1,64}\b/g, "reference ID");
    if (!mandatory.test(s) && !/\b(?:not|only|first)\b/.test(s)) {
      s = s.replace(/\b(?:upload|add|update) your cv to (?:complete|improve|update) your (?:jobseeker )?profile\b/g, "")
        .replace(/\b(?:please )?e-?mail us for more information\b/g, "");
    }
    return s.trim();
  }

  function handover(s) {
    // Strong directives still count if we have never seen the object.
    if (/\b(?:attach|upload|enclose|append|include) (?:your|signed|completed)\b/.test(s)) return true;
    if (/\b(?:attach|upload|enclose|append) (?:an?|the|any|both|each|all)\b/.test(s)) return true;
    if (/\b(?:please|kindly|you must|you should|you are required to) (?:submit|provide|include|supply|return|send|e-?mail)\b/.test(s)) return true;
    if (/\b(?:must|should|have to|has to) be (?:submitted|supplied|included|attached|uploaded|sent|enclosed|returned|provided)\b/.test(s)) return true;
    if (/\bcomplete (?:the|our|an?) (?:attached|enclosed|following|provided)\b/.test(s)) return true;
    if (/\b(?:take|complete|sit|pass) (?:our|the|an?) (?:online |short |written )?(?:test|assessment|exercise)\b/.test(s) &&
        /\b(?:to apply|please|must|should|require|before|applicants?|candidates?)\b/.test(s)) return true;
    if (/\b(?:need|provide|require|enter|include) your national insurance number\b/.test(s)) return true;
    // A separate button or tooltip may supply the missing object.
    return /\b(?:do not|don't|never|must not|should not) (?:use|send|submit|upload|include|attach)$/.test(s);
  }

  // A flattened facts table puts "type" beside "salary". Ignore that
  // noun only for the verb check, and only before an employment value.
  // "Type Permanent in the field below" must still reach response().
  const workplaceType = /\b(?:work|workplace|work[ -]location|working)[ -]type(?= *(?:[:|-] *)?(?:hybrid|remote|on[ -]?site|office[ -]based|home[ -]based)\b)/g;
  const employmentType = /\b(?:(?:contract|employment|job|position|role|work|vacancy)[ -]type|type of (?:contract|employment|job|work))(?= *(?:[:|-] *)?(?:perm(?:anent)?|temp(?:orary)?|(?:full|part)[ _-]?time|fixed[ _-]term|contract|agency|casual|freelance|self[ -]employed|apprenticeship|internship|zero[ -]hours?|\d{1,2}(?: *- *\d{1,2})?[ -](?:week|month|year)s?)\b)/g;

  function extra(text, previous) {
    if (/^no (?:overtime|weekend work|shift work|travel) (?:is )?(?:required|necessary)$/.test(text)) return false;
    if (language.writingBackground(text.replace(/\b(?:don't|do not)\b/g, "DONOT"))) return false;
    const s = withoutBackground(text);
    if (!s) return false;
    if (heading.test(s) || condition(s, previous) || handover(s) || delivery(s) ||
        agreement(s, previous) || response(s, previous) || format(s)) return true;
    if (language.additionalRequest(s.replace(/\b(?:don't|do not)\b/g, "DONOT"))) return true;
    if (authorship(s, tool.test(text) || tool.test(previous), previous)) return true;
    // A definition list can put the question and its answer in separate blocks.
    if ((tool.test(previous) || documentName.test(previous)) &&
        /^(?:(?:absolutely|definitely|strictly) )?(?:yes|no|not|never|required|mandatory|compulsory|essential|prohibited|forbidden|disallowed)\b/.test(s)) return true;
    if (documentName.test(s) && /\b(?:prohibited|forbidden|banned)\b/.test(s)) return true;
    if ((request.test(s) || constraint.test(s) || mandatory.test(s)) && (documentName.test(s) || material.test(s) || detail.test(s))) return true;
    if ((material.test(s) || detail.test(s)) && /\b(?:enter|type|list|state|specify|tell us|remove|complete|indicate|respond to|(?<!we )use|address|give|share|merge|replace|combine)\b/.test(s.replace(employmentType, "").replace(workplaceType, ""))) return true;
    // Keep the reference available to an adjacent command. A labelled
    // reference with a number alone is part of the vacancy's metadata.
    if (/\b(?:role|vacancy|application|job) (?:ref(?:erence)?|number)\b/.test(s)) return true;
    if (/\b(?:role|vacancy|application|job) (?:id|code)\b/.test(s) && /\b(?:enter|mark|write|quote|cite|put)\b/.test(s)) return true;
    return /\breference (?:ID|#?\d+)\b/.test(s) && /\b(?:write|mark|mention|put|quoted|quoting|cite|enter|subject|reference (?:ID|#?\d+) (?:on|in|with))\b/.test(s);
  }

  function normalise(s) {
    return s.normalize("NFKD").replace(/[\p{M}\u00ad\u200b-\u200d\ufeff]/gu, "")
      .toLowerCase().replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-").replace(/[\s•▪●]+/g, " ")
      .replace(/\b(must|should|need|could|would)n't\b/g, "$1 not").trim();
  }

  function fieldLabel(s, field) {
    const name = s.replace(/ *\*$/, "").replace(/(?: is)? (?:\((?:optional|required|mandatory)\)|optional|required|mandatory)[.!]?$/, "")
      .replace(/ *:$/, "");
    if (field === "file" &&
        /^(?:(?:upload|attach|add|choose) )?(?:(?:a|the|your) )?(?:new )?(?:cv|resume|curriculum vitae)$/.test(name)) return true;
    if (field === "textarea" && /^(?:upload|attach) /.test(name)) return false;
    return /^(?:(?:upload|attach|add|write) )?(?:(?:a|the|your) )?cover(?:ing)? (?:letter|message)$/.test(name);
  }

  function check(blocks, control = false) {
    const phrases = [];
    for (const raw of blocks) {
      const s = normalise(raw);
      if (!s) continue;
      if (/^to apply[:?-]?$/.test(s)) return true;
      // Don't extend a form heading or status into a new widget.
      if (s === "let's complete your application" ||
          /^(?:(?:all )?fields marked (?:with )?(?:an asterisk(?: \(\*\))?|\*) are required|\* required fields)\.?$/.test(s) ||
          s === "drag & drop your cv" || /^signed in as [^\s@]+@[^\s@]+$/.test(s) ||
          /^(?:ready|additional questions|action required|not uploaded|supporting files|please upload your cv file[.!]?)$/.test(s)) {
        phrases.push(";");
        continue;
      }
      phrases.push(s);
    }

    // A line break can fall between any two words. Split on stops in the
    // resulting text, protecting initials and the verified guest file hint.
    const source = phrases.join(" ")
      .replace(/\balready uploaded your cv\? sign in to apply instantly\b/g, ";")
      .replace(/\b(\d{1,2}|e\.g|i\.e|ref|dr|mr|mrs|ms)\.(?= )/g, (token, marker, at, input) => {
        // "5. List the tools" can be a numbered item. In "Hours are 9
        // to 5. List the tools" the same full stop ends a complete fact.
        if (/^\d/.test(marker)) {
          const left = input.slice(Math.max(0, at - 160), at + marker.length).split(/[!;?]|\.(?= )/).at(-1).trim();
          if (language.keepsToolContext(left)) return token;
        }
        return marker;
      })
      .replace(/\ba(?:\. ?| )i\.?(?=\W|$)/g, "ai").replace(/\bc(?:\. ?| )v\.?(?=s?\b|\W|$)/g, "cv")
      .replace(/\byour file must be a \.doc, \.pdf, \.docx, or \.rtf\. no larger than 1mb\b/g, ";");
    // A marker on its own may be ordinary. Retain the field name when a
    // separate hint qualifies it, e.g. "CV" + "will not be accepted".
    if (control && (fieldLabel(source, control) ||
        phrases.every(s => fieldLabel(s, control) || /^(?:optional|required|mandatory)[.!]?$/.test(s)))) return false;
    let previous = "", lastTool = "", linked = false;
    for (const text of source.split(/[!;]|(?<=\?)|\.(?= |$)/)) {
      const s = text.trim();
      if (!s) continue;
      if (extra(s, previous)) return true;
      // Keep a separate antecedent for references to the tool. A job fact
      // can intervene, but it must not become the answer to a question.
      if (lastTool && lastTool !== previous && language.writingFollowUp(s, lastTool, linked)) return true;
      if (tool.test(s)) {
        lastTool = s;
        linked = true;
      } else if (linked) {
        // "No" can answer another question. Only complete job facts may
        // intervene before a short reply to a previous tool notice.
        linked = language.keepsToolContext(s) || !withoutBackground(s);
      }
      // Only join a question to its immediate reply. This keeps "CVs?
      // We do not accept them" intact without joining unrelated form prompts.
      if (previous.endsWith("?") && (tool.test(previous) || documentName.test(previous)) &&
          extra(previous + " " + s, "")) return true;
      previous = s;
    }
    return false;
  }

  function applyLink(caption, before) {
    const label = normalise(caption).replace(/^[^\p{L}\p{N}]+/u, "");
    if (/^(?:(?:please )?(?:(?:quick|easy) )?apply(?: (?:online|directly|now)){0,2} )?for (?:job |email )?alerts[.!]?$/.test(label)) return false;
    if (/^(?:please )?(?:(?:(?:quick|easy) )?apply|(?:click(?: here)?|tap here) to apply|(?:start|begin|complete|finish|submit|send|forward) (?:your |my |an? )?(?:application|cv)|applications? (?:here|to|by))\b/.test(label)) return true;
    // The link may only contain "here". Read just its leading words,
    // stopping at other controls and completed sentences.
    const lead = normalise(before);
    const instruction = lead.replace(/ (?:via|through|using|at|on|by clicking)(?: (?:the|this|our))?(?: link(?: below)?)?[,: -]*$/, "");
    if (/\b(?:apply(?: (?:online|directly|now)){0,2}|(?:start|begin|complete|finish|submit|send) (?:your |an? )?application)[,: -]*$/.test(instruction)) return true;
    return /\b(?:start|begin|complete|finish|submit|send)(?: your| an)?$/.test(lead) && /^(?:your )?application\b/.test(label);
  }

  function checkLabel(text, field, before = "", after = "") {
    if (check([text], field)) return true;
    if (!before && !after) return false;
    if (!field) return addsNotice(before, [text], after);
    // A genuine field name can still be inside a direction. Keep only
    // the adjacent clause, without pulling in a previous sentence.
    return check([before.split(/[.!?;]/).at(-1), text, after.split(/[.!?;]/, 1)[0]], field);
  }

  // A verified advert can still omit one word, e.g. "No <img alt=AI>".
  // Compare the same local phrase with and without that extra evidence.
  // Starting with the nearest word avoids masking a new restriction with
  // a longer, already assessed instruction in the same sentence.
  function addsNotice(before, additions, after) {
    const left = normalise(before).split(/(?<=[.!?;]) +/).at(-1).split(" ");
    const right = normalise(after).split(/[.!?;]/, 1)[0].trim().split(" ");
    const object = s => tool.test(s) || documentName.test(s) || material.test(s) || detail.test(s);
    for (const size of [1, 3, 12]) {
      const a = left.slice(-size).join(" ");
      const b = right.slice(0, size).join(" ");
      if (check([a, ...additions, b])) {
        // An incomplete directive like "Do not use" can already trigger a
        // hold on its own. Its missing object is still new evidence.
        if (!check([a, b]) || (handover(a) && !object(a) && object(normalise(additions.join(" "))))) return true;
      }
      if (size >= left.length && size >= right.length) break;
    }
    return false;
  }

  // Account navigation can use the same words as an application task.
  // Only a plain, standalone link qualifies. Comparing the resolved href
  // also rules out credentials, query strings and fragments (even empty).
  const accountUpload = {
    selector: "nav > a[href]:only-child:not(:has(*),:is(form,fieldset,label,button,dialog,details,summary,menu," +
      "[role]:not([role=navigation i],[role=main i],[role=banner i]),[onclick],[contenteditable]) *)",
    matches(link, origin, attributes, text, group) {
      return link.href === origin + link.pathname && /^\/(?:account|profile)\/cv\/?$/.test(link.pathname) &&
        attributes.every(name => /^(?:href|id|class)$/.test(name)) &&
        /^upload\s+cv$/i.test(text.trim()) && group.trim() === text.trim();
    },
  };

  // Verified innerText omits accessible help. Both callers resolve a
  // named reference against the original document, including hidden
  // targets, with and without spaces around inline markup.
  function checkHelp(source, budget) {
    const references = new Map();
    const hintsSelector = "[aria-label],[aria-description],[aria-labelledby],[aria-describedby],[aria-details],[placeholder],[title],[alt]";
    const selector = hintsSelector + ",input[type=button],input[type=submit],a[href]";
    // A heading or control has a caption of its own. Avoid using the
    // contents of an entire form as the caption of a named container.
    const captioned = "button,span,label,summary,legend,h1,h2,h3,h4,h5,h6,[role=heading],[role=button],[role=menuitem]," +
      ":is(" + hintsSelector + "):not(:has(button,input,textarea,select,form))";
    // An accessible name can stand in for an inline word or symbol.
    const inline = "img[alt],[role=img],button,[role=button],[role=menuitem],a,span,em,strong,b,i,small,mark,u";
    for (const el of source.visible(selector, captioned, inline, accountUpload)) {
      budget.help -= el.caption?.[1].length ?? 0;
      if (budget.help < 0 || budget.nodes < 0) return true;
      const input = el.localName === "input" ? el.getAttribute("type")?.toLowerCase() : null;
      const field = el.documentField;
      const hints = ["aria-label", "aria-description", "placeholder", "title", "alt"].map(name => el.getAttribute(name));
      // Only buttons display their value as a caption. Never read an
      // editable field's contents or send the text outside the document.
      if (input === "submit" || input === "button") hints.push(el.getAttribute("value"));
      for (const hint of hints) budget.help -= hint?.length ?? 0;
      if (budget.help < 0) return true;
      for (const name of ["aria-labelledby", "aria-describedby", "aria-details"]) {
        const ids = el.getAttribute(name);
        if (!ids) continue;
        const targets = [];
        for (const id of ids.split(/\s+/)) {
          if (!references.has(id)) references.set(id, source.reference(id));
          const pair = references.get(id);
          if (el.removeText && !pair[1].trim()) return true;
          // Repeated ID references can expand beyond the size of the page.
          budget.help -= pair[1].length + 1;
          if (budget.help < 0 || budget.nodes < 0) return true;
          targets.push(pair);
        }
        for (const i of [0, 1]) hints.push(targets.map(pair => pair[i]).join(" "));
      }
      // Either the nav or its enclosing header may name the account
      // menu. Exempt only the landmark of an already verified link.
      if (el.accountLandmark && /^account$/i.test(hints[0]?.trim()) &&
          !hints.slice(1).some(Boolean) && el.caption?.every(t => /^upload\s+cv$/i.test(t.trim()))) continue;
      // A verified action may repeat its caption. Extra help must not
      // change what it removes, e.g. a hidden "Delete permanently".
      if (el.removeText) {
        if (hints.some(hint => hint && normalise(hint) !== el.removeText)) return true;
        hints.length = 0;
      }
      // An accessible name can contain half of a command and its
      // description the rest. Also read each hint on its own.
      const parts = [...new Set([...(el.caption || []), ...hints].filter(Boolean))];
      // The same "Apply here" caption can change from an on-page link
      // to a different submission route. Never keep its destination.
      if (el.alternate && (parts.length ? parts.some(part => applyLink(part, el.before)) : applyLink("", el.before))) return true;
      if (parts.some(text => check([text], field)) || (parts.length > 1 && check(parts, field))) return true;
      if (el.context && (parts.some(text => checkLabel(text, field, ...el.context)) ||
          (parts.length > 1 && checkLabel(parts.join(" "), field, ...el.context)))) return true;
    }
    return false;
  }

  if (lines) return (!!help && checkHelp(help, { help: 100_000, nodes: Infinity })) || check(lines) ||
    labels.some(label => typeof label === "string" ? check([label], "file") :
      checkLabel(label.text, label.field, label.before, label.after));

  // Install once in the worker's pinned document. Read the live state
  // again on each step, including immediately before submit.
  function visible(el) {
    if (el.closest("script,style,template,noscript")) return false;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") return false;
    if (el.getClientRects().length) return true;
    if (el.closest("details:not([open])")) {
      for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).display === "none") return false;
      return true;
    }
    if (style.display !== "contents") return false;
    const range = document.createRange();
    range.selectNodeContents(el.shadowRoot || el);
    return !!range.getClientRects().length;
  }

  function documentField(el) {
    const control = el.localName === "label" ? el.control : el;
    if (control?.matches("input[type=file]")) return "file";
    return control?.matches("textarea") ? "textarea" : null;
  }

  function generatedWords(el) {
    for (const pseudo of ["::before", "::after"]) {
      const content = getComputedStyle(el, pseudo).content;
      if (content !== "none" && content !== "normal" && /[\p{L}*]/u.test(content)) return true;
    }
    return false;
  }

  function adjacentText(el, after, budget, buttons = false) {
    const side = after ? "nextSibling" : "previousSibling";
    let s = "";
    // A link can supply a word of a longer instruction. Don't make
    // a separate Apply link part of a field label or another link.
    const separateLinks = el.matches("a,label");
    const inline = (separateLinks ? "" : "a,") + "span,em,strong,b,i,small,mark,u";
    const boundary = (separateLinks ? "a," : "") + "button,input,textarea,select";
    let node = el;
    for (let i = 0; i < 16 && s.length < 120; i++) {
      if (!node[side] && node.parentElement?.matches(inline)) {
        node = node.parentElement;
        continue;
      }
      node = node[side];
      if (!node) break;
      if (node === el.control || node.nodeType === Node.COMMENT_NODE || node.matches?.("br,wbr") ||
          (node.nodeType === Node.ELEMENT_NODE && !visible(node))) continue;
      let part;
      if (node.nodeType === Node.TEXT_NODE) part = node.data;
      else if ((node.matches?.(inline) || (buttons && node.matches?.("button,[role=menuitem]"))) &&
          !node.querySelector(boundary)) part = caption(node, budget)[1];
      else break;
      s = after ? s + " " + part.slice(0, 120) : part.slice(-120) + " " + s;
    }
    return s.trim();
  }

  // Named help can itself use an image, an accessible name or line
  // breaks. Its container may be hidden even when the control is visible.
  function caption(root, budget, named = false, verified = []) {
    const parts = [];
    if (root) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      for (let node = root; node; node = walk.nextNode()) {
        if (--budget.nodes < 0) break;
        const text = node.nodeType === Node.TEXT_NODE;
        const el = text ? node.parentElement : node;
        if (el.closest("script,style,noscript,textarea,select,input") || (!named && !visible(el))) continue;
        if (!named) {
          // A group's name is not the contents of a verified advert or
          // all the labels in a form. Those are checked separately.
          const label = el.closest("label");
          if (label && label !== root && root.contains(label) && documentField(label)) continue;
          if (verified.some(body => root.contains(body) && body.contains(el))) continue;
          if (text && el.shadowRoot && !node.assignedSlot) continue;
        }
        if (text) parts.push(node.data);
        else if (el.matches("br")) parts.push(" ");
        else if (el.matches("img[alt]")) parts.push(el.alt);
        else if ((named || el !== root) && el.hasAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
      }
    }
    return [parts.join(""), parts.join(" ")];
  }

  // A normal TreeWalker stops at each shadow host. Visit open roots and
  // slotted children in place so "No <slot>AI</slot>" stays together.
  // Use a stack, with one budget across the page and all its components.
  function* pageNodes(roots, budget) {
    function children(node) {
      if (node.shadowRoot) {
        roots.push(node.shadowRoot);
        return node.shadowRoot.childNodes;
      }
      if (node.localName === "slot" && node.assignedNodes) {
        const assigned = node.assignedNodes();
        if (assigned.length) return assigned;
      }
      return node.childNodes;
    }
    const stack = [children(document.body).values()];
    while (stack.length) {
      const { value: node, done } = stack.at(-1).next();
      if (done) {
        stack.pop();
        continue;
      }
      if (--budget.nodes < 0) return;
      if (node.nodeType === Node.ELEMENT_NODE) stack.push(children(node).values());
      else if (node.nodeType !== Node.TEXT_NODE) continue;
      yield node;
    }
  }

  // Only a plain section of contact controls may use a personal details
  // heading. A second use of its ID elsewhere must see the original text.
  function contactHeading(el) {
    if (!el.matches("form fieldset > legend:first-child,form section > :is(h2,h3,h4,h5,h6):first-child") ||
        el.childNodes.length !== 1 || el.getAttributeNames().some(name => !/^(?:id|class)$/.test(name))) return false;
    const group = el.parentElement;
    if (group.getAttributeNames().some(name => !/^(?:id|class|aria-labelledby)$/.test(name)) ||
        (group.hasAttribute("aria-labelledby") && (!el.id || group.getAttribute("aria-labelledby") !== el.id ||
          el.getRootNode().getElementById(el.id) !== el)) || generatedWords(el) || generatedWords(group)) return false;
    if ([...group.childNodes].some(node => node !== el && (node.nodeType === Node.TEXT_NODE ?
        node.data.trim() : !node.matches?.("label,input")))) return false;
    const labels = [...group.querySelectorAll("label")];
    if (labels.length !== group.querySelectorAll("input").length ||
        group.querySelector("label :not(input),[title],[alt],[placeholder],[aria-description],[aria-describedby],[aria-details],[aria-labelledby]")) return false;
    const contact = /^(?:(?:(?:first|last|full) )?name|surname|e-?mail(?: address)?|(?:mobile|phone|telephone)(?: number)?)$/i;
    return labels.length && labels.every(label => {
      const input = label.control;
      if (!input?.matches("input:is([type=email],[type=tel],[type=text],:not([type])):enabled") ||
          !group.contains(input) || !visible(input) || generatedWords(label) || generatedWords(input)) return false;
      const names = [label.textContent.trim(), label.ariaLabel, input.ariaLabel].filter(Boolean);
      return names.length && names.every(name => contact.test(name));
    });
  }

  function letterCaption(el, budget) {
    // The native form reader also sees CSS markers on a textarea's
    // accessible name. Require a unique, standalone name, not a help
    // paragraph or a caption shared with a different control.
    if (el.getRootNode() !== document || !el.matches("span[id]") || !el.id || /\s/.test(el.id) ||
        el.getAttributeNames().some(name => !/^(?:id|class)$/.test(name)) ||
        el.closest("label,a,button,[role=button],[contenteditable]") ||
        el.childElementCount || !/^cover(?:ing)? letter$/.test(normalise(el.textContent)) ||
        adjacentText(el, false, budget) || adjacentText(el, true, budget)) return false;
    const id = CSS.escape(el.id);
    if (document.querySelectorAll("#" + id).length !== 1) return false;
    const owners = document.querySelectorAll("[aria-labelledby~=" + id + "],[aria-describedby~=" + id + "],[aria-details~=" + id + "]");
    const input = owners[0];
    return owners.length === 1 && input.matches("textarea:enabled") && input.form?.contains(input) &&
      input.getAttribute("aria-labelledby")?.trim() === el.id && visible(input);
  }

  // Pseudo-elements are absent even from a verified description's
  // innerText. Inspect their words in place, before skipping that region.
  function generatedNotice(el, budget) {
    const words = globalThis.__jobsExtraInstructions.generatedText(el);
    if (!words) return false;
    budget.help -= words.length;
    if (budget.help < 0) return true;
    if (!/\p{L}/u.test(words)) return false;
    const label = el.closest("label");
    const field = label && documentField(label);
    // The form reader resolves a plain requirement marker on a field.
    if (/^[\s*(]*(?:optional|required|mandatory)(?: field)?[\s*)]*$/i.test(words) &&
        (field || letterCaption(el, budget))) return false;
    if (check([words], field)) return true;
    const text = caption(el, budget)[1];
    const before = adjacentText(el, false, budget);
    const after = adjacentText(el, true, budget);
    return budget.nodes < 0 || addsNotice(before, [words], text + " " + after) ||
      (!!text && addsNotice(before + " " + text, [words], after));
  }

  function outside(verified, widgets, picker, removal, roots, budget) {
    const blocks = [];
    const accountLandmarks = new Set();
    const contactGroups = new Set();
    let block;
    let content = [];
    if (generatedNotice(document.documentElement, budget) || generatedNotice(document.body, budget)) return;
    for (const node of pageNodes(roots, budget)) {
      const text = node.nodeType === Node.TEXT_NODE;
      if (!text && generatedNotice(node, budget)) return;
      if (!text && !node.matches("br,img[alt]")) continue;
      const el = text ? node.parentElement || node.parentNode.host : node;
      if (!el || el.closest("textarea,select")) continue;
      // innerText omits collapsed content and the host's shadow tree.
      if (verified.some(body => body.contains(node)) && !el.closest("details:not([open])")) continue;
      if (!visible(el)) continue;
      let value = text ? node.data : el.alt || " ";
      budget.text -= value.length;
      if (budget.text < 0) return;
      // Keep an object for adjacent requests such as "Redact" or "Omit".
      if (text && /^(?:your\s+)?personal\s+(?:details|information)$/i.test(value.trim()) && contactHeading(el)) {
        contactGroups.add(el.parentElement);
        value = "Your contact details";
      }
      // Keep the object for a separate instruction, just as for a picker.
      if (text && el.localName === "a" && el.childNodes.length === 1 && el.getAttribute("href")?.trim() &&
          el.getRootNode() === document && el.matches(accountUpload.selector) &&
          accountUpload.matches(el, location.origin, el.getAttributeNames(), value, el.parentElement.textContent) &&
          !generatedWords(el) && !generatedWords(el.parentElement) &&
          !adjacentText(el.parentElement, false, budget) && !adjacentText(el.parentElement, true, budget)) {
        const nav = el.parentElement;
        // A second control would suppress the header caption in checkHelp.
        // Verify the entire named landmark before shortening its link.
        const header = nav.closest("header[aria-label]");
        if (!header || (header === nav.parentElement && header.childElementCount === 1 && !generatedWords(header) &&
            [header, nav].every(node => node.getAttributeNames().every(name => /^(?:id|class|role|aria-label)$/.test(name))) &&
            !adjacentText(header, false, budget) && !adjacentText(header, true, budget))) {
          value = "CV";
          accountLandmarks.add(nav);
          if (header) accountLandmarks.add(header);
        }
      }
      const label = el.closest("button,label,[role=menuitem]");
      if (label && (label.control || label.matches("button,[role=menuitem],[for]"))) {
        if ((label === picker || (label === removal && text)) && !el.closest("details:not([open])") &&
            !adjacentText(label, false, budget) && !adjacentText(label, true, budget)) continue;
        if (!widgets.has(label)) widgets.set(label, []);
        widgets.get(label).push(value);
        // Check only the immediate neighbouring words with this caption.
        // A field in the next section must not complete a new instruction.
        continue;
      }
      let parent = el;
      while (parent.parentElement && /^(?:inline|contents)$/.test(getComputedStyle(parent).display)) parent = parent.parentElement;
      if (parent !== block) {
        if (content.length) blocks.push(content);
        block = parent;
        content = [];
      }
      content.push(value);
    }
    if (content.length) blocks.push(content);
    return { blocks, accountLandmarks, contactGroups };
  }

  // A slot displays text from the light DOM, already in the saved
  // advert, between words in a shadow tree that innerText omitted.
  function slotNotice(root, verified, budget) {
    for (const slot of root.querySelectorAll("slot")) {
      const style = getComputedStyle(slot);
      if (!slot.assignedNodes || !visible(root.host) || style.display === "none" || style.visibility === "hidden") continue;
      const nodes = slot.assignedNodes().filter(node => verified.some(body => body.contains(node)));
      if (!nodes.length) continue;
      const before = adjacentText(slot, false, budget);
      const after = adjacentText(slot, true, budget);
      if (!before && !after) continue;
      const range = document.createRange();
      const parts = [];
      for (const node of nodes) {
        range.selectNodeContents(node);
        if (!range.getClientRects().length) continue;
        const part = node.nodeType === Node.TEXT_NODE ? node.data : caption(node, budget)[1];
        budget.text -= part.length;
        if (budget.nodes < 0 || budget.text < 0) return true;
        parts.push(part);
      }
      const text = parts.join(" ");
      if ((before && addsNotice("", [before], text.slice(0, 160))) ||
          (after && addsNotice(text.slice(-160), [after], ""))) return true;
    }
    return false;
  }

  globalThis.__jobsExtraInstructions = (verified = [], picker = null, removeOption = null) => {
    const board = location.hostname.replace(/^www\./, "");
    const budget = { nodes: 100_000, text: 1_000_000, help: 100_000 };
    const roots = [document.body];
    const widgets = new Map();
    // Only NIJobs can identify a newly opened menu belonging to the
    // original CV. A matching button elsewhere is still an instruction.
    const removeText = normalise(removeOption?.innerText || "");
    const removal = /^remove (?:this )?(?:file|attachment)$/.test(removeText) ? removeOption : null;
    if (removeOption && !removeText) return true;
    const page = outside(verified, widgets, picker, removal, roots, budget);
    if (!page || budget.nodes < 0) return true;
    const { blocks, accountLandmarks, contactGroups } = page;

    // ID references and their cache belong to one tree. A same-named
    // element in another component must never provide a control's help.
    for (const root of roots) {
      if (root.host && verified.length && slotNotice(root, verified, budget)) return true;
      if (checkHelp({
        *visible(selector, captioned, inline) {
          for (const el of root.querySelectorAll(selector)) {
            if (!visible(el) || contactGroups.has(el)) continue;
            const alternate = el.matches("a[href]") && (el.protocol === "mailto:" ||
              (/^https?:$/.test(el.protocol) && el.hostname !== board && !el.hostname.endsWith("." + board)));
            const body = verified.includes(el);
            const subject = alternate || el.matches(captioned) ? el : el.querySelector(":scope > legend");
            const joined = el.matches(inline);
            yield {
              localName: el.localName,
              accountLandmark: accountLandmarks.has(el),
              documentField: documentField(joined ? el.closest("label") || el : el),
              removeText: removeOption?.contains(el) ? removeText : null,
              alternate,
              before: alternate ? adjacentText(el, false, budget) : "",
              context: body ? [caption(el, budget)[1].slice(-160), ""] :
                joined ? [adjacentText(el, false, budget), adjacentText(el, true, budget)] : null,
              // The worker has verified the action word. Keep its object so
              // a further hint like "not permitted" still has a subject.
              caption: el === picker ? ["CV", "CV"] : el === removal ? ["file", "file"] :
                !body && subject ? caption(subject, budget, false, verified) : null,
              getAttribute: name => el === picker && ["aria-label", "title", "aria-labelledby"].includes(name) ? null : el.getAttribute(name),
            };
          }
        },
        reference(id) {
          return caption(root.getRootNode().getElementById(id), budget, true);
        },
      }, budget)) return true;
    }
    // Keep widgets separate. Only genuine field labels can be ordinary
    // requirement markers. A button can also carry a new direction.
    for (const [el, parts] of widgets) {
      const field = documentField(el);
      const buttons = el.matches("button,[role=menuitem]");
      const before = adjacentText(el, false, budget, buttons);
      const after = adjacentText(el, true, budget, buttons);
      if (budget.nodes < 0) return true;
      if (checkLabel(parts.join(""), field, before, after) || checkLabel(parts.join(" "), field, before, after)) return true;
    }
    return check(blocks.map(parts => parts.join(""))) ||
      (blocks.some(parts => parts.length > 1) && check(blocks.map(parts => parts.join(" "))));
  };

  // innerText omits CSS labels. The rendered text and the spoken
  // alternative ("*" / "required") can each add an instruction.
  // Callers bound the traversal and decide which markers they recognise.
  globalThis.__jobsExtraInstructions.generatedText = (el, named = false) => {
    const parts = [];
    for (const pseudo of ["::before", "::after"]) {
      const style = getComputedStyle(el, pseudo);
      const content = style.content;
      if (!content || content === "none" || content === "normal" ||
          style.display === "none" || style.visibility !== "visible") continue;
      // A display:contents span can generate visible text without a
      // box of its own. A hidden ancestor suppresses the entire label.
      if (!named && !parts.length) {
        let box = el;
        while (box && getComputedStyle(box).display === "contents") box = box.parentElement || box.getRootNode().host;
        if (!box?.getClientRects().length) return "";
      }
      parts.push(content.replace(/"\s*(?:\/\s*)?"/g, " ").replace(/^"|"$/g, ""));
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };

  // A familiar visible caption cannot authorise a different accessible
  // action. Check each source independently, joining only the parts of
  // one ID list. Names can refer to hidden text outside the form.
  globalThis.__jobsExtraInstructions.actionMatches = (el, pattern) => {
    const clean = value => value.trim().replace(/\s+/g, " ").toLowerCase();
    const matches = value => pattern.test(clean(value));
    const budget = { nodes: 512 };
    const root = el.getRootNode();
    const action = el.matches("button,input,[role=button],[role=radio],[role=menuitem]");
    const children = action ? el.querySelectorAll("*") : [];
    if (children.length > budget.nodes) return false;
    const owners = [el, ...(el.labels || []), ...children];
    // Generated words and SVG titles can extend the spoken action while
    // leaving innerText unchanged. Decorative icons alone are fine.
    function plain(node) {
      if (node.matches("svg title") && !node.closest("[aria-hidden=true i]") && node.textContent.trim()) return false;
      if (node.matches("img[alt][aria-label]") && clean(node.alt) !== clean(node.ariaLabel)) return false;
      return !generatedWords(node);
    }
    for (const owner of owners) {
      if (!plain(owner) || (owner.matches("[aria-hidden=true i]") && owner.innerText?.trim())) return false;
      if (owner.matches("label") && !caption(owner, budget).some(matches)) return false;
      for (const attr of ["aria-label", "aria-description", "title", "alt"]) {
        const value = owner.getAttribute(attr);
        if (value && !matches(value)) return false;
      }
      for (const attr of ["aria-labelledby", "aria-describedby", "aria-details"]) {
        if (!owner.hasAttribute(attr)) continue;
        const ids = owner.getAttribute(attr).trim().split(/\s+/);
        if (ids.length > 32) return false;
        const parts = [];
        for (const id of ids) {
          if (!id) return false;
          const targets = root.querySelectorAll("#" + CSS.escape(id));
          const target = targets[0];
          if (targets.length !== 1 || target.id !== id || !plain(target) ||
              target.matches("input,textarea,select") || target.querySelector("input,textarea,select")) return false;
          const pair = caption(target, budget, true);
          if (!pair[1].trim() || budget.nodes < 0 || [...target.querySelectorAll("*")].some(node => !plain(node))) return false;
          // caption includes a named target's own aria-label. Do not
          // count it twice when a control repeats its name as plain text.
          if (target.ariaLabel && !target.childElementCount) {
            const words = clean(target.textContent);
            if (words && words !== clean(target.ariaLabel) && !matches(words)) return false;
            pair.fill(target.ariaLabel);
          }
          parts.push(pair);
        }
        if (![0, 1].some(i => matches(parts.map(pair => pair[i]).join(" ")))) return false;
      }
    }
    return budget.nodes >= 0;
  };

  // Let the board finish the current turn, including queued reactions to a
  // contact edit or chooser click. Even a brief takeover ends this attempt.
  globalThis.__jobsExtraInstructions.waitForHandlers = async () => {
    if (document.hasFocus()) return false;
    let interrupted = false;
    const interrupt = () => { interrupted = true; };
    window.addEventListener("focus", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      return !interrupted && !document.hasFocus();
    } finally {
      window.removeEventListener("focus", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
    }
  };
}

// The server can use the pure text rules without a DOM or a browser.
export const { startsRequest, additionalRequest, writingBackground, keepsToolContext, writingRequest, writingFollowUp } = advertNotices("requests");
