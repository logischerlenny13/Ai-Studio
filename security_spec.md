# Firestore Security Specification — Relais

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: `/users/{userId}` contains private email and account preferences and is readable/writable strictly by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`). No blanket `list` on `/users`.
2. **Master Gate Relational Integrity**: A chat at `/users/{userId}/chats/{chatId}` cannot be created unless the parent `/users/{userId}` document exists and `ownerId == request.auth.uid`.
3. **Message Parent Coupling**: A message at `/users/{userId}/chats/{chatId}/messages/{messageId}` cannot be created unless the parent chat document exists with `ownerId == request.auth.uid`, and messages are append-only (no arbitrary mutation of historical messages).
4. **Zero Shadow Fields & Bounded Sizes**: Every string, ID, and array has strict `.size()` and `hasOnly()` constraints; `createdAt` and `updatedAt` must equal `request.time`; immutable fields (`uid`, `ownerId`, `chatId`, `createdAt`) cannot be altered on update.
5. **Zero Secret Persistence**: API keys are never stored in Firestore; `configuredProviders` holds at most 15 provider IDs.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Profile Write**: `uid == auth.uid`, `email_verified == false` on `/users/{uid}`.
2. **Cross-User PII Read**: Authenticated user B tries `get(/users/userA)`.
3. **User Collection Scraping**: Authenticated user A tries `list(/users)`.
4. **Shadow Field Injection on Profile**: Create `/users/{uid}` with extra field `isAdmin: true`.
5. **Identity Spoofing on Chat Create**: User A creates `/users/userA/chats/c1` with `ownerId: "userB"`.
6. **ID Poisoning**: Create chat with 200-char ID or invalid characters (`../evil`).
7. **Orphaned Chat Write**: Create `/users/{uid}/chats/c1` before `/users/{uid}` exists.
8. **Client-Forged Timestamp**: Create chat with `createdAt: "2020-01-01"` instead of `request.time`.
9. **Immutable Field Tampering**: Update `/users/{uid}` attempting to change `uid` or `createdAt`.
10. **Oversized Array Exhaustion**: Update `configuredProviders` with 25 entries (exceeds max 15).
11. **Value Poisoning on Update**: Update `theme` to `"neon-invalid"` or `displayName` to 500-char string.
12. **Message Mutation / Oversized Content**: Update an existing message or create a message with `content` > 20,000 chars or mismatched `chatId`.
