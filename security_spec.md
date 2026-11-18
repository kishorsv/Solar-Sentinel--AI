# Solar Sentinel AI — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Owner Isolation (PII Protection)**: Documents under `/users/{userId}` and private subcollections (`preferences`, `saved_predictions`, `saved_events`, `alerts`, `notifications`, `reports`) contain emails, notification preferences, and personal history. Only the authenticated, email-verified user whose `request.auth.uid == userId` may read, list, create, update, or delete their own documents.
2. **Official Science Archive Write Protection**: Regular authenticated users CANNOT create, modify, or delete `/solar_observations`, `/solar_events`, `/predictions`, `/model_evaluations`, or `/system_status`. Only verified administrators (`admins/{uid}` document lookup + verified identity) may write official archives or read `/system_status`.
3. **Immutable Ownership & Temporal Integrity**: `uid`, `recordedByUid`, and `createdAt` / `ingestedAt` / `modelGeneratedAt` / `evaluatedAt` are immutable after creation; creation timestamps must equal `request.time`.
4. **Strict Payload Boundaries**: Every string field enforces explicit `.size()` bounds; numeric thresholds and probabilities are bounded (`probabilityThreshold` in `[1, 99]`, `alertThresholdPct` in `[1, 100]`, `probabilityMPlus24h` in `[0, 1]`); enums strictly match allowlists.
5. **Zero Shadow Fields**: All creates enforce `keys().hasAll(...) && keys().hasOnly(...)`; all updates invoke `isValid[Entity](incoming())` and `incoming().diff(existing()).affectedKeys().hasOnly(...)`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/users/user_abc` (`auth == null`).
2. **Cross-user PII read** of `/users/user_abc/preferences/default` while authenticated as `user_xyz`.
3. **Unverified email write** to `/users/user_abc` (`email_verified == false`).
4. **Identity spoofing on create**: `/users/user_abc/saved_predictions/p1` with `uid: "user_victim"` while authenticated as `user_abc`.
5. **Privilege escalation on profile**: `/users/user_abc` with injected field `role: "admin"` or `isAdmin: true`.
6. **Unauthorized official observation write**: non-admin writing `/solar_observations/obs_1`.
7. **Unauthorized prediction tampering**: non-admin modifying `/predictions/pred_1` probability.
8. **Unauthorized system status read**: non-admin querying `/system_status`.
9. **Client-forged timestamp on create**: `/users/user_abc/alerts/a1` with client timestamp instead of `request.time`.
10. **ID poisoning / oversized document ID**: `/users/user_abc/saved_events/${'x'.repeat(200)}`.
11. **Out-of-range numeric poisoning**: `probabilityMPlus24h: 1.75` or `probabilityThreshold: -5`.
12. **Blanket cross-user list query**: attempting `collection(db, 'users')` list without owner isolation.
