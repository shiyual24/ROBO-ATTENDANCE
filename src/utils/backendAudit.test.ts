import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

const EDGE_FUNCTIONS = [
  'mark-attendance',
  'manual-attendance',
  'manage-member',
  'attendance-config',
  'sync-sheets',
];

test('edge functions: all 5 endpoints exist with verified auth and no exposed secrets', () => {
  for (const fn of EDGE_FUNCTIONS) {
    const src = fs.readFileSync(
      path.join(ROOT, 'supabase', 'functions', fn, 'index.ts'),
      'utf8'
    );
    assert.match(src, /Deno\.serve\(/, `${fn} missing Deno.serve`);
    assert.match(src, /handlePreflight\(req\)/, `${fn} missing CORS preflight`);
    assert.match(src, /verifyActiveUser\(/, `${fn} missing verified JWT user check`);
    assert.doesNotMatch(src, /AIza|PRIVATE KEY|service_account|eyJhbGci/);
  }

  // Member endpoint MUST never leak distance, coordinates, radius, or original_method
  const markSrc = fs.readFileSync(
    path.join(ROOT, 'supabase', 'functions', 'mark-attendance', 'index.ts'),
    'utf8'
  );
  assert.doesNotMatch(markSrc, /distanceMeters|radius_meters:\s*config/);
  assert.match(markSrc, /code:\s*'outside_geofence'/);
  assert.match(markSrc, /code:\s*'duplicate'/);

  // Sync worker uses monotonic fence_token + Apps Script CAS only (no direct Sheets REST writes)
  const syncSrc = fs.readFileSync(
    path.join(ROOT, 'supabase', 'functions', 'sync-sheets', 'index.ts'),
    'utf8'
  );
  assert.match(syncSrc, /claim_sheet_sync_jobs/);
  assert.match(syncSrc, /complete_sheet_sync_job/);
  assert.match(syncSrc, /p_fence_token:\s*job\.fence_token/);
  assert.doesNotMatch(syncSrc, /sheets\.googleapis\.com/);

  // Bound Apps Script CAS contract
  const gs = fs.readFileSync(path.join(ROOT, 'google-apps-script', 'Code.gs'), 'utf8');
  assert.match(gs, /LockService\.getScriptLock\(\)/);
  assert.match(gs, /row\.revision < existingRev/);
  assert.match(gs, /getDisplayValues\(\)/);
  assert.match(gs, /duplicate_skipped/);
  assert.match(gs, /lock\.releaseLock\(\)/);
});

test('frontend live adapter: connects cleanly without hardcoded secrets', () => {
  const ctx = fs.readFileSync(path.join(ROOT, 'src', 'context', 'AppContext.tsx'), 'utf8');
  const svc = fs.readFileSync(
    path.join(ROOT, 'src', 'services', 'supabaseDataService.ts'),
    'utf8'
  );
  assert.match(ctx, /invokeEdgeFunction/);
  assert.match(ctx, /isLiveBackend/);
  assert.match(svc, /get_club_directory/);
  assert.match(svc, /get_my_attendance/);
  assert.match(svc, /get_attendance_availability/);
  assert.doesNotMatch(ctx + svc, /SERVICE_ROLE|GOOGLE_SERVICE_ACCOUNT|APPS_SCRIPT_SHARED_SECRET/);
});

test('credential admin bootstrap: strictly server-side CLI only, never exposed to frontend/HTTP', () => {
  const script = fs.readFileSync(
    path.join(ROOT, 'supabase', 'scripts', 'bootstrap-credential-admin.mjs'),
    'utf8'
  );
  assert.match(script, /v_confirmed_at IS NULL/);
  assert.match(script, /existing_credential_admins|is_credential_admin = true/);
  assert.match(script, /credential_admin_bootstrapped/);
  assert.match(script, /ROLLBACK;/);
  assert.match(script, /set_config\('app\.allow_credential_admin_bootstrap', 'true', true\)/);
  assert.match(script, /set_config\('app\.allow_credential_admin_bootstrap', 'false', true\)/);

  // Confirm NO Edge Function and NO frontend code can trigger bootstrap
  for (const fn of EDGE_FUNCTIONS) {
    const src = fs.readFileSync(
      path.join(ROOT, 'supabase', 'functions', fn, 'index.ts'),
      'utf8'
    );
    assert.doesNotMatch(
      src,
      /allow_credential_admin_bootstrap|is_credential_admin:\s*true/,
      `${fn} must NEVER trigger Credential Admin bootstrap`
    );
  }
  const appCtx = fs.readFileSync(path.join(ROOT, 'src', 'context', 'AppContext.tsx'), 'utf8');
  assert.doesNotMatch(appCtx, /allow_credential_admin_bootstrap|is_credential_admin:\s*true/);
});
