# ROBO-ATTENDANCE — Supabase Database Foundation (Phase 1, Security Patched)

> **Important:** Apply migrations to your **DEVELOPMENT** Supabase project only and review test output before using in production.

## Files

- `config.toml` — Supabase project metadata (no secrets).
- `migrations/0001_initial_schema.sql` — 10 core tables, FKs (`ON DELETE RESTRICT`), year 3–4 Admin eligibility CHECK, monotonic `revision` and `last_synced_revision` (`<= revision`) on `attendance_records`, `sheet_sync_fence_seq`, outbox lease fields (`fence_token`, `locked_by`, `lock_expires_at`), and unconfigured disabled `attendance_config` row.
- `migrations/0002_functions_and_triggers.sql` — Fixed `search_path = ''` functions, explicit `EXECUTE` revokes, safe signup boolean parsing, `auth.users` email sync trigger, future-date `BEFORE INSERT` trigger (forcing `last_synced_revision = 0`), `created_by` immutability, unconditional `last_synced_revision` invariants (non-negative, non-regressing, `<= revision`, disallowed alongside corrections), `clock_timestamp()`-consistent future-correction validation, Active Admin actor validation & no-op rejection, UUID-keyed outbox jobs (`attendance_corrections.id`), and `service_role`-only `claim_sheet_sync_jobs()` / 6-arg `complete_sheet_sync_job()` worker RPCs using `FOR UPDATE SKIP LOCKED` + monotonic `fence_token`.
- `migrations/0003_rls_and_views.sql` — RLS enabled on all 10 tables, restricted `profiles` SELECT (own row or Active Admin only), privacy-safe `get_club_directory()` RPC (5 approved fields, active accounts only), `get_my_attendance()` RPC (omits attendance method), `apply_attendance_correction()` RPC (derives actor from `auth.uid()`), `notification_preferences` active-user checks, and historical `get_admin_daily_summary()` RPC using `membership_periods`.
- `tests/001_phase1_verification.sql` — Transactional (`BEGIN ... ROLLBACK`) single-session PostgreSQL verification suite (~66s due to 3×22s `pg_sleep()` long-transaction `clock_timestamp()` regression check) with `SET LOCAL ROLE authenticated` impersonation tests for Member, Pending, Deactivated, Archived, and Active Admin roles, plus fencing token and `last_synced_revision` invariant checks.
- `tests/002_two_session_concurrency_procedure.md` — Reproducible two-session PostgreSQL test procedure for live `FOR UPDATE SKIP LOCKED` + advisory-lock contention, unrelated-record parallelism, lease expiry reclaim, and delayed-worker rejection.

## Future Google Sheets Sync Worker Contract & CAS Limitation

- **Internal Mother Sheet columns:** In addition to visible columns `A`–`H` (`name`, `roll`, `branch`, `year`, `date`, `time`, `method`, `status`), maintain two internal columns on the `Attendance` tab:
  - Column `I`: `member_id` (stable UUID row identity — never match solely by name).
  - Column `J`: `record_revision` (integer revision written from PostgreSQL `attendance_records.revision`).
- **PostgreSQL lease & fencing (`claim_sheet_sync_jobs` / `complete_sheet_sync_job`):**
  - `claim_sheet_sync_jobs()` serializes `upsert_attendance` jobs per `entity_id` via `FOR UPDATE SKIP LOCKED` + per-record `pg_try_advisory_xact_lock`, reaps expired jobs at `max_attempts` into `dead_letter`, assigns a strictly monotonic `fence_token` from `public.sheet_sync_fence_seq` on every claim, and always returns live `latest_attendance_row` / `latest_record_revision`.
  - `complete_sheet_sync_job(p_job_id, p_worker_id, p_fence_token, p_success, p_error, p_synced_revision)` rejects expired leases, wrong `locked_by`, and stale `fence_token` (even if a crashed worker restarts with the same `worker_id`). On success for `upsert_attendance`, it advances `attendance_records.last_synced_revision` monotonically (`GREATEST(...)`, bounded by `<= revision`) without bumping `revision`.
- **Mandatory single write path — Google Apps Script CAS contract:**
  - Rejecting a stale `complete_sheet_sync_job()` call in PostgreSQL **cannot undo** an HTTP request to Google Sheets that was already in flight before lease expiry (Worker A reads rev 2 → lease expires → Worker B writes rev 3 → Worker A's delayed HTTP request lands afterward and overwrites rev 3). Because Google Sheets REST API (`values.update` / `batchUpdate`) has **NO native CAS / ETag conditional write**, all Mother Sheet attendance writes must follow this strict contract:
    1. **One write path only:** Every attendance write (`upsert_attendance` and `append_correction`) MUST go through the same bound **Google Apps Script Web App**, authenticated with a shared secret/HMAC.
    2. **Serialized critical section:** Acquire `LockService.getScriptLock()` around the entire read → compare → write operation and release it in a `finally` block.
    3. **Reject stale revisions:** Locate the row in `Attendance` using internal column `I` (`member_id`) + column `E` (`date`), read column `J` (`record_revision`), and reject/skip any request where `incoming_revision < existing_revision`.
    4. **Persist accepted revision in column `J`:** Write columns `A:J` atomically only when `incoming_revision >= existing_revision` (or creating a new row), storing the accepted revision in column `J`.
    5. **Deduplicate Correction Log:** Inside the same script lock, verify `payload.correction_id` does not already exist in the `Correction Log` tab before appending, ensuring retries never create duplicate correction rows.
    6. **No bypass path:** Do **not** allow any other worker, admin script, or direct Google Sheets REST API integration to write to the Mother Spreadsheet directly. Direct REST API writes cannot enforce CAS and must never run alongside the Apps Script endpoint.

## Applying Migrations (No Docker Required)

In **Supabase Dashboard → SQL Editor** on your **DEVELOPMENT** project, run in exact order:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_functions_and_triggers.sql`
3. `supabase/migrations/0003_rls_and_views.sql`
4. `supabase/tests/001_phase1_verification.sql` *(runs inside a single `BEGIN ... ROLLBACK` — confirm `PASS: All Phase 1 patched PostgreSQL + RLS + long-tx clock_timestamp() tests succeeded`)*
5. `supabase/tests/002_two_session_concurrency_procedure.md` *(manual two-session test procedure to verify concurrent row locking & stale-worker fencing)*

*(If your hosted Supabase version requires `instance_id` on synthetic `auth.users` inserts in the test script, add `instance_id = '00000000-0000-0000-0000-000000000000'` in step 1 of `001_phase1_verification.sql`.)*

## Bootstrapping the First Credential Admin (Manual)

1. Sign up once via Supabase Auth with the intended Credential Admin email and metadata (`full_name`, `roll_number`, `branch`, `academic_year`). Signup forces `role = 'member'` and `status = 'pending'`.
2. Run **once** in Supabase SQL Editor (replacing `<ADMIN_EMAIL>`):

```sql
BEGIN;
SET LOCAL app.allow_credential_admin_bootstrap = 'true';

UPDATE public.profiles
   SET role = 'admin',
       status = 'active_admin',
       is_credential_admin = true,
       requested_admin = false,
       approved_at = now()
 WHERE lower(email) = lower('<ADMIN_EMAIL>');

-- Verify exactly 1 row was promoted:
SELECT id, email, role, status, is_credential_admin
  FROM public.profiles
 WHERE is_credential_admin = true;

COMMIT;
```

## Configuring Real Club Attendance Settings

`attendance_config` starts **unconfigured and disabled** (`enabled = false`, `coordinates_verified = false`). Replace placeholders only with verified values:

```sql
UPDATE public.attendance_config
   SET location_name        = '<OFFICIAL_LAB_NAME>',
       latitude             = <VERIFIED_LATITUDE>,
       longitude            = <VERIFIED_LONGITUDE>,
       radius_meters        = <VERIFIED_RADIUS_METERS>,
       open_time            = '<HH:MM>',   -- Asia/Kolkata (IST)
       close_time           = '<HH:MM>',   -- Asia/Kolkata (IST)
       tracking_start_date  = '<YYYY-MM-DD>',
       coordinates_verified = true,
       enabled              = true
 WHERE id = 1;
```
