# Lumaire Firestore Security Specification

## 1. Data Invariants

1. **Strict Single-Owner Isolation**: Every synced document lives strictly under `/users/{userId}/...`. Only the authenticated, email-verified user whose `request.auth.uid == userId` AND whose document `ownerId == request.auth.uid` may read, list, create, update, or delete it.
2. **Immutable Ownership & Creation Timestamps**: `ownerId`, `fileId`, `id`, `itemId`, `seriesKey`, and `createdAt` (on collections) can never change after creation.
3. **Authoritative Server Timestamp**: Every `create` and `update` must set `serverUpdatedAt == request.time`.
4. **No Shadow Fields**: Every `create` enforces `hasAll(required) && hasOnly(allowed)`. Every `update` enforces `affectedKeys().hasOnly(mutableAllowed)` AND re-runs the entity validation helper `isValid[Entity](incoming())`.
5. **Bounded Types & Sizes**: Every string, array, numeric range, and document ID is strictly validated and capped to prevent oversized writes or ID poisoning.
6. **Verified Identity**: All writes require `request.auth.token.email_verified == true`.
7. **Default Deny**: Catch-all `match /{document=**}` denies all reads and writes outside the 6 explicitly defined collections.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Cross-user read**: User `alice` tries to `get` `/users/bob/progress/file123`.
2. **Cross-user list**: User `alice` tries to `list` `/users/bob/collections`.
3. **Unauthenticated write**: No `auth` attempts `set` `/users/alice/config/preferences`.
4. **Unverified email write**: `alice` with `email_verified: false` attempts `set` `/users/alice/progress/file123`.
5. **Owner spoofing on create**: `alice` writes `/users/alice/progress/file123` with `ownerId: "bob"`.
6. **Owner mutation on update**: `alice` updates `/users/alice/collections/col-1` changing `ownerId` to `"bob"`.
7. **Shadow / ghost field injection**: `alice` writes `/users/alice/progress/file123` with extra field `isAdmin: true`.
8. **ID poisoning**: `alice` writes `/users/alice/progress/${"a".repeat(200)}` or `/users/alice/progress/bad:id!`.
9. **Value poisoning / oversized string**: `alice` updates `/users/alice/itemMeta/movie__1` with `overview` length `5000` (exceeds max 2000).
10. **Unbounded array**: `alice` writes `/users/alice/collections/col-1` with `itemIds` containing `300` items (exceeds max 250).
11. **Forged server timestamp**: `alice` creates `/users/alice/progress/file123` with client-supplied `serverUpdatedAt` instead of `request.time`.
12. **Immutable createdAt tampering**: `alice` updates `/users/alice/collections/col-1` changing `createdAt`.
