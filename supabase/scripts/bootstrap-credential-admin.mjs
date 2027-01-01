#!/usr/bin/env node
/**
 * ROBO-ATTENDANCE — One-Time Server-Side Credential Admin Bootstrap
 * ============================================================================
 * Strictly operator-run via Supabase CLI (uses your authenticated CLI session,
 * NOT a public HTTP endpoint, NOT callable from the frontend, NOT containing
 * any hardcoded credentials or service-role keys).
 *
 * Safety guarantees enforced inside one atomic PostgreSQL transaction:
 *   1. Refuses to run if ANY Credential Admin already exists (one-time only).
 *   2. Requires exact matching email in BOTH auth.users AND public.profiles.
 *   3. Requires auth.users.email_confirmed_at IS NOT NULL (verified account).
 *   4. Requires target profile is currently role='member', status='pending',
 *      is_credential_admin=false.
 *   5. Uses transaction-local SET LOCAL app.allow_credential_admin_bootstrap='true'
 *      (automatically cleared at COMMIT/ROLLBACK).
 *   6. Writes an append-only audit_log entry ('credential_admin_bootstrapped').
 *   7. Verifies strictly 1 Credential Admin exists before COMMIT.
 *
 * Usage:
 *   node supabase/scripts/bootstrap-credential-admin.mjs --email you@example.com
 *   node supabase/scripts/bootstrap-credential-admin.mjs --email you@example.com --execute
 *   (Without --execute, performs a dry-run verification inside ROLLBACK.)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const emailIdx = args.indexOf('--email');
const email = emailIdx !== -1 ? (args[emailIdx + 1] ?? '').trim().toLowerCase() : '';
const execute = args.includes('--execute');

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error(
    'Usage: node supabase/scripts/bootstrap-credential-admin.mjs --email <verified-email> [--execute]'
  );
  process.exit(1);
}

// Escape single quotes strictly for PostgreSQL string literal safety
const sqlEmail = email.replaceAll("'", "''");
const txEnd = execute ? 'COMMIT;' : 'ROLLBACK;';

const sql = `
BEGIN;

DO $$
DECLARE
  v_target_email   TEXT := lower(btrim('${sqlEmail}'));
  v_existing_count INT;
  v_user_id        UUID;
  v_confirmed_at   TIMESTAMPTZ;
  v_role           TEXT;
  v_status         TEXT;
  v_is_cred        BOOLEAN;
  v_updated_count  INT;
BEGIN
  -- 1. Strictly one-time: abort if a Credential Admin already exists
  SELECT count(*) INTO v_existing_count
    FROM public.profiles
   WHERE is_credential_admin = true;
  IF v_existing_count > 0 THEN
    RAISE EXCEPTION 'Bootstrap aborted: % Credential Admin account(s) already exist.', v_existing_count;
  END IF;

  -- 2. Resolve target from auth.users (must exist & be email-verified)
  SELECT id, email_confirmed_at
    INTO v_user_id, v_confirmed_at
    FROM auth.users
   WHERE lower(email) = v_target_email;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Bootstrap aborted: no auth.users account found for %.', v_target_email;
  END IF;
  IF v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Bootstrap aborted: email % is not verified yet (email_confirmed_at is NULL).', v_target_email;
  END IF;

  -- 3. Verify target profile is in expected initial pending state
  SELECT role, status, is_credential_admin
    INTO v_role, v_status, v_is_cred
    FROM public.profiles
   WHERE id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bootstrap aborted: no public.profiles row found for %.', v_target_email;
  END IF;
  IF v_is_cred OR v_role <> 'member' OR v_status <> 'pending' THEN
    RAISE EXCEPTION 'Bootstrap aborted: target profile must be pending member (got role=%, status=%, is_cred=%).',
      v_role, v_status, v_is_cred;
  END IF;

  -- 4. Enable transaction-local bootstrap guard ONLY for this single UPDATE
  PERFORM pg_catalog.set_config('app.allow_credential_admin_bootstrap', 'true', true);

  UPDATE public.profiles
     SET role                = 'admin',
         status              = 'active_admin',
         is_credential_admin = true,
         requested_admin     = false,
         approved_at         = pg_catalog.now(),
         status_changed_at   = pg_catalog.now()
   WHERE id = v_user_id
     AND is_credential_admin = false
     AND role = 'member'
     AND status = 'pending';

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  PERFORM pg_catalog.set_config('app.allow_credential_admin_bootstrap', 'false', true);

  IF v_updated_count <> 1 THEN
    RAISE EXCEPTION 'Bootstrap aborted: expected 1 updated row, got %.', v_updated_count;
  END IF;

  -- 5. Confirm strictly 1 Credential Admin exists in the database
  SELECT count(*) INTO v_existing_count
    FROM public.profiles
   WHERE is_credential_admin = true;
  IF v_existing_count <> 1 THEN
    RAISE EXCEPTION 'Bootstrap invariant failed: expected 1 Credential Admin, got %.', v_existing_count;
  END IF;

  -- 6. Record immutable append-only audit entry
  INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
  VALUES (
    'credential_admin_bootstrapped',
    'profile',
    v_user_id::TEXT,
    NULL,
    pg_catalog.jsonb_build_object(
      'email', v_target_email,
      'method', 'manual_cli_bootstrap',
      'dry_run', ${execute ? 'false' : 'true'}
    )
  );
END;
$$;

SELECT id, email, role, status, is_credential_admin, approved_at
  FROM public.profiles
 WHERE lower(email) = lower(btrim('${sqlEmail}'));

${txEnd}
`;

const tmpFile = path.join(os.tmpdir(), `robo-bootstrap-${Date.now()}.sql`);
fs.writeFileSync(tmpFile, sql, 'utf8');

try {
  console.log(
    execute
      ? `Executing one-time Credential Admin bootstrap for ${email} on linked DEV project...`
      : `Running DRY-RUN bootstrap check (ROLLBACK) for ${email} on linked DEV project...`
  );
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const out = execFileSync(
    cmd,
    ['supabase', 'db', 'query', '--remote', '--file', tmpFile, '--yes'],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  );
  console.log(out);
  console.log(
    execute
      ? 'SUCCESS: Credential Admin bootstrapped and committed.'
      : 'DRY-RUN PASSED: All preconditions verified and rolled back cleanly. Re-run with --execute to commit.'
  );
} finally {
  fs.rmSync(tmpFile, { force: true });
}
