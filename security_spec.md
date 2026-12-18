# Security Specification & Payload-First TDD (`Oya Apply`)

## 1. Data Invariants

1. **Ownership & PII Isolation**: Every document in `users/{uid}`, `opportunities/{opportunityId}`, `reminders/{reminderId}`, and `extractionLogs/{logId}` MUST carry `userId == request.auth.uid` (and for `users/{uid}`, `uid == request.auth.uid`). No cross-user reads (`get` or `list`) or writes are permitted.
2. **Email Verification**: Standard user writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Reminder Deduplication & Relational Integrity**: Every `reminders/{reminderId}` document ID MUST equal `opportunityId + "_" + kind` where `kind in ['7d', '3d', '1d', 'day_of']`, and the parent `opportunities/{opportunityId}` document MUST exist (either already or via `existsAfter` / `getAfter` in the same batch) and belong to `request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `userId`, `createdAt`, `sourceType` (on opportunities), `opportunityId` and `kind` (on reminders), and `extractionLogs` records cannot be reassigned or backdated (`createdAt == request.time` on create, `updatedAt == request.time` on write).
5. **Bounded Strings & Arrays**: All strings have explicit `.size()` bounds; `requirements` array is bounded to `<= 25` elements and validated as strings.
6. **Strict Key Allowlists**: Every `create` checks `keys().hasAll(...) && keys().hasOnly(...)` and every `update` uses action-based `affectedKeys().hasOnly(...)` inside an `isValid[Entity]()` wrapper.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on User Profile**: Create `users/victim_uid` while signed in as `attacker_uid` with `userId: "attacker_uid"` -> `PERMISSION_DENIED`.
2. **PII Cross-User Read**: `get` or `list` on `users/victim_uid` as `attacker_uid` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: Create an opportunity when `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Opportunity**: Create opportunity with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Owner Reassignment on Update**: Update `opportunities/{id}` changing `userId` to another UID -> `PERMISSION_DENIED`.
6. **Invalid Category Enum**: Create opportunity with `category: "lottery"` -> `PERMISSION_DENIED`.
7. **Unbounded Requirements Array**: Create opportunity with 30 items in `requirements` or non-string first item -> `PERMISSION_DENIED`.
8. **Reminder ID Forgery (Duplicate Bypass)**: Create `reminders/custom_random_id` instead of `{opportunityId}_{kind}` -> `PERMISSION_DENIED`.
9. **Orphaned / Cross-Tenant Reminder**: Create `reminders/{victimOppId}_1d` referencing an opportunity owned by another user -> `PERMISSION_DENIED`.
10. **Path Variable Poisoning**: Request `get` / `create` on `opportunities/` with 1.5KB ID or invalid chars -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Create opportunity with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: `list` on `opportunities`, `reminders`, or `extractionLogs` without `where('userId', '==', uid)` -> `PERMISSION_DENIED`.
