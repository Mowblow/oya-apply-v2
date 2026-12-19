# Evaluation

This document tracks extraction accuracy across 10 real opportunity posts and documents known failure cases and how **Oya Apply** handles them.

## Tested Posts (10)

Titles below are pre-filled from the sample data in `src/lib/demoData.ts` where available; replace any rows that were not part of your final 10-post test set and fill in every `[PLACEHOLDER]`.

| # | Title | Type | Deadline expected | Deadline extracted | Eligibility correct? | Documents correct? | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bright Futures Undergraduate Scholarship | Scholarship | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 2 | Backend Engineering Internship | Internship | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 3 | Graduate Trainee Programme 2027 | Job | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 4 | Women in Tech Seed Grant | Grant | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 5 | Civic Tech Campus Fellowship | Fellowship | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 6 | MTN Foundation Science & Tech Scholarship | Scholarship | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 7 | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 8 | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 9 | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |
| 10 | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] | [PLACEHOLDER] |

## Summary

[X] of 10 deadlines correct; [Y] of 10 eligibility results correct.

## Known Failure Cases and How the App Handles Them

- **No year in the deadline:** The extraction prompt (`server/extract.ts`) instructs Gemini to mark `deadline.confidence` as `"low"` and explain why in `deadline.reason` rather than inventing a year. On the Check and save screen, the date/time field is highlighted for review so the student can verify and confirm the year before saving.
- **No time of day in the deadline:** When a post gives a date without a specific time, `buildDeadlineUtcIso` (`src/lib/deadline.ts`) defaults the time to `23:59` in the user's time zone and sets `defaultedTime: true`. Gemini also flags `deadline.confidence` as `"low"` with a plain-English reason noting that end-of-day was used, and the Check and save screen prompts the user to verify or change it.
- **Rolling or unstated deadlines:** When a post is rolling or gives no deadline, extraction returns `deadline.date = null`, `deadline.time = null`, and `deadline.confidence = "none"`. `buildDeadlineUtcIso` returns `deadlineAtIso: null`, so the opportunity is saved without a fake countdown or scheduled reminders, and the Tracker displays `? add date` so the student can add a date later.
- **Blocked, private, or short links:** `fetchLinkText` (`server/extract.ts`) blocks non-HTTP(S) schemes and private/local hostnames, uses a 10-second timeout, and rejects non-OK HTTP responses (such as 403/404) or pages returning fewer than 300 characters of readable text. When a link cannot be read, the API responds with `fallbackToText: true` and asks the user to copy and paste the post text instead.
