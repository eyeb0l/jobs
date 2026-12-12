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
4. Press **Fill**. This fills only the ticked fields. Attach your CV and submit the form yourself.

Equal-opportunities and monitoring questions, date and place of birth, convictions, salary expectations, identity numbers, other people's details (emergency contacts, referees, managers), right to work in countries other than the UK, and consent or declaration boxes are always left for you. File uploads and custom drop-downs that aren't real form controls are not filled. A form embedded from another site (in an iframe) may not be readable. The popup then offers to open it on its own page.

## NIJobs auto-apply

Version 1.4.0 supports direct NIJobs adverts, including numeric partner links and signed-in Smart Apply. Use it with the matching Jobs app update. Auto-apply starts off. File replacement and submission have been tested on simulated forms only.

1. Download the updated extension in **Settings → Browser extension**. If you already use it, replace the files in your unpacked folder and press **Reload** on its card in `chrome://extensions`. Connect a browser with form filling enabled and sign in to NIJobs there.
2. Save an NIJobs advert to Jobs. Prefer the full advert to a text selection. Get a full fit assessment, reassessing older jobs if prompted. Jobs looks at saved vacancies only. It does not search NIJobs or apply to jobs already in your tracker.
3. In **Settings → Auto-apply**, choose that browser, the threshold and **Check forms only**. Save the settings. The full score must be strictly higher than the threshold. The default is above 80.
4. In the extension’s **Options**, press **Start NIJobs checks** and allow access to `https://www.nijobs.com`. Leave Chrome running. It checks one listing immediately and then every two minutes. **Check now** runs the current mode immediately. Refresh **Recent activity** in Jobs to see the result. In check mode the extension never presses Apply, opens the CV menu, writes documents or fills fields.
5. To authorise real submissions, review the eligible jobs in Jobs, choose **Apply automatically**, tick the authorisation and save. This covers existing and future qualifying saved vacancies. Generating and fact-checking documents uses your AI budget. The default limit is three attempts per UK day. Starting the drafts uses an attempt even if the form later needs review.

**Form not opened** means the extension found the signed-in navigation button. Opening it may save an incomplete application. Check mode leaves it alone. If you switch to automatic mode, Jobs checks eligibility again before opening the form.

Automatic mode recognises the NIJobs advert's **Apply** button with an arrow and **Continue application**. It verifies the advert, the application’s link back to that vacancy, employer, title and pre-filled contact details. A generic Apply button could send your saved CV immediately, so Jobs leaves it alone.

Smart Apply can answer one or two supported Yes/No questions about UK work eligibility, visa sponsorship and holding a full driving licence. Set these facts in **Profile → Personal details**. If you say you will need sponsorship, Jobs can answer the sponsorship question but leaves your current eligibility for you to confirm. Unknown questions, conflicting answers, missing facts and declarations stop the attempt for review.

To replace an attached CV on Smart Apply, tick **Allow replacement using Delete on the application form** before authorising automatic mode. Keep your own copy. NIJobs asks to delete the file and may remove your saved copy. With permission, Jobs first prepares and size-checks the replacement, then uses the CV menu’s **Delete → Yes, delete**. It never visits the profile manager. On a native form, Jobs can still use an application-only **Remove** option.

Jobs verifies the uploaded CV and uses **Supporting files** only for a requested cover letter. It checks the contact details, answers and file cards again before **Send application**. NIJobs may receive files before submission.

**Needs review** means the attempt stopped before the final submission step. Check the draft on NIJobs, especially if the site has already saved answers or changed an attachment. When an older version left the advert in review, use **Retry auto-apply** only after checking the vacancy and your settings.

**Check NIJobs** means submission is uncertain. Check your NIJobs application history before doing anything else. If you can confirm it was sent, **I confirmed it was sent** records the application without submitting again. Jobs never retries an uncertain submission automatically.

**Stop auto-apply** in Jobs stops new work and cancels pending work before final authorisation. **Stop checks** in extension options stops this browser and drops its optional NIJobs access. Neither can recall an application or an upload already in progress.

## Privacy

Manual capture and form filling use `activeTab`, `scripting` and `storage` when you click the extension. On connection it also asks for access to your own Jobs app. Form filling sends field descriptions and options to Jobs and keeps entered values local. Your contact details come from your profile and never go to an AI provider.

NIJobs checks use `alarms` and separately granted access to `www.nijobs.com`. The extension uses the browser’s existing sign-in. It never sends NIJobs cookies or credentials to Jobs. Only the selected connection in automatic mode can collect the verified application files. They stay in memory until handed to the NIJobs form. Use **Disconnect** in extension options to forget the connection. In **Jobs → Settings → Browser extension** you can disable form filling or disconnect a browser to revoke its code everywhere.
