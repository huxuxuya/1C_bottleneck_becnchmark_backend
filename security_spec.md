# Security Specification: Облако замеров 1С

## 1. Data Invariants

1. **Duplicate Protection & Path Integrity**: Every `benchmark_runs/{runId}` document ID MUST match `^[a-zA-Z0-9_\-]{3,128}$` and equal `data.id`.
2. **Default Pending Ingestion**: Unauthenticated 1C submissions (`POST /api/runs`) can ONLY create runs with `status == 'pending'`, `approved_at == null`, `approved_by == null`, `rejection_reason == null`, and `created_at == request.time`.
3. **Public Visibility Isolation**: Unauthenticated `get` and `list` queries on `benchmark_runs` and `payload_chunks` can ONLY read runs with `status == 'approved'`. `pending` and `rejected` runs are invisible to non-admins.
4. **Verified Admin Moderation Only**: Only verified Google accounts (`request.auth.token.email_verified == true`) matching the server/rules admin allowlist can read non-approved runs or execute `approve` / `reject` state transitions.
5. **Immutable Run Metadata**: Once created, `id`, `author_id`, `created_at`, `chunk_count`, `payload_bytes`, `schema_version`, and `results_count` can never be mutated.
6. **Atomic Payload Chunking (Master Gate)**: `payload_chunks/{chunkId}` can only be created atomically alongside a valid parent `benchmark_runs/{runId}` document (`existsAfter`) and read only when the parent run is `approved` or the caller is an admin.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Approved Submission**: Anonymous create with `status: "approved"` -> MUST fail (`PERMISSION_DENIED`).
2. **Ghost / Shadow Field Injection**: Create or update with extra key `isAdmin: true` -> MUST fail (`hasOnly` rejection).
3. **ID Poisoning**: Document ID with path chars or >128 bytes -> MUST fail (`isValidId` rejection).
4. **Mismatched Document ID**: Path `runId: "run-1"` with `data.id: "run-2"` -> MUST fail.
5. **Email Spoofing (Unverified Admin)**: Token with `email: "fedorkept@gmail.com"` and `email_verified: false` -> MUST fail (`isVerifiedUser` rejection).
6. **Non-Admin Moderation**: Signed-in verified non-admin attempts to update `status` to `"approved"` -> MUST fail.
7. **Immutable Field Tampering**: Admin attempts to alter `author_id` or `created_at` during approval -> MUST fail.
8. **Backdated Timestamp**: Create with client-chosen `created_at` != `request.time` -> MUST fail.
9. **Oversized String / Denial of Wallet**: `note` > 1000 chars or `author_id` > 100 chars or chunk `data` > 750000 chars -> MUST fail.
10. **Orphaned Payload Chunk**: Creating `/benchmark_runs/missing/payload_chunks/0` without parent run -> MUST fail (`existsAfter` Master Gate).
11. **Pending Run Scraping**: Anonymous `list` without `status == 'approved'` filter -> MUST fail (Query Enforcer).
12. **Self-Assigned Admin Privilege**: Authenticated non-admin attempts to write `/admins/{uid}` -> MUST fail.
