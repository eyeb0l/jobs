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
2. Press **Prepare answers**. Contact details (name, email, phone, town, postcode, country, links), right to work, sponsorship, driving licence, plain questions about relocating, notice period and your current role come from your profile by code, with no AI. A cover-letter box gets this job's cover letter. Open questions are answered by your **form-answer** model from your CV facts only. Each answer cites its facts and goes through the same checks as generated documents.
3. Check each answer. You can edit it, untick it, or type answers for the fields left for you. Answers with errors (for example an uncited claim, or one longer than the box allows) start unticked. Closing the popup keeps the answers for that tab.
4. Press **Fill**. This fills only the ticked fields. Attach your CV and submit the form yourself.

Equal-opportunities and monitoring questions, date and place of birth, convictions, salary expectations, identity numbers, other people's details (emergency contacts, referees, managers), right to work in countries other than the UK, and consent or declaration boxes are always left for you. So is any question about relocating that adds a condition, deadline, place or cost. File uploads and custom drop-downs that aren't real form controls are not filled. A form embedded from another site (in an iframe) may not be readable. The popup then offers to open it on its own page.

## Auto-apply

Auto-apply needs extension 1.5.4 and a matching Jobs app. After updating the app, download the extension again, replace the unpacked files and reload it in Chrome. If the versions disagree, checks pause. Jobs flags new full-page captures from older extensions on NIJobs and NIJobFinder as incomplete. Open the saved job and compare it with the original page and form. Under **Edit details**, add any missing instructions and confirm the full advert, then re-assess it. If only the page check was missing, you can confirm unchanged text. Saving a duplicate leaves the original record unchanged.

On both sites the extension checks the visible advert against the saved text. A missing description, disagreement with the structured listing, unfamiliar instructions outside the description or a change to the letter field can stop an attempt. The page can see a file as soon as it reaches the picker. If that reveals a new restriction, stopping the next step cannot take the file back. Submission has been tested on simulated forms only.

If Jobs reports incomplete text, open **Edit details**, replace it with the full advert and confirm it is complete. Reassess after saving. Adverts longer than 40,000 characters need manual review. Check any highlighted instructions before writing, especially restrictions on outside help. A separate statement, a ban on letters on a form that requires one, or other conflicting requirements can also stop an application.

1. Download the updated extension in **Settings → Browser extension**. If you already use it, replace the files in your unpacked folder and press **Reload** on its card in `chrome://extensions`. Connect a browser with form filling enabled.
2. Save the full advert to Jobs. Get a full fit assessment, reassessing older jobs if prompted. Jobs looks at saved vacancies only and skips jobs already in your tracker.
3. In **Settings → Auto-apply**, select NIJobs, NIJobFinder or both. Choose that browser, the threshold and **Check forms only**. Save the settings. The full score must be strictly higher than the threshold. The default is above 80.
4. In the extension’s **Options**, press **Start NIJobs checks** or **Start NIJobFinder checks** and grant access to each selected site. Leave Chrome running. Starting a site checks that site immediately. After that the browser checks one listing every two minutes across the enabled sites. **Check now** runs the current mode immediately. Refresh **Recent activity** in Jobs to see the result. In check mode the extension never presses Apply, opens the CV menu, writes documents or fills fields.
5. To authorise real submissions, review the eligible jobs in Jobs, choose **Apply automatically**, tick the authorisation and save. This covers existing and future qualifying saved vacancies on the selected sites. Generating and fact-checking documents uses your AI budget. Both sites share one limit, initially three attempts per UK day. Starting the drafts uses an attempt even if the form later needs review.

### NIJobFinder guest applications

Use a listing where **Apply now** leads to a form on the advert itself. Leave NIJobFinder signed out. Applying means agreeing to its [terms and conditions](https://www.nijobfinder.co.uk/terms-and-conditions) and [privacy policy](https://www.nijobfinder.co.uk/privacy-policy).

Jobs uses the first word of your profile name as your first name and the rest as your last name. It checks your email, attaches the tailored CV (PDF preferred, up to 1 MB) and puts the verified letter in **Add a cover message**. It leaves CV storage and sharing, job alerts and both marketing choices unticked. A preselected preference, saved file, extra question, sign-in request or interactive challenge stops the attempt. Jobs never solves a challenge.

Jobs records an application automatically only when the extension confirms it clicked **Send application** and sees the **You have successfully applied for this job** success banner on the matching listing. If you see **Check NIJobFinder**, look for confirmation from the site or employer before taking further action.

### NIJobs auto-apply

NIJobs supports direct adverts, including numeric partner links. Sign in to NIJobs in the connected browser for Smart Apply.

**Form not opened** means the extension found the signed-in navigation button. Opening it may save an incomplete application. Check mode leaves it alone. If you switch to automatic mode, Jobs checks eligibility again before opening the form.

Automatic mode recognises the NIJobs advert's **Apply** button with an arrow and **Continue application**. It verifies the advert, the application’s link back to that vacancy, employer, title and pre-filled contact details. A generic Apply button could send your saved CV immediately, so Jobs leaves it alone.

Smart Apply can answer one or two supported Yes/No questions about UK work eligibility, visa sponsorship and holding a full driving licence. Set these facts in **Profile → Personal details**. If you say you will need sponsorship, Jobs can answer the sponsorship question but leaves your current eligibility for you to confirm. Unknown questions, conflicting answers, missing facts and declarations stop the attempt for review.

To replace an attached CV on Smart Apply, tick **Allow replacement using Delete on the application form** before authorising automatic mode. Keep your own copy. NIJobs asks to delete the file and may remove your saved copy. With permission, Jobs first prepares and size-checks the replacement, then uses the CV menu’s **Delete → Yes, delete**. It never visits the profile manager. On a native form, Jobs can still use an application-only **Remove** option.

Jobs verifies the uploaded CV and uses **Supporting files** only for a requested cover letter. It checks the contact details, answers and file cards again before **Send application**. NIJobs may receive files before submission.

### Reviewing and stopping

**Needs review** means the attempt stopped before the final submission step. Check the vacancy and your settings before using **Retry auto-apply**, especially if NIJobs has already saved answers or changed an attachment.

**Check NIJobs** or **Check NIJobFinder** means submission is uncertain. Check your NIJobs application history or look for a NIJobFinder confirmation email. If you can confirm it was sent, **I confirmed it was sent** records the application without submitting again. Jobs never retries an uncertain submission automatically.

**Stop auto-apply** in Jobs stops new work and cancels pending work before final authorisation. **Stop checks** in extension options stops this browser and drops access to both job sites. Neither can recall an application or an upload already in progress.

## Privacy

Manual capture and form filling use `activeTab`, `scripting` and `storage` when you click the extension. On connection it also asks for access to your own Jobs app. Form filling sends field descriptions and options to Jobs and keeps entered values local. Your contact details come from your profile and never go to an AI provider.

Background checks use `alarms` and separately granted access to `www.nijobs.com` or `www.nijobfinder.co.uk`. The extension never sends job site cookies or credentials to Jobs. Only the selected connection in automatic mode can collect the verified application files. They stay in memory until handed to the application form. Use **Disconnect** in extension options to forget the connection. In **Jobs → Settings → Browser extension** you can disable form filling or disconnect a browser to revoke its code everywhere.
