// Chrome serialises just this function for its isolated world. The URL
// importer supplies plain text blocks to the same check. Neither returns
// page contents or contact details. A hit can only stop an application.
export function advertNotices(lines) {
  const heading = /^(?:(?:how (?:to|do i)|to) apply(?: for (?:this|the) (?:job|role|post|position|vacancy))?|application (?:instructions|process|requirements|details))(?:\s*[:?!.–—-]|$)/;
  const tool = /\b(?:ai|a\. ?i|gen[ -]?ai|chat[ -]?gpt|llms?|language models?|artificial intelligence|copilot|gemini|claude|(?:chat ?)?bots?|text generators?|(?:generative|writing) (?:tools?|assistants?|models?|software))\b/;
  const documentName = /\b(?:c\.? ?v\.?s?|resumes?|curriculum vitae|cover(?:ing)?[ -]?(?:letters?|notes?|messages?)|letters? of (?:application|interest|motivation)|(?:personal|supporting|application) statements?|statement of (?:suitability|interest|support))\b/;
  const direction = /\b(?:no|not|cannot|can't|don't|won't|only|without|leave|omit|skip|reject\w*|refus\w*|accept\w*|must|should|mandatory|please|send|supply|submit|include|attach|provide|enclose|keep|require[ds]?|maximum|pages?|words?|(?<!\w\.)(?:pdf|docx?))\b/;

  function extra(s) {
    if (heading.test(s)) return true;
    if (/\b(?:own (?:words|work)|unaided|unassisted|must be yours|(?:without|no) (?:outside )?(?:assistance|help)|(?:written|prepared|produced|drafted) on your behalf|(?:write|complete) (?:it|this) yourself|(?:wrote|drafted|prepared) .{0,55}myself)\b/.test(s)) return true;
    if (tool.test(s) && /\b(?:no|not|don't|cannot|must|your|using|used|generated|draft\w*|writ\w*|permitted|prohibited|banned|allowed|declar\w*|disclos\w*|withdrawn|against|breach|steer clear|alone|only)\b/.test(s)) return true;
    if (documentName.test(s) && direction.test(s)) return true;
    if (/\b(?:apply|applications?(?: submitted| made)?) (?:only )?(?:by|via|through|at|using|in writing)\b/.test(s)) return true;
    if (/\b(?:e-?mail (?:us|your application)|(?:call|telephone|phone|contact|visit) .{1,40} (?:before|prior to) applying)\b/.test(s)) return true;
    if (/\b(?:quote (?:the |job )?ref(?:erence)?|(?:explain|describe|outline|state|tell us) (?:why|how|which|when|what)|address the (?:person specification|criteria)|(?:start|begin) .{1,40} with)\b/.test(s)) return true;
    if (direction.test(s) || /\b(?:state|specify|tell us|remove|complete)\b/.test(s)) {
      if (/\b(?:salary|notice period|availability|criteria|referees?|references?|portfolios?|samples?|certificates?|documents?|application forms?|questions?|your (?:name|address|contact details))\b/.test(s)) return true;
    }
    return /\b(?:use|complete|follow) (?:our|the|this) (?:attached |provided )?template\b/.test(s);
  }

  function check(blocks) {
    let previous = "";
    for (const raw of blocks) {
      const s = raw.normalize("NFKD").replace(/[\p{M}\u00ad\u200b-\u200d]/gu, "")
        .toLowerCase().replace(/[’‘]/g, "'").replace(/[\s•]+/g, " ").trim();
      if (!s) continue;
      // Field labels are checked against the actual control. A complete
      // employer screening notice describes the recruiter, not the writer.
      if (s === "already uploaded your cv? sign in to apply instantly" ||
          /^(?:action required|not uploaded)$/.test(s) ||
          /^please upload your cv file[.!]?$/.test(s) ||
          /^we (?:do not |don't )?use (?:generative )?ai to (?:screen|assess|shortlist) (?:applicants|applications|candidates)[.!]?$/.test(s)) {
        previous = "";
        continue;
      }
      if (extra(s) || (previous && extra(previous + " " + s.slice(0, 180)))) return true;
      // Join neighbours and carry an unfinished phrase across another
      // wrap. Connecting distant headings turns “Complete your application”
      // and “Questions” into a task the applicant was never given.
      const fragment = /\b(?:do|not|use|a|the|to|of|with|your|by|for|an|any)$/.test(s);
      previous = /[.!?;]$/.test(s) ? "" : fragment ? (previous + " " + s).trim().slice(-180) : s.slice(-180);
    }
    return false;
  }

  if (lines) return check(lines);

  // Install once in the worker's pinned document. Re-read visible text
  // (and closed details) on each step, including immediately before submit.
  function* outside(verified) {
    const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let block;
    let content = "";
    for (let node; (node = text.nextNode());) {
      const el = node.parentElement;
      if (!el || verified.some(body => body.contains(node))) continue;
      if (el.closest("script,style,template,noscript,button,textarea,select,[hidden]")) continue;
      if (el.closest("label")?.control) continue;
      if ((!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") && !el.closest("details:not([open])")) continue;
      const parent = el.closest("h1,h2,h3,h4,h5,h6,[role=heading],summary,dt,dd,p,li,div,section,article,aside,form,main");
      if (parent !== block || node.previousSibling?.nodeName === "BR") {
        if (content) yield content;
        block = parent;
        content = "";
      }
      content += node.data;
    }
    if (content) yield content;
  }
  globalThis.__jobsExtraInstructions = (verified = []) => check(outside(verified));
}
