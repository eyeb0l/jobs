<img src="assets/icon.svg" width="64" height="64" alt="">

# Jobs

A private, single-user job search assistant, built around job hunting in Northern Ireland and the UK. It runs on squiggle and is reachable only over the tailnet at **https://squiggle.spaniel-delta.ts.net:4850**.

## What it does (first slice)

- **Dashboard**: what's new, follow-ups due, pipeline at a glance.
- **Profile**: personal details, right to work, preferences, and your CV. The CV is uploaded as PDF, Word or text and turned into an editable **fact base**. Everything is encrypted at rest.
- **Northern Ireland vacancies** are available under **Settings → Job sources → Northern Ireland**. Enable [JobApplyNI](https://www.jobapplyni.com/), [Northern Ireland Civil Service](https://irecruit-ext.hrconnect.nigov.net/jobs/vacancies.aspx) and [HSCNI Jobs](https://jobs.hscni.net/Search) independently without API keys. Choose **Fetch new jobs** or let the schedule run. JobApplyNI receives your search terms and checks the first results page per term, with up to 12 advert requests per fetch. Civil Service and HSCNI listings are matched locally. Open the original advert for the full job pack.
- **Other job sources** include Adzuna and Reed (UK boards, free keys), Greenhouse, Lever and Ashby company boards, Remotive and Himalayas (remote, UK-eligible only), plus manual entry from a link, pasted advert text or a form. Jobs checks your preferences, removes duplicates and scores relevance before any optional AI assessment.
- **Browser extension**: a Chrome extension (`extension/`) that saves the job advert you're viewing on any site, including LinkedIn and Indeed, which block the link importer. Install and connect it under **Settings → Browser extension**.
- **Fit assessment**: employer requirements are treated as a **wishlist, not a checklist**. A missing "essential" lowers the score but never disqualifies on its own; only genuine legal or licensing blockers are called out.
- **Application tracking**: statuses from Preparing to Offer/Accepted/Rejected, timeline, notes, next steps, and automatic follow-up reminders.
- **Auto-apply** can send a tailored CV for qualifying saved vacancies on NIJobs and NIJobFinder. Choose the sites, connected browser, fit threshold and shared daily limit in **Settings → Auto-apply**. Start with **Check forms only** and follow the [extension instructions](extension/README.md#auto-apply). NIJobs supports direct forms and signed-in Smart Apply, with separate permission for deleting an attached CV. NIJobFinder supports guest forms with a required cover message and leaves CV sharing, alerts and marketing off. Submission tests use simulated forms.
- **Bulk apply**: tick several jobs and get a tailored CV for each, written in the background and lined up with downloads, apply links and one-click tracking. You still submit each application yourself.
- **Tailored CVs and cover letters** that never invent details. Every generated statement cites the facts it came from. Each document is checked for invented numbers, new terms, overstated verbs and unknown citations, then fact-checked by a second AI pass. You review the flags, then export to A4 PDF or Word.

## Models

The default is **GPT-6.1 Terra** (`gpt-6.1-terra`) for every task. Each task (CV reading, job extraction, matching, CV tailoring, cover letters, fact-checking) can use any OpenAI or Anthropic model at its own reasoning effort. CV tailoring and cover letters can also use fast mode on supported models, at twice the price. Change this under **Settings → AI models**. API keys are entered there and stored encrypted.

## Docs

- [Architecture and design decisions](docs/ARCHITECTURE.md)
- [Hosting and operations](docs/HOSTING.md)
- [Testing](docs/TESTING.md)

## Development

```sh
pnpm install
pnpm dev -- --port 3200   # uses .data/dev, never the production data
```
