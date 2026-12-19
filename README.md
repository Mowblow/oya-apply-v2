# Oya Apply

**Turn the opportunities you save into applications you actually submit.**

Less saving. More applying.

- Live demo:[DEMO LINK](https://oya-apply.onrender.com/)
- Built for the Kwara AI Summit 2.0 AI Hackathon, Work track


---

## The problem

Students and graduates in Nigeria find scholarships, internships, jobs and grants in WhatsApp broadcasts, flyers and screenshots. They star the message, plan to apply later, and then the deadline passes. They wanted the opportunity and often had the documents ready. What they lacked was something that brings the opportunity back to them in time.

I surveyed 40 students and graduates (mostly in Ilorin, December 2026):

| Finding | Result |
| --- | --- |
| Missed an opportunity because they forgot or the form closed | 37 of 40 |
| Find opportunities on WhatsApp | 35 of 40 |
| Save them by starring the WhatsApp message | 24 of 40 |
| Save them as screenshots | 18 of 40 |
| Spend 2 minutes or more per post checking eligibility | 30 of 40 |
| Would use a tool like Oya Apply | 37 of 40 |
| Would pay for it | 29 of 40 |

In their own words:

> "I had starred the WhatsApp message but still forgot to register."
>
> "A scholarship, I missed it because I miscalculated the deadline."
>
> "I missed because my ID and documents were not ready."

## What Oya Apply does

1. **Add it.** Share a flyer or screenshot to the app, or paste a WhatsApp message or a link.
2. **Check what it found.** AI turns the messy post into an application plan: the deadline, whether you qualify, what you need to prepare, and how to apply. Anything it guessed is highlighted for you to confirm.
3. **Get reminded until you apply.** A live countdown in the app, and email reminders timed to the deadline. One tap on "I've applied" stops them.

## What's new about it

Calendars, spreadsheets and bookmarks all expect you to type the details in yourself. Oya Apply starts from where opportunities actually show up in Nigeria: messy WhatsApp text, flyers and links.

1. **Messy to structured.** It reads unstructured WhatsApp posts, links and screenshots. When a short post says "read more" or "apply here", it opens the link and reads both.
2. **Extraction you can trust.** It shows the exact sentence the deadline came from, separates the deadline from opening, interview and results dates, highlights guessed values (such as a missing closing time) and never invents missing facts. You confirm the deadline before anything is saved.
3. **Honest eligibility.** Each rule is checked separately against your profile (course, level, nationality, grades and so on). The overall verdict is worked out in code, not by the AI model. It will say "You don't qualify" when you don't, and you can mark any rule "I meet this" or "I don't" yourself.
4. **Preparation, not just reminders.** "What you need" is a checklist of the documents and essay rules a post asks for. You can tick items off and add your own, and reminder emails list only what's still left.
5. **Reminders that fit the deadline.** The schedule adapts to how far away the deadline is (the next day, halfway, a week before, two days before, the morning of). It sends at most one email per day, and an "I've already applied" link in the email stops the rest without signing in.
6. **Built for the local context.** It's WhatsApp-first, uses Lagos time by default, runs in a phone browser, and works with Google or email sign-in.

## Who it's for

Students, graduates and young professionals in Nigeria, starting in Kwara State. It especially helps serial appliers who track many scholarships, internships, fellowships and conferences at once.

## How it works

```
Phone browser (React app)
   │  paste, link or screenshot
   ▼
Server API (Node)
   ├── fetches the linked page (8-second timeout, falls back to pasted text)
   ├── Gemini: structured JSON extraction (deadline, eligibility, what you need, how to apply)
   └── code: deadline in the user's time zone, overall eligibility verdict, reminder schedule
   ▼
Firebase (sign-in, profiles, opportunities)  +  Postgres (reminder jobs)
   ▼
External cron (every 15 minutes) → /api/send-reminders → Gmail SMTP → the user's inbox
```

## Tech stack

- Front end: React, responsive, with light and dark mode
- Server: Node.js
- AI: Gemini, called from the server with a structured JSON response schema
- Sign-in and app data: Firebase Authentication and Cloud Firestore
- Reminder jobs: PostgreSQL
- Email: Nodemailer over Gmail SMTP
- Scheduling: an external cron service calling a protected endpoint

[CHECK: confirm each item against the code before submitting.]

## Business model and growth

| Plan | Price | Includes |
| --- | --- | --- |
| Free | ₦0 | Up to 5 active opportunities, email reminders, eligibility checks |
| Pro | ₦1,000 a month or ₦8,000 a year | Unlimited opportunities and reading; WhatsApp reminders and a document vault are planned |

29 of 40 survey respondents said they would pay; most chose up to ₦1,500 a month.

Growth path: campus ambassadors in Ilorin, then university career offices, then the scholarship and fellowship providers who post these opportunities.

## Running it locally

[CHECK: add the install and run commands from the project.]

Environment variables (names only, never commit the values):

| Variable | What it's for |
| --- | --- |
| `GEMINI_API_KEY` | Gemini extraction |
| `REMINDERS_DATABASE_URL` | Postgres connection string for reminder jobs (use the pooler URI) |
| `GMAIL_USER` | The Gmail address that sends emails |
| `GMAIL_APP_PASSWORD` | A Gmail app password (needs 2-Step Verification) |
| `CRON_SECRET` | Protects the reminder endpoint; sent by the cron service as `x-cron-secret` |
| `APP_URL` | The app's public address, used for links inside emails |

Firebase configuration is set up by the Google AI Studio Firebase integration.

## Built with AI agents

I planned the product with Claude (survey analysis, a written PRD, screen designs and prompts), then built it in stages with the Google AI Studio coding agent and Gemini. I tested every stage with real opportunity posts and sent bugs back to the agent with exact symptoms.

- How I directed and checked the agents: [AI_USAGE.md](AI_USAGE.md)
- Test results on real posts: [EVALUATION.md](EVALUATION.md)

## Status and known limitations

- The prototype was started during research week and continued at the Kwara AI Summit hackathon, with the organisers' approval.
- WhatsApp doesn't share text messages to other apps, so text is copied and pasted (flyers and images can be shared directly). iPhones don't support sharing into web apps.
- Email goes through Gmail, which caps daily sending; a custom domain is the next step.
- AI extraction can be wrong. That's why the user confirms the deadline before saving, and every field stays editable.

## Author

Built by Mowaninuola Olasupo.
