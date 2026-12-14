# Security Specification & Hardened Rules Audit (Phase 0–5)

## 1. Data Invariants
1. **Strict Admin Gate (`dinhnga0712.ub@gmail.com`)**: Only verified Google-authenticated administrators (`request.auth.token.email == 'dinhnga0712.ub@gmail.com' && request.auth.token.email_verified == true`, or explicitly registered verified `admins/{uid}` documents) can read, list, create, update, or delete university records.
2. **No Blanket Public or Signed-In Reads**: Collections containing PII (`students`, `teachers`, `subAdmins`, `admins`) and operational collections reject any unauthenticated or non-admin read/list access.
3. **Path ID Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) enforces `isValidId(docId)` (`^[a-zA-Z0-9_-]+$`, `1..128` chars) to block path/ID poisoning.
4. **Strict Keys & Size Boundaries**: Every entity enforces `hasAll(...)` + `hasOnly(...)` + explicit `.size()` checks on every string and array field, preventing shadow/ghost fields and oversized payload exhaustion.
5. **Temporal & Identity Integrity**: Every write requires `updatedByUid == request.auth.uid` and `syncedAt == request.time` (`serverTimestamp()`), rejecting forged client timestamps or spoofed actor UIDs.

## 2. The "Dirty Dozen" Adversarial Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated Read on `students`**: `get /students/SV210344` with `auth == null` -> `PERMISSION_DENIED`.
2. **Email Spoofing (`email_verified == false`)**: `create /departments/DEPT-X` with `token.email == 'dinhnga0712.ub@gmail.com'` and `token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Unauthorized Signed-In User Listing `students` (PII Leak)**: `list /students` with verified `other@gmail.com` (not admin) -> `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection (`isVerified: true`)**: `create /courses/HP-999` including `isVerified: true` -> `PERMISSION_DENIED` (blocked by `hasOnly`).
5. **Client-Forged Timestamp (`syncedAt`)**: `create /rooms/RM-101` with `syncedAt: "2026-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
6. **Actor UID Spoofing (`updatedByUid`)**: `update /courses/HP-CNT301` with `updatedByUid: "other-uid"` -> `PERMISSION_DENIED`.
7. **ID Poisoning (Oversized or Illegal Characters in Doc ID)**: `create /departments/../../../etc` or 200-char doc ID -> `PERMISSION_DENIED` (`isValidId`).
8. **Type Poisoning on Update**: `update /courses/HP-CNT301` setting `credits: "three"` -> `PERMISSION_DENIED` (`is number`).
9. **Resource Exhaustion (1MB String in `name`)**: `create /students/SV999` with 5000-char `name` -> `PERMISSION_DENIED` (`name.size() <= 160`).
10. **Unbounded Array Injection**: `update /departments/DEPT-CNTT` with 100 items in `majors` -> `PERMISSION_DENIED` (`majors.size() <= 40`).
11. **Self-Assigned Admin Escalation**: Non-admin authenticated user attempting `create /admins/{theirUid}` -> `PERMISSION_DENIED`.
12. **Immutable Ownership Tampering on Update**: Modifying `uid` inside `admins/{adminUid}` during update -> `PERMISSION_DENIED`.

## 3. Red Team Conflict & Verification Matrix
- `admins`: Protected by `isAdmin()`, immutable `uid`, strict `hasAll`/`hasOnly`, `email_verified == true`. PASS.
- `systemMeta`: Protected by `isAdmin()`, strict `hasAll`/`hasOnly`, `syncedAt == request.time`. PASS.
- `departments`, `adminClasses`, `courses`, `classes`, `rooms`: Protected by `isAdmin()`, `isValidId()`, full validation helpers + list size/element[0] guards. PASS.
- `students`, `teachers`, `subAdmins`: PII isolated strictly to `isAdmin()`, strict `hasAll`/`hasOnly`, string/list bounds enforced. PASS.
- `attendanceRecords`, `academicResults`, `faceRecognitionLogs`: Protected by `isAdmin()`, bounded coordinates/strings, strict timestamps. PASS.
