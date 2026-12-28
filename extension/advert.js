// Loaded in the isolated world before capture or the first check of a new
// document. The listing hash covers only the verified description. A separate
// section or a new instruction on the form must never expand that permission.
void (globalThis.__jobsExtraInstructions = (descriptions = []) => {
  const heading = /^(?:(?:how (?:to|do i)|to) apply(?: for (?:this|the) (?:job|role|post|position|vacancy))?|application (?:instructions|process|requirements|details))(?:\s*[:?!.–—-]|$)/i;
  const blocks = "h1,h2,h3,h4,h5,h6,[role=heading],summary,strong,b,dt,p,li,div,section,aside";
  for (const el of document.querySelectorAll(blocks)) {
    if (descriptions.some(body => body.contains(el) || el.contains(body))) continue;
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
    // Do not interpret the combined text of an entire form as a single
    // instruction. Its labels and linked help are checked with each control.
    if (el.matches("div,section,aside") && el.querySelector("form,input,button,textarea,p,div,section")) continue;
    const s = el.innerText.trim().replace(/\s+/g, " ");
    if (heading.test(s)) return true;
    // Smart Apply displays this alert while the required CV slot is empty.
    if (el.matches("[role=alert]") && /^please upload your cv file[.!]?$/i.test(s)) continue;
    if (/\b(?:own (?:words|work)|without (?:outside )?(?:assistance|help))\b/i.test(s) ||
        (/\b(?:ai|a\.i|chat\s?gpt|artificial intelligence)\b/i.test(s) && /\b(?:no|not|use|used|using|generated|permitted|prohibited|banned|allowed|declare)\b/i.test(s)) ||
        (/\b(?:cvs?|résumés?|cover(?:ing)? (?:letters?|notes?|messages?)|(?:personal|supporting) statements?)\b/i.test(s) &&
         /\b(?:no|not|only|without|must|mandatory|please|send|submit|include|attach|provide|require[ds]?)\b/i.test(s))) return true;
  }
  return false;
});
