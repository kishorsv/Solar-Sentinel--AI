# Solar Sentinel AI — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Owner Isolation (PII Protection)**: Documents under `/users/{userId}` and subcollections (`alerts`, `notifications`, `reports`) contain user emails, preferences, and operational alerts. Only the authenticated, email-verified user whose `request.auth.uid == userId` may read, list, create, update, or delete their own documents.
2. **Master Gate Sync**: Every subcollection document (`alerts`, `notifications`, `reports`) must match `uid == userId == request.auth.uid` and require valid parent/owner identity integrity.
3. **Immutable Ownership & Temporal Integrity**: `uid` and `createdAt` are immutable after creation; `createdAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on updates.
4. **Strict Payload Boundaries**: Every string field enforces explicit `.size()` bounds; numeric thresholds are bounded (`probabilityThreshold` in `[1, 99]`, `alertThresholdPct` in `[1, 100]`); enum fields (`minFlareClass`, `riskLevel`, `channel`) strictly check allowlists.
5. **Zero Shadow Fields**: All creates use `keys().hasAll(...) && keys().hasOnly(...)`; all updates validate `isValid[Entity](incoming())` and `incoming().diff(existing()).affectedKeys().hasOnly(...)`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/users/user_abc` (`auth == null`).
2. **Cross-user PII read** of `/users/user_abc` while authenticated as `user_xyz`.
3. **Unverified email write** to `/users/user_abc` (`email_verified == false`).
4. **Identity spoofing on create**: `/users/user_abc/alerts/a1` with `uid: "user_victim"` while authenticated as `user_abc`.
5. **Shadow field injection on profile create**: `/users/user_abc` with extra field `isAdmin: true`.
6. **Shadow field injection on alert update**: `/users/user_abc/alerts/a1` adding `systemOverride: true`.
7. **Immutable `createdAt` tampering on update**: modifying `createdAt` in `/users/user_abc`.
8. **Client-forged timestamp on create**: `/users/user_abc/alerts/a1` with `createdAt` in the past instead of `serverTimestamp()`.
9. **ID poisoning / oversized document ID**: `/users/user_abc/alerts/${'x'.repeat(200)}` or invalid characters `../bad`.
10. **Out-of-range threshold poisoning**: `probabilityThreshold: 500` or `-10` on `/users/user_abc/alerts/a1`.
11. **Invalid enum poisoning**: `riskLevel: "SUPER_CRITICAL"` on `/users/user_abc/notifications/n1`.
12. **Blanket cross-user list query**: attempting `collection(db, 'users')` list without owner restriction.
