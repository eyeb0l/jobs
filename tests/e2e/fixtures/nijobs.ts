// Synthetic signed-in page. The advert and application have different IDs.
// Two buttons select destinations for one file input outside the page's main.
// The app clears the input and replaces the file card after an async upload.
export function signedInApplication(advert: string, company: string, questions = 0) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>
  <main>
    <article hidden><a href="${advert}">BI Analyst</a></article>
    <article><div>${company}</div><a href="${advert}">BI Analyst</a></article>
    <h1>Let's complete your application</h1>
    <article><h2>Contact details</h2><span>Ready</span>
      <label>First name <input required value="Alex"></label>
      <label>Last name <input required value="Example"></label>
      <label>Email address <input disabled value="alex@example.com"></label>
      <select aria-label="Country code" required><option value="GB">United Kingdom (+44)</option></select>
      <label>Phone number <input type="tel" required value="7700 900123"></label>
    </article>
    <article><h2>Experience</h2><span id="state">Ready</span>
      <div>CV</div>
      <div id="cv"><article><div>Original CV.pdf</div><span>Uploaded last week</span>
        <button type="button" aria-haspopup="menu" aria-controls="actions" id="menu">…</button></article></div>
      <div>Supporting files</div><div>optional</div>
      <div id="support"></div><button id="add" type="button">Add</button>
    </article>
    ${questions ? `<article id="questions"><h2>Additional questions</h2><span id="status">Action required</span>
      <div><p>1. Are you eligible to work in the United Kingdom? *</p>
        <button type="button" aria-pressed="false">Yes</button> <button type="button" aria-pressed="false">No</button></div>
      ${questions > 1 ? `<fieldset><legend>2. Will you require visa sponsorship? *</legend>
        <label><input type="radio" name="visa" value="y">Yes</label> <label><input type="radio" name="visa" value="n">No</label></fieldset>` : ""}
      </article>` : ""}
    <button type="button" data-testid="submit-button" aria-label="Send application" ${questions ? "disabled" : ""}>Send application</button>
  </main>
  <input hidden type="file" accept=".pdf,.doc,.docx,.rtf">
  <div id="actions" role="menu" aria-labelledby="menu" hidden>
    <div role="menuitem">Preview</div><div role="menuitem">Download</div>
    <button type="button" role="menuitem">Delete</button>
  </div>
  <div role="dialog" id="confirm" hidden>
    <h2>Are you sure you want to delete the file?</h2>
    <button type="button">Yes, delete</button> <button type="button">No, keep</button>
  </div>
  <script>
    const cv = document.querySelector("#cv");
    const menu = document.querySelector("#menu");
    const actions = document.querySelector("#actions");
    const picker = document.querySelector("input[type=file]");
    const send = document.querySelector("[data-testid=submit-button]");
    const historyLog = [];
    const attachments = {};
    let destination;
    const statusLabel = document.querySelector("#status");
    const selected = () => document.querySelectorAll('#questions [aria-pressed=true],#questions :checked');
    document.querySelectorAll("#questions button, #questions input").forEach(el => el.onclick = () => {
      if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", "true");
      historyLog.push("answer-" + (el.value || el.innerText));
      if (selected().length === ${questions}) {
        statusLabel.textContent = "Ready";
        send.disabled = false;
      }
    });
    function choose(slot) {
      historyLog.push("choose-" + slot);
      destination = slot;
      picker.click();
    }
    menu.onclick = () => {
      historyLog.push("open-menu");
      menu.setAttribute("aria-expanded", "true");
      actions.hidden = false;
    };
    actions.querySelector("button").onclick = () => {
      historyLog.push("delete");
      actions.hidden = true;
      document.querySelector("#confirm").hidden = false;
    };
    const experience = document.querySelector("#state");
    document.querySelector("#confirm button").onclick = () => {
      historyLog.push("confirm-delete");
      document.querySelector("#confirm").hidden = true;
      send.disabled = true;
      experience.textContent = "Action required";
      cv.innerHTML = '<div>Drag &amp; drop your CV</div><div>Min 8KB, Max 6MB per file</div><button type="button">Choose file</button><p role="alert">Please upload your CV file</p>';
      cv.querySelector("button").onclick = () => choose("cv");
    };
    document.querySelector("#add").onclick = () => choose("support");
    picker.onchange = async () => {
      const file = picker.files[0];
      const target = document.getElementById(destination);
      historyLog.push("upload-" + destination);
      target.setAttribute("aria-busy", "true");
      const selected = { name: file.name, size: file.size, header: await file.slice(0, 5).text() };
      attachments[destination] = selected;
      await fetch("/observed/" + destination, { method: "POST", body: JSON.stringify(selected) });
      picker.value = "";
      target.innerHTML = '<article><span></span><div>Uploaded today</div><button type="button" aria-haspopup="menu">…</button></article>';
      target.querySelector("span").textContent = file.name;
      target.removeAttribute("aria-busy");
      experience.textContent = "Ready";
      send.disabled = false;
    };
    send.onclick = async () => {
      historyLog.push("send");
      await fetch("/signed-in-submit", { method: "POST", body: JSON.stringify({ attachments, historyLog }) });
      location.assign(location.pathname.replace("/smart-apply", "/confirmation/success") + "?userFlow=ApplyExpress&locale=en_IE&applicationId=simulated");
    };
  </script></body></html>`;
}

export const signedInReceipt = (company: string) => `<!doctype html><main>
  <h1>Application <em>sent!</em></h1><p>You're officially in the running for this job</p>
  <article><div>${company}</div><div>BI Analyst</div><span>Applied</span></article>
  <a href="/job/900000000">Another job</a>
</main>`;
