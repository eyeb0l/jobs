// The listing hash covers only the verified description. Check other text
// locally in Chrome's isolated world, including on the follow-on form. Never
// return the page's contents or contact details to the worker.
void (globalThis.__jobsExtraInstructions = (verified = []) => {
  const heading = /^(?:(?:how (?:to|do i)|to) apply(?: for (?:this|the) (?:job|role|post|position|vacancy))?|application (?:instructions|process|requirements|details))(?:\s*[:?!.–—-]|$)/i;
  function extra(value) {
    const s = value.toLowerCase().replace(/\s+/g, " ").trim();
    if (heading.test(s)) return true;
    // Smart Apply validates this exact alert while its required CV slot is empty.
    if (/^please upload your cv file[.!]?$/.test(s)) return false;
    if (/\b(?:own (?:words|work)|unaided|unassisted|must be yours|(?:without|no) (?:outside )?(?:assistance|help)|(?:written|prepared|produced|drafted) on your behalf)\b/.test(s)) return true;
    if (/\b(?:ai|a\. ?i|gen[ -]?ai|chat[ -]?gpt|llms?|language models?|artificial intelligence|copilot|gemini|claude|(?:chat ?)?bots?|(?:generative|writing) (?:tools?|assistants?|models?|software))\b/.test(s) &&
        /\b(?:no|not|must|your|use[ds]?|using|generated|draft\w*|write|permitted|prohibited|banned|allowed|declar\w*|disclos\w*|withdrawn|against|breach|steer clear|alone|only)\b/.test(s) &&
        !/^we (?:do not |don't )?use (?:generative )?ai to (?:screen|assess|shortlist) (?:applicants|applications|candidates)[.!]?$/.test(s)) return true;
    if (/\b(?:apply|applications?) (?:only )?(?:by|via|through|at|using|in writing)\b/.test(s)) return true;
    if (/\b(?:please|must|should|required|mandatory|provide|submit|state|specify|tell us|attach|include)\b/.test(s) &&
        /\b(?:salary|notice period|availability|criteria|referees?|references?|portfolios?|samples?|certificates?|documents?|application forms?|questions?)\b/.test(s)) return true;
    if (/\b(?:use|complete|follow) (?:our|the|this) (?:attached |provided )?template\b/.test(s)) return true;
    return /\b(?:c\.? ?v\.?s?|résumés?|cover(?:ing)?[ -](?:letters?|notes?|messages?)|(?:personal|supporting) statements?)\b/.test(s) &&
      /\b(?:no|not|only|without|must|mandatory|please|send|submit|include|attach|provide|require[ds]?)\b/.test(s);
  }

  // Walk text once. A restriction can be a raw sibling of the verified
  // description, spread across inline elements or inside collapsed details.
  const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let block;
  let content = "";
  for (let node; (node = text.nextNode());) {
    const el = node.parentElement;
    if (!el || !node.data.trim() || verified.some(body => body.contains(node))) continue;
    if (el.closest("script,style,template,noscript,label,button,textarea,select,[hidden]")) continue;
    if ((!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") && !el.closest("details:not([open])")) continue;
    const parent = el.closest("h1,h2,h3,h4,h5,h6,[role=heading],summary,dt,dd,p,li,div,section,article,aside,form,main");
    if (parent !== block) {
      if (extra(content)) return true;
      block = parent;
      content = "";
    }
    content += " " + node.data;
  }
  return extra(content);
});
