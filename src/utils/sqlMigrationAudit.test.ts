import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');

const m1 = fs.readFileSync(path.join(MIGRATIONS_DIR, '0001_initial_schema.sql'), 'utf8');
const m2 = fs.readFileSync(path.join(MIGRATIONS_DIR, '0002_functions_and_triggers.sql'), 'utf8');
const m3 = fs.readFileSync(path.join(MIGRATIONS_DIR, '0003_rls_and_views.sql'), 'utf8');
const testSql = fs.readFileSync(
  path.join(ROOT, 'supabase', 'tests', '001_phase1_verification.sql'),
  'utf8'
);
const twoSessionDoc = fs.readFileSync(
  path.join(ROOT, 'supabase', 'tests', '002_two_session_concurrency_procedure.md'),
  'utf8'
);
const readmeDoc = fs.readFileSync(path.join(ROOT, 'supabase', 'README.md'), 'utf8');
const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
const allSql = `${m1}\n${m2}\n${m3}`;

const REQUIRED_TABLES = [
  'profiles',
  'membership_periods',
  'academic_year_history',
  'academic_rollover_actions',
  'attendance_records',
  'attendance_corrections',
  'attendance_config',
  'audit_log',
  'sheet_sync_outbox',
  'notification_preferences',
];

test('static SQL: all 10 required tables exist with RLS enabled', () => {
  for (const table of REQUIRED_TABLES) {
    assert.match(
      m1,
      new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`),
      `Missing table: ${table}`
    );
    assert.match(
      m3,
      new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY;`),
      `RLS not enabled on: ${table}`
    );
  }
});

test('static SQL: critical constraints, timezone, and no invented config values', () => {
  assert.match(m1, /UNIQUE \(member_id, attendance_date\)/);
  assert.match(m1, /CHECK \(original_status IN \('P', 'A', 'L'\)\)/);
  assert.match(m1, /CHECK \(original_method IN \('geofence', 'manual'\)\)/);
  assert.match(m1, /profiles_admin_year_eligibility_chk/);
  assert.match(m1, /attendance_corrections_no_noop_chk/);
  assert.match(m1, /sheet_sync_outbox_lock_chk/);
  assert.match(m1, /Asia\/Kolkata/);
  assert.match(m1, /ON DELETE RESTRICT/);
  assert.match(m1, /profiles_single_credential_admin_uidx/);
  assert.match(m1, /attendance_config_enabled_requires_verified_chk/);
  // Future-date guard moved out of CHECK constraint into trigger
  assert.doesNotMatch(m1, /attendance_records_no_future_chk/);
  assert.match(m2, /protect_attendance_insert/);
  // Zero invented coordinates
  assert.match(m1, /VALUES \(1, 'UNCONFIGURED — supply verified club location before enabling', false, false\)/);
  assert.doesNotMatch(m1, /26\.8467|75\.809/);
});

test('static SQL: H1–H4 fixes, fixed search_path, and strict grants', () => {
  const fnCount =
    (m2.match(/CREATE OR REPLACE FUNCTION/g) || []).length +
    (m3.match(/CREATE OR REPLACE FUNCTION/g) || []).length;
  const searchPathCount =
    (m2.match(/SET search_path = ''/g) || []).length +
    (m3.match(/SET search_path = ''/g) || []).length;
  assert.equal(searchPathCount, fnCount, `search_path mismatch: ${searchPathCount}/${fnCount}`);

  // H1: profiles direct SELECT restricted to own row + Active Admin; get_club_directory returns 5 safe fields
  assert.doesNotMatch(m3, /CREATE POLICY profiles_select_active_directory/);
  assert.match(m3, /CREATE POLICY profiles_select_admin/);
  const dirRpc = m3.match(/CREATE OR REPLACE FUNCTION public\.get_club_directory[\s\S]*?\$\$;/);
  assert.ok(dirRpc, 'get_club_directory missing');
  assert.doesNotMatch(dirRpc[0], /email|is_credential_admin|requested_admin|approved_by|status_changed_by/);

  // H2: correction outbox keys use v_correction_id (not override_at/now)
  assert.match(m2, /'att:' \|\| NEW\.id::text \|\| ':cor:' \|\| v_correction_id::text/);
  assert.match(m2, /'cor:' \|\| v_correction_id::text/);
  assert.doesNotMatch(m2, /:ovr:' \|\| NEW\.override_at/);

  // H3: worker claim uses FOR UPDATE SKIP LOCKED + advisory serialization + dead-letter reaper + lease expiry validation
  assert.match(m2, /FOR UPDATE SKIP LOCKED/);
  assert.match(m2, /pg_try_advisory_xact_lock/);
  assert.match(m2, /dead_letter/);
  assert.match(m2, /lock_expires_at > v_now/);
  assert.match(m2, /latest_attendance_row/);
  assert.match(m2, /GRANT EXECUTE ON FUNCTION public\.claim_sheet_sync_jobs[\s\S]*?TO service_role/);

  // H4: metadata-only updates rejected + created_by immutable + actor validated + apply_attendance_correction derives auth.uid()
  assert.match(m2, /Metadata-only correction updates are not allowed/);
  assert.match(m2, /attendance_records\.created_by is immutable/);
  assert.match(m2, /Only an Active Admin can create attendance corrections/);
  assert.match(m3, /CREATE OR REPLACE FUNCTION public\.apply_attendance_correction/);

  // Internal helper locked down from authenticated clients
  assert.match(m2, /REVOKE ALL ON FUNCTION public\.is_attendance_window_closed_ist\(\) FROM PUBLIC, anon, authenticated/);

  // Safe boolean parsing & email sync trigger
  assert.match(m2, /v_req_raw IN \('true', 't', '1'\)/);
  assert.match(m2, /trg_on_auth_user_email_updated/);

  // Member RPC omits original_method
  const rpcMatch = m3.match(/CREATE OR REPLACE FUNCTION public\.get_my_attendance[\s\S]*?\$\$;/);
  assert.ok(rpcMatch, 'get_my_attendance RPC missing');
  assert.doesNotMatch(rpcMatch[0], /original_method|original_status|override_by|override_note/);

  // Notification preferences require active user
  const notifActiveMatches = (m3.match(/notification_prefs_[\s\S]*?public\.is_active_user\(\)/g) || []).length;
  assert.equal(notifActiveMatches, 3, 'All 3 notification_preferences policies must check is_active_user()');
});

test('static security: no secrets or service-role keys in SQL or .env.example', () => {
  assert.doesNotMatch(allSql, /AIza|PRIVATE KEY|service_account|eyJhbGci/);
  assert.doesNotMatch(testSql, /AIza|PRIVATE KEY|service_account|eyJhbGci/);
  assert.doesNotMatch(envExample, /^VITE_.*(SERVICE_ROLE|GOOGLE_SERVICE_ACCOUNT|SECRET|PRIVATE)/m);
});

test('static SQL: monotonic fencing token, last_synced_revision, and CAS documentation', () => {
  // Sequence & schema columns
  assert.match(m1, /CREATE SEQUENCE IF NOT EXISTS public\.sheet_sync_fence_seq/);
  assert.match(m1, /last_synced_revision\s+INTEGER NOT NULL DEFAULT 0/);
  assert.match(m1, /attendance_records_synced_rev_chk/);
  assert.match(m1, /fence_token\s+BIGINT/);
  assert.match(m1, /fence_token IS NOT NULL/);

  // Sequence locked down from PUBLIC, anon, authenticated
  assert.match(
    m2,
    /REVOKE ALL ON SEQUENCE public\.sheet_sync_fence_seq\s+FROM PUBLIC, anon, authenticated/
  );

  // Sync-bookkeeping bypass guards non-negative, monotonicity, upper bound & insert=0 without bumping revision
  assert.match(m2, /NEW\.last_synced_revision := 0;/);
  assert.match(m2, /attendance_records\.last_synced_revision cannot be negative/);
  assert.match(m2, /attendance_records\.last_synced_revision cannot regress/);
  assert.match(m2, /attendance_records\.last_synced_revision cannot exceed current revision/);
  assert.match(m2, /cannot be modified in the same update as an attendance correction/);

  // Consistent clock_timestamp() future-correction check (no stale now() comparison)
  assert.match(m2, /NEW\.override_at > pg_catalog\.clock_timestamp\(\) \+ INTERVAL '1 minute'/);
  assert.doesNotMatch(m2, /NEW\.override_at > pg_catalog\.now\(\) \+ INTERVAL '1 minute'/);

  // claim_sheet_sync_jobs assigns nextval fence_token & locks single row (no cursor prefetch locking);
  // old 4-arg complete dropped; 6-arg locked to service_role
  assert.match(m2, /SELECT lock_o\.id[\s\S]*?FOR UPDATE SKIP LOCKED/);
  assert.match(m2, /IF NOT FOUND THEN\s+CONTINUE;\s+END IF;/);
  assert.match(m2, /pg_catalog\.nextval\('public\.sheet_sync_fence_seq'\)/);
  assert.match(m2, /DROP FUNCTION IF EXISTS public\.complete_sheet_sync_job\(UUID, TEXT, BOOLEAN, TEXT\)/);
  assert.match(
    m2,
    /REVOKE ALL ON FUNCTION public\.complete_sheet_sync_job\(UUID, TEXT, BIGINT, BOOLEAN, TEXT, INTEGER\) FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    m2,
    /GRANT EXECUTE ON FUNCTION public\.complete_sheet_sync_job\(UUID, TEXT, BIGINT, BOOLEAN, TEXT, INTEGER\) TO service_role/
  );
  assert.match(m2, /AND fence_token = p_fence_token/);
  assert.match(m2, /AND p_synced_revision <= revision/);

  // Verification SQL wrapped in single BEGIN ... ROLLBACK with long-tx regression & 6-arg calls
  assert.match(testSql, /^[\s\S]*?\bBEGIN;/);
  assert.match(testSql, /\bROLLBACK;\s*$/);
  assert.match(testSql, /pg_catalog\.pg_sleep\(22\)/);
  assert.match(testSql, /Long-transaction valid correction/);
  const oldCalls = testSql.match(/complete_sheet_sync_job\([^)]*\)/g) || [];
  assert.ok(oldCalls.length >= 5, 'Expected at least 5 complete_sheet_sync_job calls in 001_phase1_verification.sql');
  for (const call of oldCalls) {
    const commaCount = (call.match(/,/g) || []).length;
    assert.equal(commaCount, 5, `Expected 6-arg complete_sheet_sync_job call, got: ${call}`);
  }

  // Two-session procedure & README document strict Apps Script CAS contract & unexecuted status
  assert.match(twoSessionDoc, /NOT EXECUTED/);
  assert.match(twoSessionDoc, /LockService\.getScriptLock\(\)/);
  assert.match(readmeDoc, /NO native CAS \/ ETag conditional write/);
  assert.match(readmeDoc, /One write path only/);
  assert.match(readmeDoc, /No bypass path/);
  assert.match(readmeDoc, /002_two_session_concurrency_procedure\.md/);
});
