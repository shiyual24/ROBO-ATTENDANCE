-- ============================================================================
-- ROBO-ATTENDANCE — Phase 1 Database Verification Suite (Transactional)
-- ============================================================================
-- Executes inside a SINGLE BEGIN ... ROLLBACK transaction so NO test records persist.
-- Run in the DEVELOPMENT Supabase SQL Editor AFTER migrations 0001, 0002, 0003.
-- NOTE: Runs inside a SINGLE PostgreSQL session (~66s total due to 3x22s
--       pg_sleep() statements verifying long-transaction clock_timestamp()
--       correction handling; split into 22s calls to stay below 60s
--       statement_timeout limits).
--       Single-session assertions verify state-machine serialization, lease
--       expiry, fencing tokens, last_synced_revision invariants, and
--       dead-letter logic, NOT multi-session concurrent locking.
--       To test true concurrent FOR UPDATE SKIP LOCKED behavior, follow
--       supabase/tests/002_two_session_concurrency_procedure.md.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_id     UUID := '11111111-1111-4111-8111-111111111111';
  v_member_id    UUID := '22222222-2222-4222-8222-222222222222';
  v_pending_id   UUID := '33333333-3333-4333-8333-333333333333';
  v_deact_id     UUID := '44444444-4444-4444-8444-444444444444';
  v_arch_id      UUID := '55555555-5555-4555-8555-555555555555';
  v_today        DATE := (timezone('Asia/Kolkata', now()))::date;
  v_rec_id       UUID;
  v_cnt          INT;
  v_blocked      BOOLEAN;
  v_role_val     TEXT;
  v_status_val   TEXT;
  v_req_admin    BOOLEAN;
  v_cols         TEXT[];
  v_latest_rev   INT;
  v_latest_st    TEXT;
  v_active_hist  INT;
  v_job_id       UUID;
  v_job_id_2     UUID;
  v_other_rec_id UUID;
  v_other_job_id UUID;
  v_cor_id_1     TEXT;
  v_cor_id_2     TEXT;
  v_exhaust_id   UUID;
  v_fence_1      BIGINT;
  v_fence_2      BIGINT;
  v_dest_rev     INT;
  v_ok           BOOLEAN;
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. Signup trigger defaults & safe requested_admin parsing
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role) VALUES
    (v_admin_id,   'qa-cred-admin@robotics.edu',
     '{"full_name":"QA Cred Admin","roll_number":"23EUC9001","branch":"CSE","academic_year":4,"requested_admin":true,"role":"admin","status":"active_admin"}'::jsonb,
     'authenticated', 'authenticated'),
    (v_member_id,  'qa-member@robotics.edu',
     '{"full_name":"QA Member","roll_number":"25/9002","branch":"CHEM","academic_year":2,"requested_admin":"not_a_boolean"}'::jsonb,
     'authenticated', 'authenticated'),
    (v_pending_id, 'qa-pending@robotics.edu',
     '{"full_name":"QA Pending","roll_number":"24MEB9003","branch":"MECH","academic_year":3,"requested_admin":"true"}'::jsonb,
     'authenticated', 'authenticated'),
    (v_deact_id,   'qa-deact@robotics.edu',
     '{"full_name":"QA Deactivated","roll_number":"24EEB9004","branch":"EE","academic_year":3}'::jsonb,
     'authenticated', 'authenticated'),
    (v_arch_id,    'qa-arch@robotics.edu',
     '{"full_name":"QA Archived","roll_number":"22EIT9005","branch":"IT","academic_year":4}'::jsonb,
     'authenticated', 'authenticated');

  -- Verify Credential Admin signup started as pending member
  SELECT role, status, requested_admin INTO v_role_val, v_status_val, v_req_admin
    FROM public.profiles WHERE id = v_admin_id;
  ASSERT v_role_val = 'member' AND v_status_val = 'pending' AND v_req_admin = true,
    'FAIL: signup must force role=member, status=pending while keeping eligible year-4 request';

  -- Malformed boolean must safely default to false without crashing signup
  SELECT requested_admin INTO v_req_admin FROM public.profiles WHERE id = v_member_id;
  ASSERT v_req_admin = false, 'FAIL: malformed requested_admin must safely evaluate to false';

  -- Confirm history auto-created on signup
  ASSERT (SELECT count(*) FROM public.membership_periods WHERE member_id = v_member_id AND ended_at IS NULL) = 1,
    'FAIL: initial membership_period must exist';
  ASSERT (SELECT count(*) FROM public.academic_year_history WHERE member_id = v_member_id AND ended_date IS NULL) = 1,
    'FAIL: initial academic_year_history must exist';

  -- --------------------------------------------------------------------------
  -- 2. Credential Admin bootstrap, email drift guard & Admin year eligibility
  -- --------------------------------------------------------------------------
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET is_credential_admin = true WHERE id = v_admin_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: setting is_credential_admin without bootstrap flag must fail';

  SET LOCAL app.allow_credential_admin_bootstrap = 'true';
  UPDATE public.profiles
     SET role = 'admin', status = 'active_admin', is_credential_admin = true, requested_admin = false
   WHERE id = v_admin_id;
  RESET app.allow_credential_admin_bootstrap;

  -- Activate/transition test accounts
  UPDATE public.profiles SET status = 'active_member' WHERE id = v_member_id;
  UPDATE public.profiles SET status = 'deactivated'   WHERE id = v_deact_id;
  UPDATE public.profiles SET status = 'archived'      WHERE id = v_arch_id;

  -- Non-Credential 2nd year cannot be promoted to Admin
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin', status = 'active_admin' WHERE id = v_member_id;
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: non-Credential 2nd year Admin promotion must fail';

  -- Credential Admin cannot be demoted/deactivated
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET status = 'deactivated', role = 'member' WHERE id = v_admin_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Credential Admin protection failed';

  -- Direct email edit blocked (prevents drift from auth.users)
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET email = 'spoofed@robotics.edu' WHERE id = v_member_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: direct profiles.email edit must fail';

  -- auth.users email update syncs profiles.email cleanly
  UPDATE auth.users SET email = 'qa-member-updated@robotics.edu' WHERE id = v_member_id;
  ASSERT (SELECT email FROM public.profiles WHERE id = v_member_id) = 'qa-member-updated@robotics.edu',
    'FAIL: auth.users email sync failed';

  -- --------------------------------------------------------------------------
  -- 3. Attendance config, insert rules, immutability & H2/H3/H4 tests
  -- --------------------------------------------------------------------------
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_config SET enabled = true WHERE id = 1;
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: enabling unverified attendance_config must fail';

  -- Future-date insert rejected by trigger (not CHECK)
  v_blocked := false;
  BEGIN
    INSERT INTO public.attendance_records (
      member_id, attendance_date, recorded_time_ist,
      original_method, original_status, final_status, created_by
    ) VALUES (
      v_member_id, v_today + 1, '10:00 AM', 'manual', 'P', 'P', v_admin_id
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: future attendance_date must be rejected by trigger';

  -- Insert valid record (revision = 1, last_synced_revision forced to 0 even if non-zero supplied)
  INSERT INTO public.attendance_records (
    member_id, attendance_date, recorded_time_ist,
    original_method, original_status, final_status, last_synced_revision, created_by
  ) VALUES (
    v_member_id, v_today, '12:56 PM', 'geofence', 'P', 'P', 1, v_member_id
  )
  RETURNING id INTO v_rec_id;

  ASSERT (SELECT last_synced_revision FROM public.attendance_records WHERE id = v_rec_id) = 0,
    'FAIL: initial INSERT must force last_synced_revision = 0';

  -- Duplicate rejected
  v_blocked := false;
  BEGIN
    INSERT INTO public.attendance_records (
      member_id, attendance_date, recorded_time_ist,
      original_method, original_status, final_status
    ) VALUES (
      v_member_id, v_today, '1:10 PM', 'manual', 'A', 'A'
    );
  EXCEPTION WHEN unique_violation THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: duplicate daily record must fail';

  -- created_by immutability
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records SET created_by = v_admin_id WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: created_by must be immutable';

  -- Non-admin override_by rejected
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_status = 'A', override_by = v_member_id, override_at = clock_timestamp()
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: non-admin override_by must be rejected';

  -- No-op correction rejected (status is already 'P')
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_status = 'P', override_by = v_admin_id, override_at = clock_timestamp()
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: no-op correction must be rejected';

  -- Metadata-only correction updates (note / by / at without status change) MUST be rejected
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_note = 'sneaky note change', override_by = v_admin_id, override_at = clock_timestamp()
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: metadata-only correction update (note/by/at) must be rejected';

  -- H2: TWO genuine corrections in the SAME transaction must create 2 corrections & 5 total outbox jobs
  UPDATE public.attendance_records
     SET override_status = 'A', override_by = v_admin_id, override_at = now(),
         override_note = 'First correction in tx'
   WHERE id = v_rec_id;

  UPDATE public.attendance_records
     SET override_status = 'L', override_by = v_admin_id, override_at = now(),
         override_note = 'Second correction in same tx'
   WHERE id = v_rec_id;

  -- Metadata-only update on ALREADY overridden record must also be rejected
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_note = 'edited after override'
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: note-only update on overridden record must be rejected';

  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_by = v_admin_id, override_at = clock_timestamp()
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: override_by/override_at-only update must be rejected';

  SELECT count(*) INTO v_cnt FROM public.attendance_corrections WHERE record_id = v_rec_id;
  ASSERT v_cnt = 2, format('FAIL: expected 2 corrections in same tx, got %s', v_cnt);

  SELECT count(*) INTO v_cnt FROM public.sheet_sync_outbox WHERE member_id = v_member_id;
  ASSERT v_cnt = 5, format('FAIL: expected 5 total outbox rows (1 insert + 2x2 override), got %s', v_cnt);

  -- Append-only checks
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_corrections SET note = 'x' WHERE record_id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: attendance_corrections UPDATE must be blocked';

  v_blocked := false;
  BEGIN
    DELETE FROM public.audit_log WHERE entity_id = v_rec_id::text;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: audit_log DELETE must be blocked';

  -- H3 & Fencing (Single-session check): Worker 1 claims first upsert for v_rec_id
  -- (before inserting v_other_rec_id so deterministic ordering selects v_rec_id rev 1)
  SELECT id, latest_record_revision, latest_attendance_row ->> 'status', fence_token
    INTO v_job_id, v_latest_rev, v_latest_st, v_fence_1
    FROM public.claim_sheet_sync_jobs('qa-worker-1', 1, 60)
   WHERE operation = 'upsert_attendance' AND entity_id = v_rec_id
   LIMIT 1;
  ASSERT v_job_id IS NOT NULL, 'FAIL: worker 1 must claim first upsert job for v_rec_id';
  ASSERT v_fence_1 IS NOT NULL AND v_fence_1 >= 1, 'FAIL: claimed job must receive monotonic fence_token';
  ASSERT v_latest_rev = 3 AND v_latest_st = 'L',
    format('FAIL: expected latest rev=3 status=L, got rev=%s status=%s', v_latest_rev, v_latest_st);

  -- Create a second unrelated attendance record to confirm unrelated records stay claimable in parallel
  INSERT INTO public.attendance_records (
    member_id, attendance_date, recorded_time_ist,
    original_method, original_status, final_status, created_by
  ) VALUES (
    v_member_id, v_today - 1, '11:00 AM', 'manual', 'P', 'P', v_admin_id
  )
  RETURNING id INTO v_other_rec_id;

  -- Worker 2 must NOT receive another upsert_attendance job for v_rec_id while job 1 holds unexpired lease,
  -- AND MUST still be able to claim the unrelated record (v_other_rec_id).
  SELECT id INTO v_job_id_2
    FROM public.claim_sheet_sync_jobs('qa-worker-2', 20, 60)
   WHERE operation = 'upsert_attendance' AND entity_id = v_rec_id
   LIMIT 1;
  ASSERT v_job_id_2 IS NULL, 'FAIL: worker 2 must not claim second upsert for same entity_id while lease is unexpired';

  SELECT id INTO v_other_job_id
    FROM public.sheet_sync_outbox
   WHERE operation = 'upsert_attendance' AND entity_id = v_other_rec_id AND locked_by = 'qa-worker-2'
   LIMIT 1;
  ASSERT v_other_job_id IS NOT NULL, 'FAIL: unrelated attendance upsert must remain claimable by worker 2';

  -- Wrong worker (even with matching fence_token) cannot complete claimed job
  SELECT public.complete_sheet_sync_job(v_job_id, 'other-worker', v_fence_1, true, NULL, v_latest_rev) INTO v_ok;
  ASSERT NOT v_ok, 'FAIL: wrong worker must not complete leased job';

  -- Wrong fence_token (even with matching worker_id) cannot complete claimed job
  SELECT public.complete_sheet_sync_job(v_job_id, 'qa-worker-1', v_fence_1 + 999, true, NULL, v_latest_rev) INTO v_ok;
  ASSERT NOT v_ok, 'FAIL: wrong fence_token must not complete leased job';

  -- Expired worker cannot complete job even with matching worker_id and fence_token
  UPDATE public.sheet_sync_outbox
     SET lock_expires_at = clock_timestamp() - INTERVAL '5 seconds'
   WHERE id = v_job_id;
  SELECT public.complete_sheet_sync_job(v_job_id, 'qa-worker-1', v_fence_1, true, NULL, v_latest_rev) INTO v_ok;
  ASSERT NOT v_ok, 'FAIL: expired worker must not complete job after lease expiry';

  -- Verify stable correction_id preserved across retries in append_correction payload
  SELECT payload ->> 'correction_id' INTO v_cor_id_1
    FROM public.sheet_sync_outbox
   WHERE operation = 'append_correction' AND member_id = v_member_id
   ORDER BY created_at ASC, id ASC
   LIMIT 1;
  ASSERT v_cor_id_1 IS NOT NULL, 'FAIL: append_correction must include stable correction_id';

  -- Reclaim expired job (< max_attempts) with the SAME worker_id ('qa-worker-1'):
  -- must assign a strictly higher fence_token so delayed completion with old token fails
  SELECT id, fence_token INTO v_job_id, v_fence_2
    FROM public.claim_sheet_sync_jobs('qa-worker-1', 5, 60)
   WHERE id = v_job_id
   LIMIT 1;
  ASSERT v_job_id IS NOT NULL, 'FAIL: expired lease below max_attempts must be reclaimable';
  ASSERT v_fence_2 > v_fence_1,
    format('FAIL: reclaimed job must get strictly higher fence_token (%s <= %s)', v_fence_2, v_fence_1);

  -- Stale completion from crashed instance sharing the SAME worker_id but old fence_token must fail
  SELECT public.complete_sheet_sync_job(v_job_id, 'qa-worker-1', v_fence_1, true, NULL, 2) INTO v_ok;
  ASSERT NOT v_ok, 'FAIL: stale fence_token must be rejected even when worker_id matches';

  -- Valid completion with current fence_token advances last_synced_revision monotonically
  -- without bumping attendance_records.revision
  SELECT public.complete_sheet_sync_job(v_job_id, 'qa-worker-1', v_fence_2, true, NULL, v_latest_rev) INTO v_ok;
  ASSERT v_ok, 'FAIL: valid worker with current fence_token and unexpired lease must complete job';
  ASSERT (SELECT status FROM public.sheet_sync_outbox WHERE id = v_job_id) = 'synced',
    'FAIL: completed job must transition to synced';
  ASSERT (SELECT last_synced_revision FROM public.attendance_records WHERE id = v_rec_id) = 3,
    'FAIL: valid completion must advance last_synced_revision to 3';
  ASSERT (SELECT revision FROM public.attendance_records WHERE id = v_rec_id) = 3,
    'FAIL: updating last_synced_revision must NOT bump attendance_records.revision';

  -- last_synced_revision cannot become negative, regress (2 < 3), exceed revision (4 > 3),
  -- or be modified in the same update as an attendance correction
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records SET last_synced_revision = -1 WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: negative last_synced_revision must be rejected';

  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records SET last_synced_revision = 2 WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: last_synced_revision regression must be rejected';

  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records SET last_synced_revision = 4 WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: last_synced_revision exceeding current revision must be rejected';

  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_status = 'A',
           override_by = v_admin_id,
           override_at = clock_timestamp(),
           last_synced_revision = 2
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: changing last_synced_revision alongside a correction must be rejected';

  -- Simulated destination-side CAS check (models column J record_revision check in Apps Script):
  -- If destination already holds rev 3, a delayed write carrying rev 2 MUST be skipped/rejected.
  SELECT last_synced_revision INTO v_dest_rev FROM public.attendance_records WHERE id = v_rec_id;
  ASSERT (2 < v_dest_rev), 'FAIL: delayed rev 2 must be detected as stale when destination holds rev 3';

  -- Verify stable correction_id remains unchanged after reclaim/retry
  SELECT payload ->> 'correction_id' INTO v_cor_id_2
    FROM public.sheet_sync_outbox
   WHERE operation = 'append_correction' AND member_id = v_member_id
   ORDER BY created_at ASC, id ASC
   LIMIT 1;
  ASSERT v_cor_id_2 = v_cor_id_1, 'FAIL: correction_id must remain stable across retries';

  -- After job 1 completes, worker 2 CAN claim the next upsert_attendance job for v_rec_id
  SELECT id INTO v_job_id_2
    FROM public.claim_sheet_sync_jobs('qa-worker-2', 5, 60)
   WHERE operation = 'upsert_attendance' AND entity_id = v_rec_id
   LIMIT 1;
  ASSERT v_job_id_2 IS NOT NULL AND v_job_id_2 <> v_job_id,
    'FAIL: next upsert job for v_rec_id must become claimable after prior job completes';

  -- Exhausted expired lease (attempt_count >= max_attempts) must move to dead_letter & clear lock
  INSERT INTO public.sheet_sync_outbox (
    entity_type, entity_id, record_revision, member_id, attendance_date,
    operation, payload, idempotency_key,
    status, attempt_count, max_attempts,
    fence_token, locked_by, locked_at, lock_expires_at, last_error
  ) VALUES (
    'attendance_record', v_other_rec_id, 1, v_member_id, v_today - 1,
    'upsert_attendance', '{}'::jsonb, 'qa-exhausted-lease-key',
    'processing', 8, 8,
    pg_catalog.nextval('public.sheet_sync_fence_seq'),
    'crashed-worker', clock_timestamp() - INTERVAL '10 minutes', clock_timestamp() - INTERVAL '5 minutes',
    'Sheets API 503 timeout'
  )
  RETURNING id INTO v_exhaust_id;

  PERFORM * FROM public.claim_sheet_sync_jobs('qa-reaper-worker', 5, 60);
  ASSERT (
    SELECT status = 'dead_letter'
       AND locked_by IS NULL
       AND locked_at IS NULL
       AND lock_expires_at IS NULL
       AND last_error = 'Sheets API 503 timeout'
      FROM public.sheet_sync_outbox
     WHERE id = v_exhaust_id
  ), 'FAIL: exhausted expired lease must move to dead_letter, clear lock, and preserve last_error';

  -- Verify get_club_directory() column contract (EXACTLY 5 fields, NO email/admin flags)
  SELECT array_agg(p.parameter_name::TEXT ORDER BY p.ordinal_position)
    INTO v_cols
    FROM information_schema.routines r
    JOIN information_schema.parameters p ON p.specific_name = r.specific_name
   WHERE r.routine_schema = 'public'
     AND r.routine_name = 'get_club_directory'
     AND p.parameter_mode = 'OUT';
  ASSERT v_cols = ARRAY['id', 'full_name', 'branch', 'academic_year', 'role'],
    format('FAIL: get_club_directory() columns mismatch: %s', v_cols);

  -- Historical daily summary respects tracking_start_date (before start -> 0 active)
  UPDATE public.attendance_config SET tracking_start_date = v_today WHERE id = 1;

  -- --------------------------------------------------------------------------
  -- 4. Authenticated Role Impersonation Tests (RLS + RPC boundaries)
  -- --------------------------------------------------------------------------
  -- 4a. Active MEMBER checks
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_member_id, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  -- Own profile visible; other members' profiles NOT visible directly
  ASSERT (SELECT count(*) FROM public.profiles) = 1,
    'FAIL: Active Member must only SELECT own profile directly';
  ASSERT (SELECT count(*) FROM public.attendance_records) = 0,
    'FAIL: Active Member must not read raw attendance_records';
  ASSERT (SELECT count(*) FROM public.attendance_config) = 0,
    'FAIL: Active Member must not read attendance_config';
  ASSERT (SELECT count(*) FROM public.audit_log) = 0,
    'FAIL: Active Member must not read audit_log';
  ASSERT (SELECT count(*) FROM public.sheet_sync_outbox) = 0,
    'FAIL: Active Member must not read sheet_sync_outbox';
  ASSERT (SELECT count(*) FROM public.attendance_corrections) = 0,
    'FAIL: Active Member must not read attendance_corrections';

  -- Directory RPC returns ONLY active_member + active_admin (here: 2 rows, excluding pending/deact/arch)
  ASSERT (SELECT count(*) FROM public.get_club_directory()) = 2,
    'FAIL: get_club_directory() must exclude pending, deactivated, and archived accounts';

  -- Member sees own status ('L') via get_my_attendance()
  ASSERT (SELECT status FROM public.get_my_attendance() WHERE id = v_rec_id) = 'L',
    'FAIL: Member must see own final status via get_my_attendance()';

  -- Member cannot escalate role directly
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin', status = 'active_admin' WHERE id = v_member_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Member direct UPDATE on profiles must be denied';

  -- Member cannot call Admin-only or internal/worker RPCs
  v_blocked := false;
  BEGIN
    PERFORM * FROM public.get_admin_daily_summary(v_today);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Member must not call get_admin_daily_summary()';

  v_blocked := false;
  BEGIN
    PERFORM public.apply_attendance_correction(v_rec_id, 'P', 'hack');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Member must not call apply_attendance_correction()';

  v_blocked := false;
  BEGIN
    PERFORM * FROM public.claim_sheet_sync_jobs('evil-worker', 5, 60);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Member must not execute claim_sheet_sync_jobs()';

  v_blocked := false;
  BEGIN
    PERFORM public.is_attendance_window_closed_ist();
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Member must not execute is_attendance_window_closed_ist()';

  RESET ROLE;

  -- 4b. PENDING / DEACTIVATED / ARCHIVED users lose active access
  FOR v_status_val IN SELECT unnest(ARRAY[v_pending_id::TEXT, v_deact_id::TEXT, v_arch_id::TEXT]) LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_status_val, 'role', 'authenticated')::TEXT, true);
    SET LOCAL ROLE authenticated;

    v_blocked := false;
    BEGIN
      PERFORM * FROM public.get_club_directory();
    EXCEPTION WHEN OTHERS THEN
      v_blocked := true;
    END;
    ASSERT v_blocked, 'FAIL: inactive user must not access get_club_directory()';

    v_blocked := false;
    BEGIN
      PERFORM * FROM public.get_my_attendance();
    EXCEPTION WHEN OTHERS THEN
      v_blocked := true;
    END;
    ASSERT v_blocked, 'FAIL: inactive user must not access get_my_attendance()';

    -- Notification preferences denied for inactive users
    ASSERT (SELECT count(*) FROM public.notification_preferences) = 0,
      'FAIL: inactive user must not read notification_preferences';

    RESET ROLE;
  END LOOP;

  -- 4c. Active ADMIN checks
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  ASSERT (SELECT count(*) FROM public.profiles) = 5,
    'FAIL: Active Admin must read all 5 profiles';
  ASSERT (SELECT total_active_members FROM public.get_admin_daily_summary(v_today - 1)) = 0,
    'FAIL: date before tracking_start_date must return 0 eligible members';
  SELECT total_active_members INTO v_active_hist FROM public.get_admin_daily_summary(v_today);
  ASSERT v_active_hist = 2,
    format('FAIL: expected 2 active members today, got %s', v_active_hist);

  -- Admin RPC correction derives actor from auth.uid() & succeeds
  PERFORM public.apply_attendance_correction(v_rec_id, 'P', 'Verified present via Admin RPC');
  ASSERT (SELECT final_status FROM public.attendance_records WHERE id = v_rec_id) = 'P',
    'FAIL: Admin RPC correction must update final_status';
  ASSERT (SELECT override_by FROM public.attendance_records WHERE id = v_rec_id) = v_admin_id,
    'FAIL: Admin RPC correction must record auth.uid() as override_by';

  RESET ROLE;

  RAISE NOTICE 'PASS: Main Phase 1 PostgreSQL + RLS impersonation checks succeeded; running long-tx clock_timestamp() regression...';
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Long-transaction correction timestamp regression test
--    Transaction start time (now()) stays fixed at BEGIN while wall-clock
--    advances > 1 minute across 3 x 22s statements (avoids 60s statement_timeout).
-- ----------------------------------------------------------------------------
SELECT pg_catalog.pg_sleep(22);
SELECT pg_catalog.pg_sleep(22);
SELECT pg_catalog.pg_sleep(22);

DO $$
DECLARE
  v_admin_id  UUID := '11111111-1111-4111-8111-111111111111';
  v_member_id UUID := '22222222-2222-4222-8222-222222222222';
  v_rec_id    UUID;
  v_blocked   BOOLEAN;
BEGIN
  ASSERT pg_catalog.clock_timestamp() > pg_catalog.now() + INTERVAL '1 minute',
    'FAIL: expected clock_timestamp() to exceed transaction now() by > 1 minute';

  SELECT id INTO v_rec_id
    FROM public.attendance_records
   WHERE member_id = v_member_id
   ORDER BY attendance_date DESC
   LIMIT 1;
  ASSERT v_rec_id IS NOT NULL, 'FAIL: expected attendance record for long-tx regression';

  -- Impersonate Active Admin and apply a valid correction via RPC.
  -- Must NOT be rejected even though now() is > 1 minute older than clock_timestamp().
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  PERFORM public.apply_attendance_correction(v_rec_id, 'A', 'Long-transaction valid correction');
  ASSERT (SELECT final_status FROM public.attendance_records WHERE id = v_rec_id) = 'A',
    'FAIL: valid correction in transaction started > 1 minute earlier must succeed';

  RESET ROLE;

  -- Confirm genuinely future override_at (> clock_timestamp() + 1 minute) is still rejected
  v_blocked := false;
  BEGIN
    UPDATE public.attendance_records
       SET override_status = 'L',
           override_by     = v_admin_id,
           override_at     = pg_catalog.clock_timestamp() + INTERVAL '2 minutes',
           override_note   = 'Should fail future check'
     WHERE id = v_rec_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: truly future correction timestamp (> clock_timestamp() + 1m) must still be rejected';

  RAISE NOTICE 'PASS: All Phase 1 patched PostgreSQL + RLS + long-tx clock_timestamp() tests succeeded (rolled back cleanly).';
END;
$$;

ROLLBACK;
