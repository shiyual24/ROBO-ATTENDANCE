# ROBO-ATTENDANCE — Two-Session PostgreSQL Concurrency Test Procedure

> **Execution status:** **NOT EXECUTED** on the local workspace (`psql`, `postgres`, `docker`, and `supabase` CLI are not installed locally). Run this procedure against your **DEVELOPMENT** Supabase PostgreSQL database **after** applying migrations `0001`, `0002`, and `0003`.

Single-session verification (`supabase/tests/001_phase1_verification.sql`) cannot exercise genuine concurrent row locks (`FOR UPDATE SKIP LOCKED`) or `pg_try_advisory_xact_lock()` contention between transactions. Use **two independent PostgreSQL connections** (two `psql` terminals or two separate Supabase SQL Editor tabs running dedicated transactions) to verify all five scenarios below.

---

## Setup (Run once in Session A before starting)

Creates two synthetic attendance records for one synthetic member (`Record 1` with two queued `upsert_attendance` jobs: rev 1 + rev 2; `Record 2` with one unrelated `upsert_attendance` job).

```sql
-- SESSION A (Setup — commit so Session B can see the rows)
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role) VALUES
  ('aaaa1111-1111-4111-8111-111111111111', 'conc-admin@robotics.edu',
   '{"full_name":"Conc Admin","roll_number":"23EUC9901","branch":"CSE","academic_year":4}'::jsonb,
   'authenticated', 'authenticated'),
  ('bbbb2222-2222-4222-8222-222222222222', 'conc-member@robotics.edu',
   '{"full_name":"Conc Member","roll_number":"25/9902","branch":"CHEM","academic_year":2}'::jsonb,
   'authenticated', 'authenticated')
ON CONFLICT (id) DO NOTHING;

-- Promote synthetic admin (requires bootstrap flag only if no credential admin exists;
-- otherwise update role/status directly as service_role / postgres)
UPDATE public.profiles
   SET role = 'admin', status = 'active_admin', requested_admin = false
 WHERE id = 'aaaa1111-1111-4111-8111-111111111111';

UPDATE public.profiles
   SET status = 'active_member'
 WHERE id = 'bbbb2222-2222-4222-8222-222222222222';

-- Record 1 (today IST) — creates job rev 1
INSERT INTO public.attendance_records (
  id, member_id, attendance_date, recorded_time_ist,
  original_method, original_status, final_status, created_by
) VALUES (
  'cccc3333-3333-4333-8333-333333333333',
  'bbbb2222-2222-4222-8222-222222222222',
  (timezone('Asia/Kolkata', now()))::date,
  '12:00 PM', 'geofence', 'P', 'P',
  'bbbb2222-2222-4222-8222-222222222222'
);

-- Correction on Record 1 — creates job rev 2 (plus append_correction job)
UPDATE public.attendance_records
   SET override_status = 'A',
       override_by     = 'aaaa1111-1111-4111-8111-111111111111',
       override_at     = clock_timestamp(),
       override_note   = 'Concurrency test correction'
 WHERE id = 'cccc3333-3333-4333-8333-333333333333';

-- Record 2 (yesterday IST) — unrelated record with its own upsert job
INSERT INTO public.attendance_records (
  id, member_id, attendance_date, recorded_time_ist,
  original_method, original_status, final_status, created_by
) VALUES (
  'dddd4444-4444-4444-8444-444444444444',
  'bbbb2222-2222-4222-8222-222222222222',
  (timezone('Asia/Kolkata', now()))::date - 1,
  '11:00 AM', 'manual', 'P', 'P',
  'aaaa1111-1111-4111-8111-111111111111'
);

COMMIT;
```

*(If your hosted Supabase version requires `instance_id` on synthetic `auth.users` inserts, add `instance_id = '00000000-0000-0000-0000-000000000000'`.)*

---

## Test 1 & Test 2: Two workers claim different jobs for the same record (only one active lease)

Keep **Session A open without committing** to prove live `pg_try_advisory_xact_lock()` + `FOR UPDATE SKIP LOCKED` contention.

**Step 1 — Session A (do NOT commit yet):**
```sql
BEGIN;
SELECT id, entity_id, operation, record_revision, latest_record_revision, fence_token
  FROM public.claim_sheet_sync_jobs('worker-a', 1, 60);
```
**Expected (Session A):** Returns 1 `upsert_attendance` job for `Record 1` (`cccc3333-...`), with `latest_record_revision = 2`, `fence_token = <F1>`.

**Step 2 — Session B (while Session A is still uncommitted):**
```sql
BEGIN;
SELECT id, entity_id, operation, record_revision, latest_record_revision, fence_token
  FROM public.claim_sheet_sync_jobs('worker-b', 20, 60);
COMMIT;
```
**Expected (Session B):**
- **Test 1/2 PASS:** Does **NOT** return the second `upsert_attendance` job for `Record 1` (`cccc3333-...`), because Session A holds the transaction-scoped advisory lock `'upsert_attendance:cccc3333-...'` (and even after Session A commits, Session A holds the unexpired `processing` lease).
- **Test 3 PASS (unrelated record parallel):** **DOES** return the `upsert_attendance` job for unrelated `Record 2` (`dddd4444-...`) (plus the `append_correction` job, which is not serialized with upserts).

**Step 3 — Commit Session A and confirm lease persistence:**
```sql
-- SESSION A
COMMIT;
```
Re-run Session B's `claim_sheet_sync_jobs('worker-b', 20, 60)`:
- **Expected:** Still returns **0 rows** for `Record 1` (`cccc3333-...`) because the unexpired `processing` row exists.

---

## Test 4: Next job becomes claimable after completion or expiry

### 4a. After completion
```sql
-- SESSION A (substitute <JOB_1_ID> and <F1> from Test 1)
SELECT public.complete_sheet_sync_job('<JOB_1_ID>', 'worker-a', <F1>, true, NULL, 2);
-- Expected: true

-- Confirm last_synced_revision advanced to 2 without bumping revision
SELECT revision, last_synced_revision
  FROM public.attendance_records
 WHERE id = 'cccc3333-3333-4333-8333-333333333333';
-- Expected: revision = 2, last_synced_revision = 2

-- SESSION B
SELECT id, entity_id, operation, record_revision, latest_record_revision, fence_token
  FROM public.claim_sheet_sync_jobs('worker-b', 10, 60);
-- Expected: NOW returns the second upsert_attendance job for Record 1 with <F2> > <F1>
```

### 4b. After lease expiry (simulating crashed Worker B)
```sql
-- Force Worker B's lease to expire (substitute <JOB_2_ID>)
UPDATE public.sheet_sync_outbox
   SET lock_expires_at = clock_timestamp() - INTERVAL '5 seconds'
 WHERE id = '<JOB_2_ID>';

-- SESSION A (reclaim — even using the SAME worker name 'worker-b')
SELECT id, fence_token, latest_record_revision
  FROM public.claim_sheet_sync_jobs('worker-b', 10, 60)
 WHERE id = '<JOB_2_ID>';
-- Expected: Reclaimed with <F3> > <F2>
```

---

## Test 5: Delayed worker cannot regress database bookkeeping or Mother Sheet

### 5a. PostgreSQL fencing rejection (exact guarantee)
```sql
-- SESSION B (delayed crashed Worker B tries to complete using old <F2>)
SELECT public.complete_sheet_sync_job('<JOB_2_ID>', 'worker-b', <F2>, true, NULL, 2);
-- Expected: false (rejected even though worker_id matches!)

-- Trying to force last_synced_revision downward or above revision also fails:
UPDATE public.attendance_records
   SET last_synced_revision = 1
 WHERE id = 'cccc3333-3333-4333-8333-333333333333';
-- Expected: ERROR (cannot regress 1 < 2)
```

### 5b. Google Sheets destination-side CAS guarantee (Apps Script endpoint — Phase 2/3)
Because Google Sheets REST API (`values.update`) lacks conditional writes (no ETag / `If-Match` / CAS), **only** a serialized destination gate can reject an already-in-flight delayed HTTP write:
1. Send request 1 with `record_revision = 3` through the bound Google Apps Script endpoint holding `LockService.getScriptLock()`.
2. Confirm column `J` (`record_revision`) in the Mother Spreadsheet `Attendance` tab stores `3`.
3. Replay delayed request 2 carrying `record_revision = 2` for the same `member_id` (column `I`) + `date` (column `E`).
4. **Expected:** Apps Script detects `2 < 3`, leaves the row untouched at revision `3`, and returns `{ ok: true, skipped_stale: true, existing_revision: 3 }`.

---

## Cleanup (Optional — DEV database only)

Because production tables enforce `ON DELETE RESTRICT` and append-only triggers to protect real history, **only** reset synthetic concurrency test rows on a disposable DEV database by dropping/re-creating the test project or running cleanup in a disposable branch where triggers are intentionally bypassed by a superuser. **Never disable append-only or delete-protection triggers in production.**
