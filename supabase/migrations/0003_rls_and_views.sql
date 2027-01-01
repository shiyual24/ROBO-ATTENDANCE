-- ============================================================================
-- ROBO-ATTENDANCE — Migration 0003: RLS Policies & Privacy-Safe RPCs (Patched)
-- ============================================================================
-- Key security guarantees:
--   1. RLS enabled on EVERY table in public schema; zero anon access.
--   2. H1: Direct SELECT on profiles restricted to own row OR Active Admin.
--      Active Members read the directory strictly via get_club_directory()
--      (returns ONLY id, full_name, branch, academic_year, role; excludes
--      email, Credential Admin flag, approval/audit fields, and inactive rows).
--   3. Members CANNOT read attendance_records or original_method — they read
--      strictly via public.get_my_attendance().
--   4. H4: public.apply_attendance_correction() derives actor from auth.uid(),
--      requires Active Admin, rejects no-ops, and preserves append-only logs.
--   5. Historical daily summaries determine eligible members from
--      membership_periods active on the target date, respecting joined_date
--      and tracking_start_date, while keeping Sundays/holidays included.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Enable RLS on every exposed table
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_periods        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_history     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_rollover_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_config         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheet_sync_outbox         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences  ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Least-privilege table grants
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.profiles,
  public.membership_periods,
  public.academic_year_history,
  public.academic_rollover_actions,
  public.attendance_config,
  public.attendance_records,
  public.attendance_corrections,
  public.audit_log,
  public.sheet_sync_outbox,
  public.notification_preferences
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.profiles                  TO authenticated;
GRANT SELECT ON TABLE public.membership_periods        TO authenticated;
GRANT SELECT ON TABLE public.academic_year_history     TO authenticated;
GRANT SELECT ON TABLE public.academic_rollover_actions TO authenticated;
GRANT SELECT ON TABLE public.attendance_config         TO authenticated;
GRANT SELECT ON TABLE public.attendance_records        TO authenticated;
GRANT SELECT ON TABLE public.attendance_corrections    TO authenticated;
GRANT SELECT ON TABLE public.audit_log                 TO authenticated;
GRANT SELECT ON TABLE public.sheet_sync_outbox         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notification_preferences TO authenticated;

-- ----------------------------------------------------------------------------
-- 1. profiles policies (H1: strictly own row OR Active Admin)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS profiles_select_active_directory ON public.profiles;
DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin
  ON public.profiles FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 2. membership_periods policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS membership_periods_select_admin ON public.membership_periods;
CREATE POLICY membership_periods_select_admin
  ON public.membership_periods FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS membership_periods_select_own ON public.membership_periods;
CREATE POLICY membership_periods_select_own
  ON public.membership_periods FOR SELECT
  TO authenticated
  USING (member_id = auth.uid() AND public.is_active_user());

-- ----------------------------------------------------------------------------
-- 3. academic_year_history policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS academic_year_history_select_admin ON public.academic_year_history;
CREATE POLICY academic_year_history_select_admin
  ON public.academic_year_history FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS academic_year_history_select_own ON public.academic_year_history;
CREATE POLICY academic_year_history_select_own
  ON public.academic_year_history FOR SELECT
  TO authenticated
  USING (member_id = auth.uid() AND public.is_active_user());

-- ----------------------------------------------------------------------------
-- 4. academic_rollover_actions policies (Admin read-only)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rollover_actions_select_admin ON public.academic_rollover_actions;
CREATE POLICY rollover_actions_select_admin
  ON public.academic_rollover_actions FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 5. attendance_config policies (Admin read-only)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS attendance_config_select_admin ON public.attendance_config;
CREATE POLICY attendance_config_select_admin
  ON public.attendance_config FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 6. attendance_records policies (STRICT: Admin-only direct table access)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS attendance_records_select_admin ON public.attendance_records;
CREATE POLICY attendance_records_select_admin
  ON public.attendance_records FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 7. attendance_corrections policies (Admin read-only; append-only)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS attendance_corrections_select_admin ON public.attendance_corrections;
CREATE POLICY attendance_corrections_select_admin
  ON public.attendance_corrections FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 8. audit_log policies (Admin read-only; append-only)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_log_select_admin ON public.audit_log;
CREATE POLICY audit_log_select_admin
  ON public.audit_log FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 9. sheet_sync_outbox policies (Admin monitoring read-only)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS sheet_sync_outbox_select_admin ON public.sheet_sync_outbox;
CREATE POLICY sheet_sync_outbox_select_admin
  ON public.sheet_sync_outbox FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 10. notification_preferences policies (Active user owns own row)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS notification_prefs_select_own ON public.notification_preferences;
CREATE POLICY notification_prefs_select_own
  ON public.notification_preferences FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS notification_prefs_insert_own ON public.notification_preferences;
CREATE POLICY notification_prefs_insert_own
  ON public.notification_preferences FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS notification_prefs_update_own ON public.notification_preferences;
CREATE POLICY notification_prefs_update_own
  ON public.notification_preferences FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user())
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

-- ----------------------------------------------------------------------------
-- H1: Privacy-safe Club Directory RPC (Active Members & Active Admins ONLY)
-- Returns strictly: id, full_name, branch, academic_year, role.
-- Excludes email, Credential Admin status, requested_admin, audit metadata,
-- and Pending / Deactivated / Archived accounts.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_club_directory()
RETURNS TABLE (
  id             UUID,
  full_name      TEXT,
  branch         TEXT,
  academic_year  SMALLINT,
  role           TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active membership required to view club directory.';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.full_name,
    p.branch,
    p.academic_year,
    p.role
  FROM public.profiles p
  WHERE p.status IN ('active_member', 'active_admin')
  ORDER BY p.full_name ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- Member-safe RPC: Personal attendance WITHOUT method or admin internals
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_attendance(
  p_from_date DATE DEFAULT NULL,
  p_to_date   DATE DEFAULT NULL
)
RETURNS TABLE (
  id                UUID,
  attendance_date   DATE,
  recorded_time_ist TEXT,
  status            TEXT,
  updated_at        TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active membership required to view attendance.';
  END IF;

  RETURN QUERY
  SELECT
    ar.id,
    ar.attendance_date,
    ar.recorded_time_ist,
    ar.final_status AS status,
    ar.updated_at
  FROM public.attendance_records ar
  WHERE ar.member_id = auth.uid()
    AND ar.attendance_date <= v_today
    AND (p_from_date IS NULL OR ar.attendance_date >= p_from_date)
    AND (p_to_date IS NULL OR ar.attendance_date <= LEAST(p_to_date, v_today))
  ORDER BY ar.attendance_date DESC;
END;
$$;

-- ----------------------------------------------------------------------------
-- Member-safe attendance window status (NO latitude, longitude, or radius)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_attendance_availability()
RETURNS TABLE (
  location_name        TEXT,
  open_time            TIME,
  close_time           TIME,
  enabled              BOOLEAN,
  is_open_now          BOOLEAN,
  tracking_start_date  DATE,
  today_ist            DATE
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now_ist  TIMESTAMP := pg_catalog.timezone('Asia/Kolkata', pg_catalog.now());
  v_today    DATE := v_now_ist::date;
  v_time_ist TIME := v_now_ist::time;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active membership required.';
  END IF;

  RETURN QUERY
  SELECT
    c.location_name,
    c.open_time,
    c.close_time,
    c.enabled,
    (
      c.enabled
      AND c.open_time IS NOT NULL
      AND c.close_time IS NOT NULL
      AND v_time_ist >= c.open_time
      AND v_time_ist < c.close_time
    ) AS is_open_now,
    c.tracking_start_date,
    v_today AS today_ist
  FROM public.attendance_config c
  WHERE c.id = 1;
END;
$$;

-- ----------------------------------------------------------------------------
-- H4: Admin-only attendance correction RPC (actor derived from auth.uid())
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_attendance_correction(
  p_record_id  UUID,
  p_new_status TEXT,
  p_note       TEXT DEFAULT NULL
)
RETURNS public.attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_existing public.attendance_records;
  v_updated  public.attendance_records;
  v_now      TIMESTAMPTZ;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an Active Admin can apply attendance corrections.';
  END IF;

  IF p_new_status NOT IN ('P', 'A', 'L') THEN
    RAISE EXCEPTION 'Invalid attendance status: %. Expected P, A, or L.', p_new_status;
  END IF;

  SELECT * INTO v_existing
    FROM public.attendance_records
   WHERE id = p_record_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record % not found.', p_record_id;
  END IF;

  IF v_existing.final_status = p_new_status THEN
    RAISE EXCEPTION 'No-op correction rejected: status is already %.', p_new_status;
  END IF;

  v_now := GREATEST(pg_catalog.clock_timestamp(), COALESCE(v_existing.override_at, pg_catalog.clock_timestamp()));

  UPDATE public.attendance_records
     SET override_status = p_new_status,
         override_by     = v_actor_id,
         override_at     = v_now,
         override_note   = NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '')
   WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- Admin-only daily summary using historical membership_periods & tracking start
-- Keeps calendar-day rule (Sundays/holidays included); rejects future dates.
-- Unrecorded eligible members count as absent ONLY after close_time IST.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_daily_summary(
  p_date DATE DEFAULT NULL
)
RETURNS TABLE (
  summary_date           DATE,
  total_active_members   INTEGER,
  present_count          INTEGER,
  explicit_absent_count  INTEGER,
  leave_count            INTEGER,
  unrecorded_count       INTEGER,
  absent_for_display     INTEGER,
  window_closed          BOOLEAN,
  daily_percentage       NUMERIC(5,1)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today          DATE := (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date;
  v_target_date    DATE := COALESCE(p_date, v_today);
  v_tracking_start DATE;
  v_window_closed  BOOLEAN;
  v_active         INTEGER := 0;
  v_present        INTEGER := 0;
  v_absent         INTEGER := 0;
  v_leave          INTEGER := 0;
  v_unrecorded     INTEGER := 0;
  v_absent_display INTEGER := 0;
  v_eligible       INTEGER := 0;
  v_pct            NUMERIC(5,1) := 0;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Admin permission required.';
  END IF;

  IF v_target_date > v_today THEN
    RAISE EXCEPTION 'Future dates are not permitted in attendance summaries.';
  END IF;

  SELECT c.tracking_start_date
    INTO v_tracking_start
    FROM public.attendance_config c
   WHERE c.id = 1;

  IF v_target_date < v_today THEN
    v_window_closed := true;
  ELSE
    v_window_closed := public.is_attendance_window_closed_ist();
  END IF;

  -- Do not fabricate absences before tracking_start_date when configured
  IF v_tracking_start IS NOT NULL AND v_target_date < v_tracking_start THEN
    RETURN QUERY SELECT
      v_target_date, 0, 0, 0, 0, 0, 0, v_window_closed, 0::NUMERIC(5,1);
    RETURN;
  END IF;

  -- Eligible members active on v_target_date (via membership_periods) with joined_date <= v_target_date
  WITH eligible AS (
    SELECT DISTINCT mp.member_id
    FROM public.membership_periods mp
    JOIN public.profiles p ON p.id = mp.member_id
    WHERE mp.status IN ('active_member', 'active_admin')
      AND p.joined_date <= v_target_date
      AND (pg_catalog.timezone('Asia/Kolkata', mp.started_at))::date <= v_target_date
      AND (
        mp.ended_at IS NULL
        OR (pg_catalog.timezone('Asia/Kolkata', mp.ended_at))::date > v_target_date
      )
  )
  SELECT
    (SELECT pg_catalog.count(*)::INTEGER FROM eligible),
    (SELECT pg_catalog.count(*) FILTER (WHERE ar.final_status = 'P')::INTEGER
       FROM public.attendance_records ar JOIN eligible e ON e.member_id = ar.member_id
      WHERE ar.attendance_date = v_target_date),
    (SELECT pg_catalog.count(*) FILTER (WHERE ar.final_status = 'A')::INTEGER
       FROM public.attendance_records ar JOIN eligible e ON e.member_id = ar.member_id
      WHERE ar.attendance_date = v_target_date),
    (SELECT pg_catalog.count(*) FILTER (WHERE ar.final_status = 'L')::INTEGER
       FROM public.attendance_records ar JOIN eligible e ON e.member_id = ar.member_id
      WHERE ar.attendance_date = v_target_date)
    INTO v_active, v_present, v_absent, v_leave;

  v_unrecorded := GREATEST(0, v_active - v_present - v_absent - v_leave);
  v_absent_display := CASE
    WHEN v_window_closed THEN v_absent + v_unrecorded
    ELSE v_absent
  END;

  v_eligible := GREATEST(0, v_active - v_leave);
  v_pct := CASE
    WHEN v_eligible = 0 THEN 0
    ELSE LEAST(100, pg_catalog.round((v_present::NUMERIC / v_eligible::NUMERIC) * 100, 1))
  END;

  RETURN QUERY SELECT
    v_target_date,
    v_active,
    v_present,
    v_absent,
    v_leave,
    v_unrecorded,
    v_absent_display,
    v_window_closed,
    v_pct;
END;
$$;

-- Strict EXECUTE grants on client-callable RPCs
REVOKE ALL ON FUNCTION public.get_club_directory()                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_attendance(DATE, DATE)           FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_attendance_availability()           FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_attendance_correction(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_admin_daily_summary(DATE)           FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_club_directory()                    TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_attendance(DATE, DATE)           TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_availability()           TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_attendance_correction(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_daily_summary(DATE)           TO authenticated;
