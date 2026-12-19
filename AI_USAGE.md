# AI Usage

This document records the AI tools used to build **Oya Apply**, how work was directed and checked, issues caught during review, and shortened versions of key prompts. Items marked `[PLACEHOLDER]` need to be filled in with final notes or exact wording.

## Tools Used

| Tool | What it was used for |
| --- | --- |
| **Claude** | Problem analysis, survey analysis, PRD writing, design and landing page design, prompt writing, and review. |
| **Google AI Studio coding agent (Gemini)** | Building and iterating on the application codebase, UI screens, server routes, and tests. |
| **Gemini (inside the app)** | Server-side extraction of opportunity details from pasted text, links, and screenshots (`gemini-4-hydrogen`), and rule extraction for eligibility checks. |
| **Claude Code** | Trialled for a rebuild and set aside. |

## How I Directed the Agents

1. Started from a written PRD before asking for code.
2. Worked in staged prompts, building and restyling one feature or screen at a time.
3. Checked the app after each stage before moving on to the next.
4. Reported bugs back to the agent with exact symptoms and expected behaviour rather than vague requests.

## How I Checked the Work

- Tested extraction and eligibility with real opportunity posts (text, links, and screenshots).
- Tested with two separate accounts to check data privacy and isolation.
- Ran real email delivery tests to verify reminder emails arrived properly.
- Ran cron test runs against `/api/send-reminders` to verify scheduled reminder dispatch.

## Problems Caught and Fixed

| Problem the agent introduced or missed | How I caught it | Fix |
| --- | --- | --- |
| Eligibility passed a law-only scholarship for a medicine student. | Testing extraction and eligibility matching with real opportunity posts against a student profile. | Replaced loose matching with per-rule checks where the overall verdict is decided in deterministic code (`checkProfileEligibility`). |
| "What you need" listed eligibility rules and joined multiple items with commas inside one line. | Inspecting extracted results on real posts. | Separated eligibility rules and documents/checklist items into distinct sections, enforced one item per line, and let users add or remove items. |
| Screenshot upload only worked once. | Uploading screenshots more than once in the same session. | Reset the file input value after selection and added browser-side image compression before upload. |
| Firestore starter tier blocked server access for scheduled reminders. | Testing scheduled reminder delivery from the server. | Moved reminder scheduling and delivery state to an external Postgres database (`REMINDERS_DATABASE_URL`). |
| Resend could only email my own address without a verified domain. | Real email delivery tests to another address. | Switched reminder email sending to Gmail SMTP via Nodemailer. |
| The database URL used the API host instead of the Postgres pooler. | Checking failed Postgres connections during reminder testing. | Updated the connection string to use the Postgres pooler host. |
| The test-reminder box let anyone email any address. | Reviewing the reminder test flow and access checks. | Restricted test reminders to admin accounts (`is_admin === true`) and sent only to the signed-in user's own email address. |
| The job eligibility list mixed technical skills with eligibility rules. | Testing extraction on a real job post. | Separated wanted skills into a compact "Skills they want" section for jobs and internships, merged related location rules, capped eligibility rules at 6, and added per-rule user confirmation toggles. |

## Key Prompts Used (Shortened)

- **PRD & planning:** `[PLACEHOLDER: paste shortened PRD / initial build prompt]`
- **Core extraction & eligibility fix:** "Only true eligibility rules belong in 'Can you apply?' (maximum 6). Merge related location rules into one. Move technical skills/tools to a separate 'Skills they want' list for jobs and internships. Compare each rule only with a matching profile field. Let the user confirm each rule themselves."
- **Document checklist fix:** "Separate eligibility rules from 'What you need'. Return one item per line, never comma-joined strings, and let users add or remove items."
- **Landing page restyle:** "Replace the welcome page with the new landing page design (SHOW_SURVEY = true). Wire buttons to existing Google sign-in, sign-up, and login flows. Use our existing logo and light/dark theme toggle."
- **Shared foundations & app screens:** "Restyle only — do not change features, data, API calls, or logic. Set Figtree for body and Nunito 800 for headings, then restyle Tracker/Applied, Add, Check and save, Opportunity detail, and Profile screen by screen."
- **Logo & Profile polish:** "Use the original trimmed logo in both light and dark modes with exact per-surface heights (44px header, 34px footer, 32px sidebar, 28px mobile top bar, 36px auth). Right-align Save changes and add a separate Account card with equal-width Sign out and tomato-bordered Delete my account buttons."
