# AI Usage

This document records the AI tools used to build Oya Apply, how I directed and checked them, the problems I caught along the way, and shortened versions of the key prompts.

## Tools used

| Tool | What it was used for |
| --- | --- |
| Claude | Problem analysis, survey analysis, PRD writing, screen and landing page design, prompt writing, and review at each step. |
| Google AI Studio coding agent (Gemini) | Building and iterating on the app: UI screens, server routes and fixes. |
| Gemini (inside the app) | Server-side extraction of opportunity details from pasted text, links and screenshots, and extraction of eligibility rules. Called from server code. |
| Claude Code | Trialled for a rebuild, then set aside in favour of AI Studio. |

## How I directed the agents

- Started from a written PRD before asking for any code.
- Worked in staged prompts, building or restyling one feature or screen at a time.
- Checked the app after each stage before moving on to the next.
- Reported bugs back to the agent with the exact symptoms and the behaviour I expected, rather than vague requests.

## How I checked the work

- Tested extraction and eligibility with real opportunity posts (text, links and screenshots).
- Ran real email delivery tests to confirm reminder emails arrived.
- Tested reminder emails end to end with the admin test-reminder button, including the "I've already applied" link.

## Problems caught and fixed

| Problem the agent introduced or missed | How I caught it | Fix |
| --- | --- | --- |
| Eligibility passed a law-only scholarship for a medicine student. | Testing eligibility with real posts against a student profile. | Replaced loose matching with per-rule checks; the overall verdict is decided in code (`checkProfileEligibility`), not by the model. |
| "What you need" listed eligibility rules and joined several items with commas on one line. | Inspecting extracted results on real posts. | Separated eligibility rules from documents and checklist items, enforced one item per line, and let users add or remove items. |
| Screenshot upload only worked once. | Uploading screenshots more than once in the same session. | Reset the file input after each selection and added browser-side image compression before upload. |
| The Firestore starter tier blocked server access for scheduled reminders. | Testing reminder delivery from the server. | Moved reminder scheduling and delivery state to an external Postgres database (`REMINDERS_DATABASE_URL`). |
| Resend could only email my own address without a verified domain. | Real email delivery tests to another address. | Switched reminder email sending to Gmail SMTP via Nodemailer. |
| The database URL used the API host instead of the Postgres pooler. | Checking failed Postgres connections during reminder testing. | Updated the connection string to use the Postgres pooler host. |
| The test-reminder box let anyone email any address. | Reviewing the reminder test flow and its access checks. | Restricted test reminders to admin accounts (`is_admin === true`), sending only to the signed-in user's own email. |
| The job eligibility list mixed technical skills with eligibility rules. | Testing extraction on a real job post. | Moved skills to a separate "Skills they want" section for jobs and internships, merged related location rules, capped eligibility rules at 6, and added per-rule confirmation by the user. |

## Key prompts used (shortened)

- **PRD and planning:** "Build Oya Apply, a mobile-first app for Nigerian students: paste or share an opportunity post, link or screenshot; extract the deadline (with its source sentence, guesses flagged), check eligibility against the profile, list what you need, and send email reminders timed to the deadline until the user taps 'I've applied'. Build it in stages and test each stage."
- **Extraction and eligibility fix:** "Only true eligibility rules belong in 'Can you apply?' (maximum 6). Merge related location rules into one. Move technical skills and tools to a separate 'Skills they want' list for jobs and internships. Compare each rule only with a matching profile field. Let the user confirm each rule themselves."
- **Document checklist fix:** "Separate eligibility rules from 'What you need'. Return one item per line, never comma-joined strings, and let users add or remove items."
- **Landing page restyle:** "Replace the welcome page with the new landing page design (SHOW_SURVEY = true). Wire the buttons to the existing Google sign-in, sign-up and login flows. Use our existing logo and light/dark theme toggle."
- **Shared foundations and app screens:** "Restyle only; do not change features, data, API calls or logic. Set Figtree for body text and Nunito 800 for headings, then restyle Tracker and Applied, Add, Check and save, Opportunity detail, and Profile, screen by screen."
- **Logo and profile polish:** "Use the original trimmed logo in both light and dark modes, with exact heights per surface (44px header, 34px footer, 32px sidebar, 28px mobile top bar, 36px auth). Right-align Save changes and add a separate Account card with equal-width Sign out and tomato-bordered Delete my account buttons."
