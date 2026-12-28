// Chrome serialises just this function for its isolated world. The URL
// importer supplies plain text blocks to the same check. Neither returns
// page contents or contact details. A hit can only stop an application.
export function advertNotices(lines, labels = []) {
  const heading = /(?:(?:\bhow (?:to|do i)|^to) apply(?: for (?:this|the) (?:job|role|post|position|vacancy))?|^application (?:instructions|process|requirements|details))(?:\s*[:?!.–—-]|$)/;
  // This text wasn't used to assess or draft for the vacancy. Flag
  // evidence of a task here, even if the same instruction would be simple
  // to fulfil had it appeared inside the verified advert.
  const tool = /\b(?:ai|a\. ?i|gen[ -]?ai|chat[ -]?gpt|llms?|language models?|artificial intelligence|copilot|gemini|claude|(?:chat ?)?bots?|text generators?|(?:generative|writing|automated) (?:tools?|assistants?|models?|software))\b/;
  const documentName = /\b(?:c\.? ?v\.?s?|resumes?|curriculum vitae|cover(?:ing)?[ -]?(?:letters?|notes?|messages?)|letters? of (?:application|interest|motivation)|(?:personal|supporting|application) statements?|statement of (?:suitability|interest|support))\b/;
  const material = /\b(?:salary|notice period|availability|criteria|criterion|person specification|referees?|references?|portfolios?|samples?|certificates?|documents?|forms?|questions?|declarations?|transcripts?|videos?|examples?|proof of|your (?:name|address|contact details)|registration link|link to your)\b/;
  const direction = /\b(?:no|not|cannot|can't|don't|won't|only|without|leave|omit|skip|reject\w*|refus\w*|accept\w*|must|should|mandatory|please|need|send|supply|submit|include|attach|provide|enclose|keep|require[ds]?|maximum|pages?|words?|(?<!\w\.)(?:pdf|docx?))\b/;

  function authorship(s) {
    if (/\b(?:own (?:words|work)|(?:entirely|wholly|solely) (?:my|your|their) own|sole author|unaided|unassisted|ghostwriters?|human authorship|must be yours|(?:without|no) (?:outside |external |third[- ]party )?(?:assistance|help)|(?:assistance|help) from (?:a )?third part\w*)\b/.test(s)) return true;
    if (/\b(?:(?:re)?(?:writ(?:es?|ing|ten)|wrote)|draft(?:s|ed|ing)?|(?:compos|prepar|complet|produc|creat)(?:es?|ed|ing))\b/.test(s) &&
        /\b(?:on (?:your|their) behalf|myself|yourself|yourselves|themselves|by (?:you|them|the applicants?)|(?:no one|nobody|anyone|someone) else|another person|other people(?= (?:must not|cannot|may not|should not|can't|mustn't))|a (?:friend|relative)|must be the (?:person|one) who)\b/.test(s)) return true;
    if (/\b(?:no|without) automated (?:drafting|writing|assistance|help)\b/.test(s)) return true;
    if (/\b(?:generated (?:answers?|responses?|content)|(?:auto|machine)[- ]generated applications?|tool to (?:generate|draft|write))\b/.test(s)) return true;
    if (!tool.test(s)) return false;
    const use = s.replace(/\bwe (?:do not |don't )?use (?:(?:generative )?ai|automated tools) to (?:screen|sift|assess|shortlist) (?:applicants|applications|candidates)\b/g, "")
      .replace(/\bno (?:prior |previous )?ai experience (?:is )?(?:necessary|required)\b/g, "");
    return tool.test(use) && /\b(?:no|not|don't|cannot|must|your|using|used|generated|draft\w*|write|written|permitted|prohibit\w*|forbid\w*|ban\w*|allowed|declar\w*|disclos\w*|flagged|credited|cited|acknowledged|reported|withdrawn|against|breach|steer clear|alone|only|disqualif\w*)\b/.test(use);
  }

  function extra(s, previousTool) {
    if (!s) return false;
    if (/\b(?:signed by hand|handwritten|hand[- ]written|(?:only|signed) applications|wet signature)\b/.test(s)) return true;
    if ((previousTool || tool.test(s)) && /\b(?:(?:not|don't|cannot) use (?:it|them)|(?:declare|disclose|acknowledge) (?:it|this|any use))\b/.test(s)) return true;
    if (authorship(s) || (documentName.test(s) && direction.test(s))) return true;
    if (/\breference #?\d+\b/.test(s) && /\b(?:write|mark|mention|put|quoted|quoting|cite|enter|subject|reference #?\d+ (?:on|in|with))\b/.test(s)) return true;
    if (material.test(s) && (direction.test(s) || /\b(?:add|return|state|specify|tell us|remove|complete|indicate|respond to|use|address|give|share)\b/.test(s))) return true;
    if (/\b(?:apply|applications?(?: submitted| made)?) (?:only )?(?:by|via|through|at|using|in writing|in person)\b/.test(s)) return true;
    if (/\b(?:(?<!\brespond to )written applications? to|text (?!messages\b)["']?[\w-]+["']? to \+?\d+)\b/.test(s)) return true;
    if (/\b(?:application packs?|before (?:you apply|applying)|prior to applying|e-?mail (?:us|your application)|register on|only accept applications)\b/.test(s)) return true;
    if (/\b(?:applications? [^.!?;]{0,60}(?:only|not accepted|must|on our|via|through|emailed|in person)|(?:not|don't|cannot) accept applications?)\b/.test(s)) return true;
    if (s.includes("@") && /\b(?:send|apply|e-?mail|submit|forward)\b/.test(s)) return true;
    if (/\b(?:quote|tell us|let us know|(?:explain|describe|outline|state|say|indicate) (?:why|how|which|when|what)|(?:start|begin) .{1,40} with|(?:please |must )?answer (?:when|the|these|in)|give the reason|list any)\b/.test(s)) return true;
    if (/\b(?:please confirm|confirm (?:whether|that|you)|(?:attach|provide|send|upload) (?:your |a )?(?:current )?driving licence)\b/.test(s)) return true;
    if (/\b(?:anonymous|anonymi[sz]e|(?:identifying|personal) (?:information|details)|file ?name|file size|combined size|subject line|(?:role|vacancy|application|job) (?:reference|number)|(?:opening|first) line|name both files|save (?:in|as))\b/.test(s)) return true;
    return /\b(?:\d+|one|two|single)[ -](?:a4 )?(?:pages?|words?|characters?)\b|\b(?:use|complete|follow) (?:our|the|this) (?:attached |provided )?template\b/.test(s);
  }

  function check(blocks, control = false) {
    let pending = "";
    let label = "";
    let previousTool = false;
    let awaitingAnswer = false;
    for (const raw of blocks) {
      const s = raw.normalize("NFKD").replace(/[\p{M}\u00ad\u200b-\u200d]/gu, "")
        .toLowerCase().replace(/[’‘]/g, "'").replace(/[\s•]+/g, " ").trim();
      if (!s) continue;
      if (heading.test(s)) return true;
      // A definition list can put "CV?" and "Not accepted" in separate blocks.
      if (awaitingAnswer && /^(?:yes|no|not|never|required|mandatory)\b/.test(s)) return true;
      awaitingAnswer = false;
      const row = label ? label + " " + s : s;
      label = /^(?:job reference|salary):?$/.test(s) ? s : "";
      if (control && /^(?:(?:upload )?your cv|(?:add a )?cover(?:ing)? (?:letter|message))(?: \*| required| \((?:required|optional)\))?$/.test(s)) continue;
      // These controls have separate label and state checks in the live
      // form. Never extend a heading or file name into the next widget.
      if (s === "already uploaded your cv? sign in to apply instantly" ||
          /^signed in as [^\s@]+@[^\s@]+$/.test(s) ||
          /^(?:ready|additional questions|action required|not uploaded|supporting files|please upload your cv file[.!]?)$/.test(s)) {
        if (extra(pending, previousTool)) return true;
        pending = "";
        previousTool = false;
        continue;
      }
      if (!control && /^if you have (?:any )?questions,? (?:please )?contact us[.!]?$/.test(s)) continue;
      // Treat wrapping, including one word per block, like normal spaces.
      let text = pending ? pending + " " + s : s;
      // A completed fact row can span a label and a separate value.
      // Keep the noun so "Include the" or "must be quoted" still binds.
      const reference = /^job reference:? (#?\d+)$/.exec(row);
      if (!control && reference) text = text.slice(0, -row.length) + "reference " + reference[1];
      if (!control && /^salary:? not disclosed$/.test(row)) text = text.slice(0, -row.length) + "salary";
      if (pending && heading.test(text)) return true;
      // Keep a bounded overlap through unusually long runs without stops.
      const end = /[.!?;]$/.test(s) && !/\b[ac]\.$/.test(s);
      if (end || text.length >= 480) {
        if (extra(text, previousTool)) return true;
        previousTool = tool.test(text);
        awaitingAnswer = s.endsWith("?") && (documentName.test(text) || previousTool);
        pending = end ? "" : text.slice(-180);
      } else {
        pending = text;
      }
    }
    return extra(pending, previousTool);
  }

  // Check widget labels on their own. Joining an unrelated file size
  // message and a "save my CV" checkbox would invent a restriction.
  function notices(blocks, widgets) {
    return check(blocks) || widgets.some(text => check([text], true));
  }
  if (lines) return notices(lines, labels);

  // Install once in the worker's pinned document. Re-read visible text
  // (and closed details) on each step, including immediately before submit.
  function* outside(verified, widgets) {
    const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let block;
    let content = [];
    for (let node; (node = text.nextNode());) {
      const el = node.parentElement;
      if (!el || verified.some(body => body.contains(node))) continue;
      if (el.closest("script,style,template,noscript,button,textarea,select,[hidden]")) continue;
      if ((!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") && !el.closest("details:not([open])")) continue;
      const label = el.closest("label");
      if (label?.control) {
        widgets.add(label);
        continue;
      }
      const parent = el.closest("h1,h2,h3,h4,h5,h6,[role=heading],summary,dt,dd,p,li,div,section,article,aside,footer,form,main,label");
      if (parent !== block) {
        if (content.length) yield content;
        block = parent;
        content = [];
      }
      content.push(node.data);
    }
    if (content.length) yield content;
  }
  globalThis.__jobsExtraInstructions = (verified = []) => {
    // The same text nodes may be parts of one word or separated by a
    // line break, nested markup or CSS. One DOM read covers both readings.
    const widgets = new Set();
    const blocks = Array.from(outside(verified, widgets));
    return notices(blocks.map(parts => parts.join("")), Array.from(widgets, label => label.innerText)) ||
      (blocks.some(parts => parts.length > 1) && check(blocks.map(parts => parts.join(" "))));
  };
}
