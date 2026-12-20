# Security Specification & Payload-First TDD (`Oya Apply`)

## 1. Data Invariants

1. **Ownership & PII Isolation**: Every document in `users/{uid}`, `opportunities/{opportunityId}`, `reminders/{reminderId}`, `extractionLogs/{logId}`, and `feedback/{feedbackId}` MUST carry `userId == request.auth.uid` (and for `users/{uid}`, `uid == request.auth.uid`). Non-admin users can never read (`get` or `list`) or write across users; verified admins (`users/{uid}.is_admin == true`) have read access and can triage `feedback` status/notes.
2. **Email Verification**: Standard user writes and admin privileges require `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin Escalation Prevention**: Clients can NEVER create `users/{uid}` with `is_admin` present or add/modify `is_admin` on update. `lastActiveAt` can only update to `request.time`.
4. **Feedback Integrity & Access**: Authenticated verified users can create `feedback` documents only for their own `userId`, with `status == 'new'`, `message.size() <= 2000`, and without `adminNote`. Users can read (`get`/`list`) only their own feedback; only verified admins can read all feedback or update `status` (`new` | `in_progress` | `resolved`) and `adminNote`.
5. **Reminder Deduplication & Relational Integrity**: Every `reminders/{reminderId}` document ID MUST equal `opportunityId + "_" + kind` where `kind in ['next_day', 'halfway', '7d', '2d', 'day_of']`, and the parent `opportunities/{opportunityId}` document MUST exist (or `existsAfter` / `getAfter` in the same batch) and belong to `request.auth.uid`.
6. **Immutable Ownership & Timestamps**: `userId`, `createdAt`, `sourceType` (on opportunities), `opportunityId` and `kind` (on reminders), feedback content fields, and `extractionLogs` records cannot be reassigned or backdated (`createdAt == request.time` on create, `updatedAt == request.time` on write).
7. **Bounded Strings & Arrays**: All strings have explicit `.size()` bounds; `requirements` array is bounded to `<= 25` elements and validated as strings; feedback screenshot is bounded to `<= 450000` chars.
8. **Strict Key Allowlists**: Every `create` checks `keys().hasAll(...) && keys().hasOnly(...)` and every `update` uses action-based `affectedKeys().hasOnly(...)` inside an `isValid[Entity]()` wrapper.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on User Profile**: Create `users/victim_uid` while signed in as `attacker_uid` with `userId: "attacker_uid"` -> `PERMISSION_DENIED`.
2. **PII Cross-User Read**: `get` or `list` on `users/victim_uid` or `feedback` owned by `victim_uid` as non-admin `attacker_uid` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: Create an opportunity or feedback when `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
4. **Privilege Escalation / Shadow Field Injection**: Create/update `users/{uid}` with `is_admin: true`, or create `feedback` with `adminNote` or `status: "resolved"` -> `PERMISSION_DENIED`.
5. **Feedback Status Tampering by Author**: Feedback creator attempts to update `feedback/{id}` changing `status` to `"resolved"` or adding `adminNote` -> `PERMISSION_DENIED`.
6. **Oversized Feedback Message**: Create `feedback/{id}` with `message` > 2000 chars or invalid `type: "spam"` -> `PERMISSION_DENIED`.
7. **Unbounded Requirements Array**: Create opportunity with 30 items in `requirements` or non-string first item -> `PERMISSION_DENIED`.
8. **Reminder ID Forgery (Duplicate Bypass)**: Create `reminders/custom_random_id` instead of `{opportunityId}_{kind}` -> `PERMISSION_DENIED`.
9. **Orphaned / Cross-Tenant Reminder**: Create `reminders/{victimOppId}_1d` referencing an opportunity owned by another user -> `PERMISSION_DENIED`.
10. **Path Variable Poisoning**: Request `get` / `create` on `opportunities/` or `feedback/` with 1.5KB ID or invalid chars -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Create feedback/opportunity with backdated `createdAt` (`!= request.time`), or spoof `lastActiveAt != request.time` -> `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: Non-admin `list` on `opportunities`, `reminders`, `extractionLogs`, `users`, or `feedback` without `where('userId', '==', uid)` -> `PERMISSION_DENIED`.
