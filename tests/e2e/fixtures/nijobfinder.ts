// Synthetic guest form shaped like the public page. The CV widget also has
// image controls, and required markers are label text, not HTML attributes.
export const host = "https://www.nijobfinder.co.uk";
export const title = "BI Analyst";
export const number = (i: number) => String(2098100 + i);
export const url = (i: number) => host + "/job/" + number(i) + "/bi-analyst/";
export const company = (i: number) => ["Linen Exchange", "Millfield Science", "Quay Records", "Orchard Lane", "Mourne Digital", "Canal House", "Linen Mill"][i];
export const description = "Write SQL and use Power BI, Excel and Python to automate reports in Belfast. " +
  "This permanent role involves preparing dashboards and reporting on operational data for busy teams across the organisation. Strong communication skills are desirable.";
export const posting = (i: number) => JSON.stringify({
  "@context": "https://schema.org/", "@type": "JobPosting", title, directApply: true,
  description: "<p>" + description + "</p>", hiringOrganization: { name: company(i) },
  jobLocation: [{ address: { addressLocality: "Belfast" } }], identifier: { value: "REF-" + i },
});
export const success = '<div class="mds-message mds-message--success"><p>You have successfully applied for this job</p></div>';
export const extraConsent = "<p>Submission authorises NIJobFinder to share your CV with recruiters.</p>";
export const guest = (i: number) => `<!doctype html><html><head><link rel="canonical" href="${url(i)}">
<script type="application/ld+json">${posting(i)}</script></head><body><main>
<h1>${title}</h1><dl><dt>Employer</dt><dd><a href="/employer/local">${company(i)}</a></dd></dl>
<a data-hook="apply-button" href="#application-form">Apply now</a>
<section id="job-description"><h2>Job Details</h2><div class="mds-prose"><p>${description}</p></div></section>
<a data-hook="apply-button" href="#application-form">Apply now</a>
<div id="application-form"><h2>Apply for ${title}</h2><p>Already uploaded your CV? <a href="/logon">Sign in</a> to apply instantly</p>
<p>Fields marked with an asterisk (*) are required</p>
<form class="js-google-recaptcha" method="POST" action="/job/${number(i)}" enctype="multipart/form-data" novalidate>
<input type="hidden" name="csrfToken" value="synthetic">
<input type="hidden" name="jobTitle" value="${title}">
<input type="hidden" name="jobReference" value="REF-${i}">
<input type="hidden" name="linkSource" value="JobDetails"><input type="hidden" name="JobAlertId" value="">
<label for="firstName">First name <span>required</span></label><input type="text" id="firstName" name="firstName">
<label for="lastName">Last name <span>required</span></label><input type="text" id="lastName" name="lastName">
<label for="email">What is your email address? <span>required</span></label><input type="email" id="email" name="email">
<label for="cv">Your CV <span>required</span></label><div id="cv-help-text">Your file must be a .doc, .pdf, .docx, or .rtf. No larger than 1MB</div>
<mds-file-upload><input type="file" id="cv" name="cv" accept=".doc,.docx,.pdf,.rtf"><label for="cv">Choose a file</label>
<span hidden>Selected file: <span class="mds-file-upload__file-name"></span></span>
<button type="button" hidden>Remove file</button><div role="dialog" id="cv-cropper-modal" hidden>
<h2>Edit image</h2><button type="button">Close</button><input type="range"></div></mds-file-upload>
<label><input type="checkbox" name="cvDatabaseOptIn" value="true">Save my CV for future job applications and share with recruiters to headhunt me for new roles</label>
<label for="coverLetter">Add a cover message <span>required</span></label><textarea name="coverLetter" id="coverLetter"></textarea>
<label><input type="checkbox" name="jobAlerts" value="true">Email me similar jobs when they become available</label>
<fieldset><legend>Your communication preferences</legend>
<input type="hidden" name="_cs_SiteMarketing" value="Site marketing wording">
<label><input type="checkbox" name="_up_SiteMarketing" value="true">Yes please. I'd like to receive emails about jobs and services from nijobfinder</label>
<input type="hidden" name="_cs_ThirdPartyMarketing" value="Third party wording">
<label><input type="checkbox" name="_up_ThirdPartyMarketing" value="true">I'd like to receive emails from third parties</label>
</fieldset>
<p>When you apply for a job we will send your application to the named employer, who may contact you. By applying for a job listed on nijobfinder you agree to our <a href="/terms-and-conditions">terms and conditions</a> and <a href="/privacy-policy">privacy policy</a>. You should never be required to provide bank account details. If you are, please <a href="/contact-us">contact us</a>. All emails will contain a link in the footer to enable you to unsubscribe at any time.</p>
<div class="js-recaptcha-holder"><textarea hidden name="g-recaptcha-response"></textarea></div>
<button data-hook="submit-application-button">Send application</button>
</form></div></main>
<script>
  // The real component hides the picker when it displays a selected file.
  document.getElementById("cv").addEventListener("change", event => {
    const picker = event.target;
    const widget = picker.closest("mds-file-upload");
    widget.classList.add("mds-file-upload--selected-file");
    picker.hidden = true;
    widget.querySelector("label").hidden = true;
    const label = widget.querySelector(".mds-file-upload__file-name");
    label.textContent = picker.files[0].name;
    label.parentElement.hidden = false;
    widget.querySelector("button").hidden = false;
  });
</script></body></html>`;
