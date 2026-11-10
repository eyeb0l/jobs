# Jobs: save adverts, fill applications (Chrome extension)

Saves the job advert you're viewing, on any site, to your Jobs app, and fills in online application forms from your profile.

## Install

1. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and pick this folder.
2. In Jobs, open **Settings → Browser extension** and create a connection code for this browser. Leave **Also let it fill in application forms** ticked if you want form filling.
3. Click the extension, choose **Connect to Jobs**, and paste the code.

## Save a job

On a job advert, click the extension or press **Alt+Shift+J**. Check the title, employer and location, then press **Save to Jobs**. On cluttered pages, highlight the advert text first. The selection is then used as the advert.

When you highlight an advert, identity fields are filled only from headings and labels fully inside your selection. Include those details in the highlight, or enter any missing fields yourself. Unrelated page metadata is ignored.

## Fill an application form

On the application form, click the extension and choose **Fill this application**.

1. Pick the job you're applying for. It is preselected when the form's page is the saved advert, the advert's `/apply` page, or the job's apply link.
2. Press **Prepare answers**. Contact details (name, email, phone, town, postcode, country, links), right to work, sponsorship, driving licence, relocation, notice period and your current role come from your profile by code, with no AI. A cover-letter box gets this job's cover letter. Open questions are answered by your **form-answer** model from your CV facts only. Each answer cites its facts and goes through the same checks as generated documents.
3. Check each answer. You can edit it, untick it, or type answers for the fields left for you. Answers with errors (for example an uncited claim, or one longer than the box allows) start unticked. Closing the popup keeps the answers for that tab.
4. Press **Fill**. The extension fills the ticked fields and never submits the form. Attach your CV and submit it yourself.

Equal-opportunities and monitoring questions, date and place of birth, convictions, salary expectations, identity numbers, other people's details (emergency contacts, referees, managers), right to work in countries other than the UK, and consent or declaration boxes are always left for you. File uploads and custom drop-downs that aren't real form controls are not filled. A form embedded from another site (in an iframe) may not be readable. The popup then offers to open it on its own page.

## Privacy

The extension has the `activeTab`, `scripting` and `storage` permissions. It reads a page only when you click it, and sends what it reads only to your own Jobs app. When you connect, it also asks for access to the app's address. Form filling sends the form's labels and options, not anything you've typed into it. Your contact details are filled in locally from your profile and never go to an AI provider. To disconnect, use the extension's settings, and remove the browser in Jobs → Settings → Browser extension to cancel its code everywhere. You can also turn form filling off for one browser there.
