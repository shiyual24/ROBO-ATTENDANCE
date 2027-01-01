#!/usr/bin/env node
/**
 * ROBO-ATTENDANCE — Automated Two-Session PostgreSQL Concurrency Test Runner
 * ============================================================================
 * TARGET PROJECT ONLY: krsbwelrsmsbxqonjhup (robo-attendance-concurrency-test)
 *
 * Reads connection string strictly from env var CONC_DB_URL.
 * NEVER hardcodes, logs, or prints credentials or the connection string.
 * Does NOT perform destructive cleanup against append-only tables; delete the
 * disposable project krsbwelrsmsbxqonjhup in Supabase Dashboard when finished.
 *
 * Usage (Windows PowerShell):
 *   $env:CONC_DB_URL = "<Session Pooler URI for krsbwelrsmsbxqonjhup (port 5432)>"
 *   node supabase/tests/run_two_session_concurrency.mjs
 */
import assert from 'node:assert/strict';
import pg from 'pg';

const ALLOWED_PROJECT_REF = 'krsbwelrsmsbxqonjhup';
const FORBIDDEN_PROJECT_REF = 'hldtogujsdxpilnrenmi';

const ADMIN_ID = 'aaaa1111-1111-4111-8111-111111111111';
const MEMBER_ID = 'bbbb2222-2222-4222-8222-222222222222';
const REC_1_ID = 'cccc3333-3333-4333-8333-333333333333';
const REC_2_ID = 'dddd4444-4444-4444-8444-444444444444';

function validateTargetUrl(raw) {
  if (!raw || !raw.trim()) {
    throw new Error('CONC_DB_URL environment variable is not set.');
  }
  if (raw.includes(FORBIDDEN_PROJECT_REF)) {
    throw new Error(
      `ABORTED: CONC_DB_URL references main DEV (${FORBIDDEN_PROJECT_REF}). Only ${ALLOWED_PROJECT_REF} is allowed.`
    );
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('CONC_DB_URL is not a valid PostgreSQL URI.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('CONC_DB_URL must use postgres:// or postgresql:// protocol.');
  }
  if (parsed.port === '6543') {
    throw new Error(
      'ABORTED: Port 6543 is Transaction Pooler mode. Use Session Pooler or direct connection on port 5432.'
    );
  }
  const host = decodeURIComponent(parsed.hostname || '');
  const user = decodeURIComponent(parsed.username || '');
  const matchesDirect = host === `db.${ALLOWED_PROJECT_REF}.supabase.co`;
  const matchesPooler =
    host.endsWith('.pooler.supabase.com') &&
    user.endsWith(`.${ALLOWED_PROJECT_REF}`);
  if (!matchesDirect && !matchesPooler) {
    throw new Error(
      `ABORTED: CONC_DB_URL does not positively identify project ${ALLOWED_PROJECT_REF}.`
    );
  }
}

function makeClient(connectionString) {
  return new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    statement_timeout: 15000,
    query_timeout: 15000,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const results = [];
function record(name, passed, detail) {
  results.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
}

async function main() {
  const dbUrl = process.env.CONC_DB_URL ?? '';
  validateTargetUrl(dbUrl);

  const sessionA = makeClient(dbUrl);
  const sessionB = makeClient(dbUrl);

  try {
    await Promise.all([sessionA.connect(), sessionB.connect()]);

    // Configure strict lock timeout on both sessions
    await sessionA.query("SET lock_timeout = '10s'");
    await sessionB.query("SET lock_timeout = '10s'");

    // Pre-check: genuinely independent backend sessions & clean blank temp DB
    const [{ rows: pidARows }, { rows: pidBRows }] = await Promise.all([
      sessionA.query('SELECT pg_backend_pid() AS pid'),
      sessionB.query('SELECT pg_backend_pid() AS pid'),
    ]);
    const pidA = Number(pidARows[0].pid);
    const pidB = Number(pidBRows[0].pid);
    assert.notEqual(pidA, pidB, 'Session A and Session B must have distinct backend PIDs');
    record('Pre-check: independent sessions', true, `pidA=${pidA}, pidB=${pidB}`);

    const { rows: preCounts } = await sessionA.query(`
      SELECT
        (SELECT count(*)::int FROM auth.users) AS users,
        (SELECT count(*)::int FROM public.attendance_records) AS records,
        (SELECT count(*)::int FROM public.sheet_sync_outbox) AS outbox,
        (SELECT timezone('Asia/Kolkata', now())::date::text) AS today_ist
    `);
    const pre = preCounts[0];
    if (pre.users !== 0 || pre.records !== 0 || pre.outbox !== 0) {
      throw new Error(
        `ABORTED: target database is not empty (users=${pre.users}, records=${pre.records}, outbox=${pre.outbox}).`
      );
    }
    const todayIst = pre.today_ist;
    record('Pre-check: empty temp DB', true, `users=0, records=0, outbox=0, today_ist=${todayIst}`);

    // Setup synthetic accounts ONLY (committed so Session B sees them)
    await sessionA.query('BEGIN');
    await sessionA.query(
      `
      INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role) VALUES
        ($1, 'conc-admin@robotics.edu',
         '{"full_name":"Conc Admin","roll_number":"23EUC9901","branch":"CSE","academic_year":4}'::jsonb,
         'authenticated', 'authenticated'),
        ($2, 'conc-member@robotics.edu',
         '{"full_name":"Conc Member","roll_number":"25/9902","branch":"CHEM","academic_year":2}'::jsonb,
         'authenticated', 'authenticated')
      `,
      [ADMIN_ID, MEMBER_ID]
    );
    await sessionA.query(
      `UPDATE public.profiles SET role = 'admin', status = 'active_admin', requested_admin = false WHERE id = $1`,
      [ADMIN_ID]
    );
    await sessionA.query(
      `UPDATE public.profiles SET status = 'active_member' WHERE id = $1`,
      [MEMBER_ID]
    );
    await sessionA.query('COMMIT');

    // ------------------------------------------------------------------------
    // TEST 0: Simultaneous duplicate attendance INSERT race
    // ------------------------------------------------------------------------
    await sessionA.query('BEGIN');
    await sessionA.query(
      `
      INSERT INTO public.attendance_records (
        id, member_id, attendance_date, recorded_time_ist,
        original_method, original_status, final_status, created_by
      ) VALUES ($1, $2, $3::date, '12:00 PM', 'geofence', 'P', 'P', $2)
      `,
      [REC_1_ID, MEMBER_ID, todayIst]
    );

    await sessionB.query('BEGIN');
    let sessionBSettled = false;
    const dupInsertPromise = sessionB
      .query(
        `
        INSERT INTO public.attendance_records (
          member_id, attendance_date, recorded_time_ist,
          original_method, original_status, final_status, created_by
        ) VALUES ($1, $2::date, '12:00 PM', 'geofence', 'P', 'P', $1)
        `,
        [MEMBER_ID, todayIst]
      )
      .then(
        () => {
          sessionBSettled = true;
          return { ok: true };
        },
        (err) => {
          sessionBSettled = true;
          return { ok: false, code: err.code, constraint: err.constraint };
        }
      );

    await sleep(300);
    const blockedWhileUncommitted = !sessionBSettled;
    await sessionA.query('COMMIT');
    const dupResult = await dupInsertPromise;
    await sessionB.query('ROLLBACK');

    const { rows: dupCountRows } = await sessionA.query(
      `SELECT count(*)::int AS cnt FROM public.attendance_records WHERE member_id = $1 AND attendance_date = $2::date`,
      [MEMBER_ID, todayIst]
    );
    const test0Pass =
      blockedWhileUncommitted &&
      dupResult.ok === false &&
      dupResult.code === '23505' &&
      dupResult.constraint === 'attendance_records_member_date_uniq' &&
      dupCountRows[0].cnt === 1;
    assert.ok(
      test0Pass,
      `Test 0 failed: blocked=${blockedWhileUncommitted}, res=${JSON.stringify(dupResult)}, cnt=${dupCountRows[0].cnt}`
    );
    record(
      'Test 0: Simultaneous duplicate INSERT race',
      true,
      `Session B blocked=${blockedWhileUncommitted}, failed with 23505 (${dupResult.constraint}), final row count=1`
    );

    // Prepare Record 1 correction (rev 2) + unrelated Record 2 inserted AFTER
    // so Record 1 rev 1 is strictly the oldest outbox row
    await sessionA.query(
      `
      UPDATE public.attendance_records
         SET override_status = 'A',
             override_by = $1,
             override_at = clock_timestamp(),
             override_note = 'Concurrency test correction'
       WHERE id = $2
      `,
      [ADMIN_ID, REC_1_ID]
    );
    await sleep(25);
    await sessionA.query(
      `
      INSERT INTO public.attendance_records (
        id, member_id, attendance_date, recorded_time_ist,
        original_method, original_status, final_status, created_by
      ) VALUES ($1, $2, ($3::date - 1), '11:00 AM', 'manual', 'P', 'P', $4)
      `,
      [REC_2_ID, MEMBER_ID, todayIst, ADMIN_ID]
    );

    // ------------------------------------------------------------------------
    // TEST 1, 2 & 3: Same-record serialization + unrelated record parallelism
    // ------------------------------------------------------------------------
    await sessionA.query('BEGIN');
    const { rows: claimA1 } = await sessionA.query(
      `SELECT id, entity_id, operation, record_revision, latest_record_revision, fence_token::bigint AS fence_token FROM public.claim_sheet_sync_jobs('worker-a', 1, 60)`
    );
    assert.equal(claimA1.length, 1, 'Session A should claim exactly 1 job');
    assert.equal(claimA1[0].entity_id, REC_1_ID, 'Session A should claim Record 1 first');
    assert.equal(claimA1[0].operation, 'upsert_attendance');
    assert.equal(Number(claimA1[0].latest_record_revision), 2);
    const job1Id = claimA1[0].id;
    const fence1 = BigInt(claimA1[0].fence_token);

    // While Session A is still UNCOMMITTED, Session B claims up to 20 jobs
    await sessionB.query('BEGIN');
    const { rows: claimB1 } = await sessionB.query(
      `SELECT id, entity_id, operation, fence_token::bigint AS fence_token FROM public.claim_sheet_sync_jobs('worker-b', 20, 60)`
    );
    await sessionB.query('COMMIT');

    const rec1UpsertsInB = claimB1.filter(
      (r) => r.operation === 'upsert_attendance' && r.entity_id === REC_1_ID
    );
    const rec2UpsertsInB = claimB1.filter(
      (r) => r.operation === 'upsert_attendance' && r.entity_id === REC_2_ID
    );
    assert.equal(rec1UpsertsInB.length, 0, 'Session B must NOT claim Record 1 upsert while A holds lock');
    assert.equal(rec2UpsertsInB.length, 1, 'Session B MUST claim unrelated Record 2 upsert in parallel');
    record(
      'Test 1 & 2: Uncommitted same-record contention',
      true,
      `Session A claimed job1 (F1=${fence1}); Session B got 0 Record 1 upserts`
    );
    record(
      'Test 3: Unrelated record stays parallel',
      true,
      `Session B claimed Record 2 upsert while Session A remained uncommitted`
    );

    // Commit Session A and confirm unexpired lease persists
    await sessionA.query('COMMIT');
    const { rows: claimB2 } = await sessionB.query(
      `SELECT id, entity_id, operation FROM public.claim_sheet_sync_jobs('worker-b', 20, 60)`
    );
    assert.equal(
      claimB2.filter((r) => r.operation === 'upsert_attendance' && r.entity_id === REC_1_ID).length,
      0,
      'Session B must still get 0 Record 1 upserts after A commits unexpired lease'
    );
    record('Test 3b: Lease persists after commit', true, 'Session B still blocked by unexpired processing lease');

    // ------------------------------------------------------------------------
    // TEST 4a: Next job for Record 1 claimable after completion
    // ------------------------------------------------------------------------
    const { rows: compA1 } = await sessionA.query(
      `SELECT public.complete_sheet_sync_job($1, 'worker-a', $2, true, NULL, 2) AS ok`,
      [job1Id, fence1.toString()]
    );
    assert.equal(compA1[0].ok, true, 'Session A completion with F1 must succeed');

    const { rows: revCheck } = await sessionA.query(
      `SELECT revision, last_synced_revision FROM public.attendance_records WHERE id = $1`,
      [REC_1_ID]
    );
    assert.equal(revCheck[0].revision, 2);
    assert.equal(revCheck[0].last_synced_revision, 2);

    const { rows: claimB3 } = await sessionB.query(
      `SELECT id, entity_id, operation, fence_token::bigint AS fence_token FROM public.claim_sheet_sync_jobs('worker-b', 10, 60)`
    );
    const rec1Next = claimB3.filter(
      (r) => r.operation === 'upsert_attendance' && r.entity_id === REC_1_ID
    );
    assert.equal(rec1Next.length, 1, 'Session B must now claim next Record 1 upsert');
    const job2Id = rec1Next[0].id;
    const fence2 = BigInt(rec1Next[0].fence_token);
    assert.notEqual(job2Id, job1Id);
    assert.ok(fence2 > fence1, 'fence_token must strictly increase');
    record(
      'Test 4a: Next job claimable after completion',
      true,
      `revision=2, last_synced_revision=2, F2=${fence2} > F1=${fence1}`
    );

    // ------------------------------------------------------------------------
    // TEST 4b: Lease expiry reclaim (same worker name gets higher F3 > F2)
    // ------------------------------------------------------------------------
    await sessionA.query(
      `UPDATE public.sheet_sync_outbox SET lock_expires_at = clock_timestamp() - INTERVAL '5 seconds' WHERE id = $1`,
      [job2Id]
    );
    const { rows: reclaimA } = await sessionA.query(
      `SELECT id, fence_token::bigint AS fence_token FROM public.claim_sheet_sync_jobs('worker-b', 10, 60) WHERE id = $1`,
      [job2Id]
    );
    assert.equal(reclaimA.length, 1, 'Expired job must be reclaimable');
    const fence3 = BigInt(reclaimA[0].fence_token);
    assert.ok(fence3 > fence2, 'Reclaimed job must receive strictly higher fence_token');
    record('Test 4b: Expired lease reclaim (same worker ID)', true, `F3=${fence3} > F2=${fence2}`);

    // ------------------------------------------------------------------------
    // TEST 5: Delayed worker stale fence_token & regression rejected
    // ------------------------------------------------------------------------
    const { rows: staleComp } = await sessionB.query(
      `SELECT public.complete_sheet_sync_job($1, 'worker-b', $2, true, NULL, 2) AS ok`,
      [job2Id, fence2.toString()]
    );
    assert.equal(staleComp[0].ok, false, 'Stale F2 must be rejected even with matching worker_id');

    let regressBlocked = false;
    try {
      await sessionB.query(
        `UPDATE public.attendance_records SET last_synced_revision = 1 WHERE id = $1`,
        [REC_1_ID]
      );
    } catch {
      regressBlocked = true;
    }
    assert.equal(regressBlocked, true, 'last_synced_revision regression must fail');

    const { rows: validComp } = await sessionA.query(
      `SELECT public.complete_sheet_sync_job($1, 'worker-b', $2, true, NULL, 2) AS ok`,
      [job2Id, fence3.toString()]
    );
    assert.equal(validComp[0].ok, true, 'Current F3 completion must succeed');
    record(
      'Test 5a: Delayed worker fencing & regression guard',
      true,
      `stale F2 rejected (false), regression blocked, valid F3 accepted (true)`
    );

    console.log('');
    console.log('NOTE: Test 5b (Apps Script destination-side CAS) is intentionally skipped');
    console.log('      on this isolated DB (no Google Sheets configured).');
    console.log('');
    console.log(`ALL ${results.length} TWO-SESSION CONCURRENCY CHECKS PASSED.`);
    console.log(`Cleanup: delete temporary project ${ALLOWED_PROJECT_REF} in Supabase Dashboard.`);
  } finally {
    await Promise.allSettled([sessionA.end(), sessionB.end()]);
  }
}

main().catch((err) => {
  console.error('[FAIL]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
