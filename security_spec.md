# Cut And Grave — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document in `/projects/{projectId}`, `/materials/{materialId}`, and `/machines/{machineId}` belongs exclusively to `ownerId == request.auth.uid` with `request.auth.token.email_verified == true`.
2. **Zero PII in Firestore**: No emails, phone numbers, or addresses are stored in Firestore documents.
3. **Immutable Audit Fields**: `ownerId` and `createdAt` can never be mutated after creation; `createdAt` and `updatedAt` must strictly equal `request.time`.
4. **Volumetric & Schema Enforcement**: All IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), all strings enforce explicit `.size()` ceilings, arrays (`layers`) are bounded to `<= 12` elements, and shadow/unknown keys are rejected via `hasOnly()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get(/projects/proj-1)` with `auth = null`.
2. **Unverified Email Write**: `create(/projects/proj-1)` where `auth.token.email_verified == false`.
3. **Cross-Tenant Read**: User B calling `get(/projects/proj-a)` owned by User A.
4. **Blanket List Scraping**: User B calling `list(/projects)` without scoping to `ownerId == B`.
5. **Identity Spoofing on Create**: User A creating `/projects/p2` with `ownerId: "user-b"`.
6. **Shadow / Ghost Field Injection**: Creating or updating a project with extra key `isAdmin: true`.
7. **ID Poisoning**: Creating `/projects/invalid$id/../hack` or a 200-char ID.
8. **Timestamp Forgery**: Creating a project with client-supplied `createdAt` != `request.time`.
9. **Immutable Field Tampering**: Updating `ownerId` or `createdAt` on an existing project.
10. **String Overflow (Denial of Wallet)**: Updating `name` with a 500-character string (> 120 max).
11. **Unbounded Array Poisoning**: Creating a project with `layers` array of 20 items (> 12 max).
12. **Value Type Poisoning on Update**: Updating `thicknessMm` with `"3mm"` (string instead of number) or negative number.
