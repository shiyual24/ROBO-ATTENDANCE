-- ============================================================================
-- ROBO-ATTENDANCE — Migration 0002: Functions & Triggers (Patched)
-- ============================================================================
-- Security standards:
--   - All functions declare explicit fixed search_path = ''.
--   - All schema objects are explicitly schema-qualified.
--   - Trigger/internal functions have explicit EXECUTE revokes.
--   - Outbox keys use attendance_corrections.id (never now() / override_at).
--   - Corrections validate Active Admin actor identity & reject no-ops.
--   - Worker claim RPC uses FOR UPDATE SKIP LOCKED + stale-lock recovery and
--     returns latest authoritative attendance_records state to prevent stale
--     retries from overwriting newer statuses.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: IST current date & attendance closing-time check (internal helper)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_date_ist()
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date;
$$;

-- Internal/Admin helper: safely returns false if config row or close_time absent
CREATE OR REPLACE FUNCTION public.is_attendance_window_closed_ist()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN c.close_time IS NULL THEN false
        ELSE (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::time >= c.close_time
      END
      FROM public.attendance_config c
      WHERE c.id = 1
    ),
    false
  );
$$;

-- ----------------------------------------------------------------------------
-- Helper: Role & status predicates for RLS policies
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.status IN ('active_member', 'active_admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
      AND p.status = 'active_admin'
  );
$$;

-- ----------------------------------------------------------------------------
-- Helper: Generic updated_at timestamp trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_attendance_config_updated_at ON public.attendance_config;
CREATE TRIGGER trg_attendance_config_updated_at
  BEFORE UPDATE ON public.attendance_config
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_attendance_records_updated_at ON public.attendance_records;
CREATE TRIGGER trg_attendance_records_updated_at
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_sheet_sync_outbox_updated_at ON public.sheet_sync_outbox;
CREATE TRIGGER trg_sheet_sync_outbox_updated_at
  BEFORE UPDATE ON public.sheet_sync_outbox
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_notification_prefs_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_prefs_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Signup trigger: auth.users -> public.profiles
-- ALWAYS forces role='member', status='pending', is_credential_admin=false.
-- Parses requested_admin safely without unhandled boolean cast errors.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name       TEXT;
  v_email           TEXT;
  v_roll_number     TEXT;
  v_branch          TEXT;
  v_academic_year   SMALLINT;
  v_req_raw         TEXT;
  v_requested_admin BOOLEAN;
BEGIN
  v_email := pg_catalog.lower(pg_catalog.btrim(COALESCE(NEW.email, '')));
  v_full_name := pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''));
  v_roll_number := pg_catalog.upper(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'roll_number', '')));
  v_branch := pg_catalog.upper(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'branch', '')));

  IF (NEW.raw_user_meta_data ->> 'academic_year') ~ '^[1-4]$' THEN
    v_academic_year := (NEW.raw_user_meta_data ->> 'academic_year')::SMALLINT;
  ELSE
    RAISE EXCEPTION 'Invalid academic_year metadata; expected integer 1..4.';
  END IF;

  -- Safe boolean parsing: malformed strings evaluate to false instead of crashing signup
  v_req_raw := pg_catalog.lower(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'requested_admin', '')));
  v_requested_admin := (v_req_raw IN ('true', 't', '1')) AND (v_academic_year IN (3, 4));

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    roll_number,
    branch,
    academic_year,
    role,
    status,
    requested_admin,
    is_credential_admin,
    joined_date
  ) VALUES (
    NEW.id,
    v_full_name,
    v_email,
    v_roll_number,
    v_branch,
    v_academic_year,
    'member',   -- Never self-assigned Admin
    'pending',  -- Every new account starts Pending until Admin approval
    v_requested_admin,
    false,      -- Credential Admin is bootstrapped manually only
    (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date
  );

  INSERT INTO public.notification_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Keep profiles.email synchronized with auth.users.email (prevents email drift)
CREATE OR REPLACE FUNCTION public.sync_profile_email_from_auth()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
    PERFORM pg_catalog.set_config('app.allow_auth_email_sync', 'true', true);
    UPDATE public.profiles
       SET email = pg_catalog.lower(pg_catalog.btrim(NEW.email))
     WHERE id = NEW.id;
    PERFORM pg_catalog.set_config('app.allow_auth_email_sync', 'false', true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_email_updated ON auth.users;
CREATE TRIGGER trg_on_auth_user_email_updated
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_email_from_auth();

-- ----------------------------------------------------------------------------
-- Profile security & Credential Admin protection trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profiles_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Immutable identity attributes
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'profiles.id cannot be changed.';
  END IF;

  IF NEW.joined_date IS DISTINCT FROM OLD.joined_date THEN
    RAISE EXCEPTION 'profiles.joined_date cannot be changed.';
  END IF;

  IF NEW.roll_number IS DISTINCT FROM OLD.roll_number THEN
    RAISE EXCEPTION 'profiles.roll_number cannot be changed directly.';
  END IF;

  -- Prevent direct email drift from auth.users
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    IF COALESCE(pg_catalog.current_setting('app.allow_auth_email_sync', true), '') <> 'true' THEN
      RAISE EXCEPTION 'profiles.email must stay synchronized with auth.users and cannot be edited directly.';
    END IF;
  END IF;

  -- Prevent tampering with Credential Admin privileges
  IF OLD.is_credential_admin THEN
    IF NOT NEW.is_credential_admin OR NEW.role <> 'admin' OR NEW.status <> 'active_admin' THEN
      RAISE EXCEPTION 'The Credential Admin account cannot be demoted, deactivated, or archived.';
    END IF;
  END IF;

  IF NEW.is_credential_admin AND NOT OLD.is_credential_admin THEN
    IF COALESCE(pg_catalog.current_setting('app.allow_credential_admin_bootstrap', true), '') <> 'true' THEN
      RAISE EXCEPTION 'Credential Admin flag can only be set through manual bootstrap (SET LOCAL app.allow_credential_admin_bootstrap = ''true'').';
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.role IS DISTINCT FROM OLD.role THEN
    NEW.status_changed_at := pg_catalog.now();
    NEW.status_changed_by := COALESCE(auth.uid(), NEW.status_changed_by);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_integrity ON public.profiles;
CREATE TRIGGER trg_profiles_protect_integrity
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profiles_integrity();

CREATE OR REPLACE FUNCTION public.prevent_profile_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Profiles cannot be permanently deleted. Deactivate or archive the account instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_delete ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_delete();

-- ----------------------------------------------------------------------------
-- History triggers: membership_periods & academic_year_history + audit_log
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.track_profile_insert_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.membership_periods (member_id, status, role, started_at, changed_by, reason)
  VALUES (NEW.id, NEW.status, NEW.role, pg_catalog.now(), auth.uid(), 'Initial registration');

  INSERT INTO public.academic_year_history (
    member_id, academic_year, branch, started_date, recorded_by
  ) VALUES (
    NEW.id, NEW.academic_year, NEW.branch, NEW.joined_date, auth.uid()
  );

  INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
  VALUES (
    'profile_created',
    'profile',
    NEW.id::text,
    auth.uid(),
    pg_catalog.jsonb_build_object(
      'role', NEW.role,
      'status', NEW.status,
      'academic_year', NEW.academic_year,
      'branch', NEW.branch,
      'requested_admin', NEW.requested_admin
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_insert_history ON public.profiles;
CREATE TRIGGER trg_profiles_insert_history
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.track_profile_insert_history();

CREATE OR REPLACE FUNCTION public.track_profile_update_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.role IS DISTINCT FROM OLD.role THEN
    UPDATE public.membership_periods
       SET ended_at = pg_catalog.now()
     WHERE member_id = NEW.id AND ended_at IS NULL;

    INSERT INTO public.membership_periods (member_id, status, role, started_at, changed_by)
    VALUES (NEW.id, NEW.status, NEW.role, pg_catalog.now(), COALESCE(NEW.status_changed_by, auth.uid()));

    INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
    VALUES (
      'profile_status_or_role_changed',
      'profile',
      NEW.id::text,
      COALESCE(NEW.status_changed_by, auth.uid()),
      pg_catalog.jsonb_build_object(
        'old_role', OLD.role,
        'new_role', NEW.role,
        'old_status', OLD.status,
        'new_status', NEW.status
      )
    );
  END IF;

  IF NEW.academic_year IS DISTINCT FROM OLD.academic_year OR NEW.branch IS DISTINCT FROM OLD.branch THEN
    UPDATE public.academic_year_history
       SET ended_date = GREATEST(started_date, v_today)
     WHERE member_id = NEW.id AND ended_date IS NULL;

    INSERT INTO public.academic_year_history (
      member_id, academic_year, branch, started_date, recorded_by
    ) VALUES (
      NEW.id, NEW.academic_year, NEW.branch, v_today, auth.uid()
    );

    INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
    VALUES (
      'academic_year_or_branch_changed',
      'profile',
      NEW.id::text,
      auth.uid(),
      pg_catalog.jsonb_build_object(
        'old_year', OLD.academic_year,
        'new_year', NEW.academic_year,
        'old_branch', OLD.branch,
        'new_branch', NEW.branch
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_update_history ON public.profiles;
CREATE TRIGGER trg_profiles_update_history
  AFTER UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.track_profile_update_history();

-- ----------------------------------------------------------------------------
-- Attendance records insert guard (moved future-date check out of CHECK)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_attendance_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date;
BEGIN
  IF NEW.attendance_date > v_today THEN
    RAISE EXCEPTION 'Future attendance dates are not allowed (received %, today IST %).',
      NEW.attendance_date, v_today;
  END IF;

  IF NEW.override_status IS NOT NULL THEN
    RAISE EXCEPTION 'Initial attendance records cannot be created with an override_status.';
  END IF;

  NEW.final_status := NEW.original_status;
  NEW.revision := 1;
  NEW.last_synced_revision := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_protect_insert ON public.attendance_records;
CREATE TRIGGER trg_attendance_protect_insert
  BEFORE INSERT ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.protect_attendance_insert();

-- ----------------------------------------------------------------------------
-- Attendance records immutability + H4 Active Admin actor verification
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_attendance_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_is_admin BOOLEAN;
BEGIN
  -- Immutable identity & original submission fields (including created_by)
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'attendance_records.id is immutable.';
  END IF;
  IF NEW.member_id IS DISTINCT FROM OLD.member_id THEN
    RAISE EXCEPTION 'attendance_records.member_id is immutable.';
  END IF;
  IF NEW.attendance_date IS DISTINCT FROM OLD.attendance_date THEN
    RAISE EXCEPTION 'attendance_records.attendance_date is immutable.';
  END IF;
  IF NEW.recorded_time_ist IS DISTINCT FROM OLD.recorded_time_ist THEN
    RAISE EXCEPTION 'attendance_records.recorded_time_ist is immutable.';
  END IF;
  IF NEW.original_method IS DISTINCT FROM OLD.original_method THEN
    RAISE EXCEPTION 'attendance_records.original_method is immutable.';
  END IF;
  IF NEW.original_status IS DISTINCT FROM OLD.original_status THEN
    RAISE EXCEPTION 'attendance_records.original_status is immutable.';
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'attendance_records.created_by is immutable.';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'attendance_records.created_at is immutable.';
  END IF;

  -- Unconditional last_synced_revision invariants (cannot go negative, regress,
  -- exceed current revision on bookkeeping updates, or ride along with corrections)
  IF NEW.last_synced_revision < 0 THEN
    RAISE EXCEPTION 'attendance_records.last_synced_revision cannot be negative (%).',
      NEW.last_synced_revision;
  END IF;
  IF NEW.last_synced_revision < OLD.last_synced_revision THEN
    RAISE EXCEPTION 'attendance_records.last_synced_revision cannot regress (% < %).',
      NEW.last_synced_revision, OLD.last_synced_revision;
  END IF;
  IF NEW.last_synced_revision IS DISTINCT FROM OLD.last_synced_revision
     AND NEW.override_status IS DISTINCT FROM OLD.override_status THEN
    RAISE EXCEPTION 'attendance_records.last_synced_revision cannot be modified in the same update as an attendance correction.';
  END IF;

  -- Allow monotonic sync bookkeeping updates (last_synced_revision) without
  -- bumping record revision or firing correction validation
  IF NEW.last_synced_revision IS DISTINCT FROM OLD.last_synced_revision
     AND NEW.override_status IS NOT DISTINCT FROM OLD.override_status
     AND NEW.override_by IS NOT DISTINCT FROM OLD.override_by
     AND NEW.override_at IS NOT DISTINCT FROM OLD.override_at
     AND NEW.override_note IS NOT DISTINCT FROM OLD.override_note THEN
    IF NEW.last_synced_revision > OLD.revision THEN
      RAISE EXCEPTION 'attendance_records.last_synced_revision cannot exceed current revision (% > %).',
        NEW.last_synced_revision, OLD.revision;
    END IF;
    NEW.final_status := OLD.final_status;
    NEW.revision := OLD.revision;
    RETURN NEW;
  END IF;

  IF OLD.override_status IS NOT NULL AND NEW.override_status IS NULL THEN
    RAISE EXCEPTION 'An existing Admin override cannot be erased.';
  END IF;

  -- Reject metadata-only updates to override fields without an actual status change
  IF (
    NEW.override_note IS DISTINCT FROM OLD.override_note
    OR NEW.override_by IS DISTINCT FROM OLD.override_by
    OR NEW.override_at IS DISTINCT FROM OLD.override_at
  ) AND NEW.override_status IS NOT DISTINCT FROM OLD.override_status THEN
    RAISE EXCEPTION 'Metadata-only correction updates are not allowed; override_status must change.';
  END IF;

  -- Check if this update is applying/changing an attendance correction
  IF NEW.override_status IS DISTINCT FROM OLD.override_status THEN

    -- Reject no-op corrections where requested status equals current final status
    IF NEW.override_status = OLD.final_status THEN
      RAISE EXCEPTION 'No-op correction rejected: requested status (%) already equals current final status.',
        NEW.override_status;
    END IF;

    -- Derive actor from authenticated JWT when available; never trust arbitrary UUIDs
    IF auth.uid() IS NOT NULL THEN
      v_actor_id := auth.uid();
      NEW.override_by := v_actor_id;
    ELSE
      -- Trusted service_role Edge Function / SQL Editor must supply a verified Active Admin ID
      v_actor_id := NEW.override_by;
    END IF;

    IF v_actor_id IS NULL THEN
      RAISE EXCEPTION 'Correction actor (override_by) is required.';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_actor_id
        AND p.role = 'admin'
        AND p.status = 'active_admin'
    ) INTO v_is_admin;

    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'Only an Active Admin can create attendance corrections.';
    END IF;

    IF NEW.override_at IS NULL THEN
      NEW.override_at := pg_catalog.clock_timestamp();
    END IF;

    -- Reject future correction timestamps using clock_timestamp() (matches
    -- apply_attendance_correction(), so long-running transactions are safe)
    IF NEW.override_at > pg_catalog.clock_timestamp() + INTERVAL '1 minute' THEN
      RAISE EXCEPTION 'Correction timestamp cannot be in the future.';
    END IF;

    IF OLD.override_at IS NOT NULL AND NEW.override_at < OLD.override_at THEN
      RAISE EXCEPTION 'Correction timestamp cannot precede the latest correction (%).',
        OLD.override_at;
    END IF;
  END IF;

  NEW.final_status := COALESCE(NEW.override_status, NEW.original_status);
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_protect_immutability ON public.attendance_records;
CREATE TRIGGER trg_attendance_protect_immutability
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.protect_attendance_immutability();

CREATE OR REPLACE FUNCTION public.prevent_attendance_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Attendance records cannot be permanently deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_prevent_delete ON public.attendance_records;
CREATE TRIGGER trg_attendance_prevent_delete
  BEFORE DELETE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.prevent_attendance_delete();

-- ----------------------------------------------------------------------------
-- H2 & H3: Outbox enqueue using attendance_corrections.id (zero timestamp collision)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_attendance_after_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile        RECORD;
  v_modifier_name  TEXT;
  v_year_label     TEXT;
  v_sheet_method   TEXT;
  v_sheet_date     TEXT;
  v_payload        JSONB;
  v_prev_final     TEXT;
  v_correction_id  UUID;
BEGIN
  SELECT full_name, roll_number, branch, academic_year
    INTO v_profile
    FROM public.profiles
   WHERE id = NEW.member_id;

  v_year_label := CASE v_profile.academic_year
    WHEN 1 THEN '1st'
    WHEN 2 THEN '2nd'
    WHEN 3 THEN '3rd'
    WHEN 4 THEN '4th'
    ELSE ''
  END;

  -- Preserve original method label matching Mother Sheet schema ("geofence" | "manually")
  v_sheet_method := CASE NEW.original_method
    WHEN 'geofence' THEN 'geofence'
    ELSE 'manually'
  END;

  v_sheet_date := pg_catalog.to_char(NEW.attendance_date, 'DD/MM/YY');

  v_payload := pg_catalog.jsonb_build_object(
    'member_id', NEW.member_id,
    'record_id', NEW.id,
    'revision', NEW.revision,
    'name', v_profile.full_name,
    'roll', v_profile.roll_number,
    'branch', v_profile.branch,
    'year', v_year_label,
    'date', v_sheet_date,
    'time', NEW.recorded_time_ist,
    'method', v_sheet_method,
    'status', NEW.final_status
  );

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.sheet_sync_outbox (
      entity_type, entity_id, record_revision, member_id, attendance_date,
      operation, payload, idempotency_key
    ) VALUES (
      'attendance_record', NEW.id, NEW.revision, NEW.member_id, NEW.attendance_date,
      'upsert_attendance', v_payload, 'att:' || NEW.id::text || ':rev:1'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
    VALUES (
      'attendance_recorded',
      'attendance_record',
      NEW.id::text,
      COALESCE(NEW.created_by, auth.uid()),
      pg_catalog.jsonb_build_object(
        'member_id', NEW.member_id,
        'date', NEW.attendance_date,
        'method', NEW.original_method,
        'status', NEW.original_status,
        'revision', NEW.revision
      )
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.override_status IS DISTINCT FROM OLD.override_status THEN
    v_prev_final := OLD.final_status;

    SELECT full_name INTO v_modifier_name
      FROM public.profiles
     WHERE id = NEW.override_by;

    -- Insert append-only correction record and use its unique UUID for idempotency keys
    INSERT INTO public.attendance_corrections (
      record_id, member_id, attendance_date,
      original_method, original_status,
      previous_final_status, override_status,
      record_revision, modified_by, modified_at, note
    ) VALUES (
      NEW.id, NEW.member_id, NEW.attendance_date,
      NEW.original_method, NEW.original_status,
      v_prev_final, NEW.override_status,
      NEW.revision, NEW.override_by, NEW.override_at, NEW.override_note
    )
    RETURNING id INTO v_correction_id;

    -- Enqueue Mother Sheet main tab update keyed on correction UUID (never now()/override_at)
    INSERT INTO public.sheet_sync_outbox (
      entity_type, entity_id, record_revision, member_id, attendance_date,
      operation, payload, idempotency_key
    ) VALUES (
      'attendance_record', NEW.id, NEW.revision, NEW.member_id, NEW.attendance_date,
      'upsert_attendance', v_payload,
      'att:' || NEW.id::text || ':cor:' || v_correction_id::text
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    -- Enqueue Correction Log tab append keyed on stable correction UUID.
    -- Future Sheets sync worker MUST store correction_id in the Correction Log tab
    -- and verify it does not already exist before inserting, ensuring retries never duplicate rows.
    INSERT INTO public.sheet_sync_outbox (
      entity_type, entity_id, record_revision, member_id, attendance_date,
      operation, payload, idempotency_key
    ) VALUES (
      'attendance_correction', v_correction_id, NEW.revision, NEW.member_id, NEW.attendance_date,
      'append_correction',
      pg_catalog.jsonb_build_object(
        'correction_id', v_correction_id,
        'record_id', NEW.id,
        'revision', NEW.revision,
        'member_id', NEW.member_id,
        'name', v_profile.full_name,
        'roll', v_profile.roll_number,
        'date', v_sheet_date,
        'original_method', v_sheet_method,
        'original_status', NEW.original_status,
        'previous_final_status', v_prev_final,
        'override_status', NEW.override_status,
        'modified_by', NEW.override_by,
        'modified_by_name', COALESCE(v_modifier_name, ''),
        'modified_at', NEW.override_at,
        'note', NEW.override_note
      ),
      'cor:' || v_correction_id::text
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
    VALUES (
      'attendance_corrected',
      'attendance_record',
      NEW.id::text,
      NEW.override_by,
      pg_catalog.jsonb_build_object(
        'correction_id', v_correction_id,
        'member_id', NEW.member_id,
        'date', NEW.attendance_date,
        'original_method', NEW.original_method,
        'original_status', NEW.original_status,
        'previous_final_status', v_prev_final,
        'override_status', NEW.override_status,
        'revision', NEW.revision
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_after_write ON public.attendance_records;
CREATE TRIGGER trg_attendance_after_write
  AFTER INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.handle_attendance_after_write();

-- ----------------------------------------------------------------------------
-- Append-only enforcement for attendance_corrections and audit_log
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only; % is not permitted.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_corrections_append_only ON public.attendance_corrections;
CREATE TRIGGER trg_attendance_corrections_append_only
  BEFORE UPDATE OR DELETE ON public.attendance_corrections
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON public.audit_log;
CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

-- ----------------------------------------------------------------------------
-- Audit attendance_config changes
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_attendance_config_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_log (event_type, entity_type, entity_id, actor_id, metadata)
  VALUES (
    'attendance_config_updated',
    'attendance_config',
    NEW.id::text,
    COALESCE(auth.uid(), NEW.updated_by),
    pg_catalog.jsonb_build_object(
      'location_name', NEW.location_name,
      'radius_meters', NEW.radius_meters,
      'open_time', NEW.open_time,
      'close_time', NEW.close_time,
      'enabled', NEW.enabled,
      'coordinates_verified', NEW.coordinates_verified,
      'tracking_start_date', NEW.tracking_start_date
    )
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_config_audit ON public.attendance_config;
CREATE TRIGGER trg_attendance_config_audit
  AFTER UPDATE ON public.attendance_config
  FOR EACH ROW EXECUTE FUNCTION public.audit_attendance_config_change();

-- ----------------------------------------------------------------------------
-- H3 & Fencing: Atomic outbox job claim & completion RPCs (service_role ONLY)
--   - Reaps expired processing jobs at max_attempts into dead_letter.
--   - Assigns a strictly monotonic fence_token per claim (blocks stale completions
--     even if a crashed worker restarts with the same worker_id).
--   - Uses FOR UPDATE SKIP LOCKED + per-entity pg_try_advisory_xact_lock so
--     unrelated attendance records stay parallel.
--   - IMPORTANT LIMITATION: Google Sheets REST API lacks native CAS/ETag
--     conditional updates. ALL Mother Sheet attendance writes MUST go solely
--     through ONE bound Google Apps Script Web App holding
--     LockService.getScriptLock() around read/compare/write (comparing and
--     storing record_revision in column J, rejecting incoming < existing, and
--     deduplicating Correction Log rows by correction_id). Do NOT allow any
--     other worker or direct Sheets API integration to bypass this write path.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.claim_sheet_sync_jobs(TEXT, INTEGER, INTEGER);
CREATE OR REPLACE FUNCTION public.claim_sheet_sync_jobs(
  p_worker_id     TEXT,
  p_limit         INTEGER DEFAULT 25,
  p_lease_seconds INTEGER DEFAULT 120
)
RETURNS TABLE (
  id                       UUID,
  entity_type              TEXT,
  entity_id                UUID,
  record_revision          INTEGER,
  operation                TEXT,
  payload                  JSONB,
  latest_attendance_row    JSONB,
  latest_record_revision   INTEGER,
  idempotency_key          TEXT,
  attempt_count            INTEGER,
  fence_token              BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now              TIMESTAMPTZ := pg_catalog.clock_timestamp();
  v_lease_secs       INTEGER := GREATEST(30, LEAST(p_lease_seconds, 900));
  v_exp              TIMESTAMPTZ := v_now + pg_catalog.make_interval(secs => v_lease_secs);
  v_max_claim        INTEGER := GREATEST(1, LEAST(p_limit, 100));
  v_claimed_count    INTEGER := 0;
  v_claimed_entities UUID[] := ARRAY[]::UUID[];
  v_job              RECORD;
  v_claimed_row      public.sheet_sync_outbox;
BEGIN
  IF p_worker_id IS NULL OR pg_catalog.btrim(p_worker_id) = '' THEN
    RAISE EXCEPTION 'p_worker_id is required.';
  END IF;

  -- Step 1: Move expired processing leases that exhausted max_attempts to dead_letter
  UPDATE public.sheet_sync_outbox o
     SET status          = 'dead_letter',
         locked_by       = NULL,
         locked_at       = NULL,
         lock_expires_at = NULL,
         last_error      = COALESCE(
           NULLIF(pg_catalog.btrim(o.last_error), ''),
           'Lease expired after reaching max_attempts (' || o.max_attempts::TEXT || ').'
         )
   WHERE o.status = 'processing'
     AND o.lock_expires_at IS NOT NULL
     AND o.lock_expires_at <= v_now
     AND o.attempt_count >= o.max_attempts;

  -- Step 2: Scan eligible candidate IDs WITHOUT holding row locks during
  --         PL/pgSQL cursor prefetch (a cursor FOR ... FOR UPDATE prefetches
  --         ~10 rows and would unnecessarily lock unrelated records when
  --         p_limit is small). Lock strictly ONE candidate row at a time via
  --         FOR UPDATE SKIP LOCKED inside the loop body.
  FOR v_job IN
    SELECT o.id, o.entity_id, o.operation
      FROM public.sheet_sync_outbox o
     WHERE (
       (o.status IN ('pending', 'failed') AND o.next_attempt_at <= v_now)
       OR (o.status = 'processing' AND o.lock_expires_at IS NOT NULL AND o.lock_expires_at <= v_now)
     )
       AND o.attempt_count < o.max_attempts
     ORDER BY o.created_at ASC, o.record_revision ASC, o.id ASC
  LOOP
    EXIT WHEN v_claimed_count >= v_max_claim;

    IF v_job.operation = 'upsert_attendance' THEN
      -- Do not claim two upsert_attendance jobs for the same entity_id in one batch
      IF v_job.entity_id = ANY(v_claimed_entities) THEN
        CONTINUE;
      END IF;

      -- Non-blocking per-record xact lock serializes concurrent claimers for this entity_id only
      IF NOT pg_catalog.pg_try_advisory_xact_lock(
        pg_catalog.hashtextextended('upsert_attendance:' || v_job.entity_id::TEXT, 0)
      ) THEN
        CONTINUE;
      END IF;

      -- Prevent claiming if another unexpired processing upsert exists for same attendance record
      IF EXISTS (
        SELECT 1
          FROM public.sheet_sync_outbox active_o
         WHERE active_o.operation = 'upsert_attendance'
           AND active_o.entity_id = v_job.entity_id
           AND active_o.id <> v_job.id
           AND active_o.status = 'processing'
           AND active_o.lock_expires_at IS NOT NULL
           AND active_o.lock_expires_at > v_now
      ) THEN
        CONTINUE;
      END IF;
    END IF;

    -- Lock and re-verify eligibility strictly for this single row
    UPDATE public.sheet_sync_outbox o
       SET status          = 'processing',
           fence_token     = pg_catalog.nextval('public.sheet_sync_fence_seq'),
           locked_by       = p_worker_id,
           locked_at       = v_now,
           lock_expires_at = v_exp,
           attempt_count   = o.attempt_count + 1
     WHERE o.id = (
       SELECT lock_o.id
         FROM public.sheet_sync_outbox lock_o
        WHERE lock_o.id = v_job.id
          AND (
            (lock_o.status IN ('pending', 'failed') AND lock_o.next_attempt_at <= v_now)
            OR (lock_o.status = 'processing' AND lock_o.lock_expires_at IS NOT NULL AND lock_o.lock_expires_at <= v_now)
          )
          AND lock_o.attempt_count < lock_o.max_attempts
        FOR UPDATE SKIP LOCKED
     )
    RETURNING o.* INTO v_claimed_row;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF v_job.operation = 'upsert_attendance' THEN
      v_claimed_entities := pg_catalog.array_append(v_claimed_entities, v_job.entity_id);
    END IF;

    v_claimed_count := v_claimed_count + 1;

    id              := v_claimed_row.id;
    entity_type     := v_claimed_row.entity_type;
    entity_id       := v_claimed_row.entity_id;
    record_revision := v_claimed_row.record_revision;
    operation       := v_claimed_row.operation;
    payload         := v_claimed_row.payload;
    idempotency_key := v_claimed_row.idempotency_key;
    attempt_count   := v_claimed_row.attempt_count;
    fence_token     := v_claimed_row.fence_token;

    IF v_claimed_row.operation = 'upsert_attendance' THEN
      SELECT
        pg_catalog.jsonb_build_object(
          'member_id', ar.member_id,
          'record_id', ar.id,
          'revision', ar.revision,
          'name', p.full_name,
          'roll', p.roll_number,
          'branch', p.branch,
          'year', CASE p.academic_year WHEN 1 THEN '1st' WHEN 2 THEN '2nd' WHEN 3 THEN '3rd' WHEN 4 THEN '4th' ELSE '' END,
          'date', pg_catalog.to_char(ar.attendance_date, 'DD/MM/YY'),
          'time', ar.recorded_time_ist,
          'method', CASE ar.original_method WHEN 'geofence' THEN 'geofence' ELSE 'manually' END,
          'status', ar.final_status
        ),
        ar.revision
      INTO latest_attendance_row, latest_record_revision
      FROM public.attendance_records ar
      JOIN public.profiles p ON p.id = ar.member_id
      WHERE ar.id = v_claimed_row.entity_id;
    ELSE
      latest_attendance_row  := NULL;
      latest_record_revision := NULL;
    END IF;

    RETURN NEXT;
  END LOOP;
END;
$$;

DROP FUNCTION IF EXISTS public.complete_sheet_sync_job(UUID, TEXT, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.complete_sheet_sync_job(
  p_job_id          UUID,
  p_worker_id       TEXT,
  p_fence_token     BIGINT,
  p_success         BOOLEAN,
  p_error           TEXT DEFAULT NULL,
  p_synced_revision INTEGER DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now       TIMESTAMPTZ := pg_catalog.clock_timestamp();
  v_job       public.sheet_sync_outbox;
BEGIN
  IF p_worker_id IS NULL OR pg_catalog.btrim(p_worker_id) = '' OR p_fence_token IS NULL THEN
    RETURN false;
  END IF;

  IF p_success THEN
    UPDATE public.sheet_sync_outbox
       SET status          = 'synced',
           synced_at       = v_now,
           locked_by       = NULL,
           locked_at       = NULL,
           lock_expires_at = NULL,
           last_error      = NULL
     WHERE id = p_job_id
       AND status = 'processing'
       AND locked_by = p_worker_id
       AND fence_token = p_fence_token
       AND lock_expires_at IS NOT NULL
       AND lock_expires_at > v_now
    RETURNING * INTO v_job;

    IF NOT FOUND THEN
      RETURN false;
    END IF;

    -- Advance monotonic last_synced_revision on the authoritative record (never regresses
    -- and never exceeds current record revision)
    IF v_job.operation = 'upsert_attendance' AND p_synced_revision IS NOT NULL THEN
      UPDATE public.attendance_records
         SET last_synced_revision = GREATEST(last_synced_revision, p_synced_revision)
       WHERE id = v_job.entity_id
         AND p_synced_revision >= last_synced_revision
         AND p_synced_revision <= revision;
    END IF;

    RETURN true;
  ELSE
    UPDATE public.sheet_sync_outbox
       SET status          = CASE WHEN attempt_count >= max_attempts THEN 'dead_letter' ELSE 'failed' END,
           next_attempt_at = v_now + pg_catalog.make_interval(
                               secs => LEAST(
                                 3600,
                                 (pg_catalog.power(2::DOUBLE PRECISION, LEAST(attempt_count, 10)::DOUBLE PRECISION) * 15)::INTEGER
                               )
                             ),
           locked_by       = NULL,
           locked_at       = NULL,
           lock_expires_at = NULL,
           last_error      = p_error
     WHERE id = p_job_id
       AND status = 'processing'
       AND locked_by = p_worker_id
       AND fence_token = p_fence_token
       AND lock_expires_at IS NOT NULL
       AND lock_expires_at > v_now
    RETURNING * INTO v_job;

    RETURN FOUND;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Explicit EXECUTE lockdown on internal, trigger, and worker functions
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.handle_new_auth_user()            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_profile_email_from_auth()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profiles_integrity()      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_profile_delete()          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_profile_insert_history()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_profile_update_history()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at()                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_attendance_insert()       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_attendance_immutability() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_attendance_delete()       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_attendance_after_write()   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_append_only_mutation()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_attendance_config_change()  FROM PUBLIC, anon, authenticated;

-- Internal closing-time helper: NOT callable directly by clients
REVOKE ALL ON FUNCTION public.is_attendance_window_closed_ist() FROM PUBLIC, anon, authenticated;

-- Worker RPCs: trusted service_role ONLY
REVOKE ALL ON SEQUENCE public.sheet_sync_fence_seq                                        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_sheet_sync_jobs(TEXT, INTEGER, INTEGER)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_sheet_sync_job(UUID, TEXT, BIGINT, BOOLEAN, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_sheet_sync_jobs(TEXT, INTEGER, INTEGER)            TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_sheet_sync_job(UUID, TEXT, BIGINT, BOOLEAN, TEXT, INTEGER) TO service_role;

-- Safe RLS predicates & IST helper
REVOKE ALL ON FUNCTION public.current_date_ist()  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user()    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_admin()   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_date_ist() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user()   TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_admin()  TO authenticated;
