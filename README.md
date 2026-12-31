<img src="assets/icon.svg" width="64" height="64" alt="">

# Jobs

A private, single-user job search assistant, built around job hunting in Northern Ireland and the UK. It runs on squiggle and is reachable only over the tailnet at **https://squiggle.spaniel-delta.ts.net:4850**.

## What it does

- **Overview** shows new matches, upcoming follow-ups and saved vacancies closing in the next seven UK calendar days. **Closing soon** shows untracked jobs and those still in Preparing without a recorded application date. Open **All deadlines** for the full shortlist or download an all-day calendar file. Check the original advert for the closing time.
- **Saved searches** remember a Jobs tab, search text, filters and sort order. In **Jobs → More filters**, narrow the list by deadline, date added, application stage or fit assessment. Tick **Search advert text too** to see matching excerpts. Update the results, then open **Saved searches** and give the search a name. Relative dates move with the calendar. Use **Check matches** to count local results and open just the jobs added today. Use the pencil to rename a search. Tick the replacement option to save the current results’ filters under that name. Saved searches never change what boards receive.
- **Compare jobs** puts two to four selected vacancies side by side. Check pay, deadlines, working patterns and application requirements against your current CV and any existing fit assessments. Switch the two visible jobs on a phone. Comparison uses no AI credits.
- **Profile**: personal details, right to work, preferences, and your CV. The CV is uploaded as PDF, Word or text and turned into an editable **fact base**. Everything is encrypted at rest.
- **Northern Ireland vacancies** are available under **Settings → Job sources → Northern Ireland**. Enable [JobApplyNI](https://www.jobapplyni.com/), [Northern Ireland Civil Service](https://irecruit-ext.hrconnect.nigov.net/jobs/vacancies.aspx) and [HSCNI Jobs](https://jobs.hscni.net/Search) independently without API keys. Choose **Fetch new jobs** or let the schedule run. In keyword mode, JobApplyNI receives your search terms and checks the first results page per term, with a total of up to 12 requests per fetch across searches and adverts. Civil Service and HSCNI listings are matched locally. Open the original advert for the full job pack.
- **Other job sources** include Adzuna and Reed (UK boards, free keys), Greenhouse, Lever and Ashby company boards, Remotive and Himalayas (remote, UK-eligible only), plus manual entry from a link, pasted advert text or a form. Jobs checks your preferences, removes duplicates and scores relevance before any optional AI assessment.
- **CV discovery** helps find roles with unfamiliar titles. In **Jobs**, sort by **CV match** to compare the meaning of responsibilities as well as shared wording locally and open **What matches your CV** on a vacancy to see the evidence. For future fetches, enable **Settings → Job sources → Discover jobs by CV**. For targeted searches, pick up to six skills in priority order. Leave them unticked to use only broad feeds. Your usual keywords are kept for when you switch back.
- **Collect all vacancies in range** under **Discover jobs by CV** searches enabled boards without title or skill queries. Set the schedule under **Job sources**. Jobs retains weak matches and unknown pay, and skips clear annual GBP ceilings below your profile minimum. Results depend on each board’s coverage, pagination and limits. Review **AI models → Automation and budget** before switching on. The local ranking is free. Automatic screening and assessment, if enabled, can cost money.
- **Transferable skills** helps when an employer uses different wording. In **Settings → Job sources → Transferable skills**, review the estimated cost and confirm one AI request. Check each suggestion against its original CV evidence and save the ones you agree with. For example, building dashboards for managers could match “management information reporting”. Jobs uses approved phrases locally for CV matching. Select them separately if you want to send them to job boards. Editing your CV pauses these suggestions until you review a new set.
- **Fetch history** in **Settings → Job sources → Recent fetches** shows partial results, failed boards, missing keys and problems with AI screening. Follow the warning on Jobs or Overview for details.
- **Browser extension**: a Chrome extension (`extension/`) that saves the job advert you're viewing on any site, including LinkedIn and Indeed, which block the link importer. Install and connect it under **Settings → Browser extension**.
- **Fit assessment** distinguishes demonstrated skills, transferable experience and skills you might reasonably learn before starting. Learning suggestions stay separate from evidence. A missing essential lowers the score. Only genuine legal or licensing prerequisites count as hard blockers.
- **Assess in bulk** lets you review unassessed jobs on the current page or across all lists. Check the selected adverts and estimated price before confirming. Jobs flags older assessments when the advert, CV or preferences change.
- **Application tracking** keeps stages, notes, submitted copies and next steps together. Open **Applications → Follow-ups** to see what’s overdue, reschedule or complete a reminder and undo a mistake. Download the filtered dates as a calendar file. Calendar downloads are snapshots and don’t sync.
- **Auto-apply** can send a tailored CV for qualifying saved vacancies on NIJobs and NIJobFinder. Choose the sites, connected browser, fit threshold and shared daily limit in **Settings → Auto-apply**. Start with **Check forms only** and follow the [extension instructions](extension/README.md#auto-apply). NIJobs supports direct forms and signed-in Smart Apply, with separate permission for deleting an attached CV. NIJobFinder supports guest forms with a required cover message and leaves CV sharing, alerts and marketing off. Submission tests use simulated forms.
- **Bulk apply** lets you select up to 20 vacancies across pages, check the full list and choose a new or existing CV for each job. Review the estimated writing and checking cost before creating the pack or retrying unfinished CVs. Reuse-only packs need no AI key. You download the documents and submit each application yourself.
- **Tailored CVs and cover letters** that never invent details. Every generated statement cites the facts it came from. Each document is checked for invented numbers, new terms, overstated verbs and unknown citations, then fact-checked by a second AI pass. You review the flags, then export to A4 PDF or Word.

## Models

The default is **GPT-6.1 Terra** (`gpt-6.1-terra`) for every task. Each task (CV reading, job extraction, matching, CV tailoring, cover letters, fact-checking) can use any OpenAI or Anthropic model at its own reasoning effort. CV tailoring and cover letters can also use fast mode on supported models, at twice the price. Change this under **Settings → AI models**. API keys are entered there and stored encrypted. **Spend this month** shows the remaining budget, costs by task and model, and failures that returned billable usage. Open **Previous 12 months** for monthly totals and failed calls in months with recorded activity. Prices are estimates. A missing token count can leave a charge unaccounted for.

## Docs

- [Architecture and design decisions](docs/ARCHITECTURE.md)
- [Hosting and operations](docs/HOSTING.md)
- [Testing](docs/TESTING.md)

## Development

```sh
pnpm install
pnpm dev -- --port 3200   # uses .data/dev, never the production data
```
