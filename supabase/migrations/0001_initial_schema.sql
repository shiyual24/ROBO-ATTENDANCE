-- ============================================================================
-- ROBO-ATTENDANCE — Migration 0001: Initial Database Schema (Patched)
-- ============================================================================
-- Architecture:
--   - PostgreSQL (Supabase) is the single source of truth.
--   - Google Sheets is a reporting destination fed by sheet_sync_outbox.
--   - Historical attendance and audit records are never cascade-deleted.
--   - No club coordinates, radius, attendance hours, or tracking dates are
--     invented here; attendance_config starts unconfigured and disabled.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name           TEXT NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  email               TEXT NOT NULL,
  roll_number         TEXT NOT NULL,
  branch              TEXT NOT NULL CHECK (branch IN (
                        'CSE', 'IT', 'EIC', 'ECE', 'EE', 'CHEM',
                        'PCHEM', 'PETRO', 'CIVIL', 'MECH', 'AERO/P&I', 'OTHERS'
                      )),
  academic_year       SMALLINT NOT NULL CHECK (academic_year BETWEEN 1 AND 4),
  role                TEXT NOT NULL DEFAULT 'member'
                        CHECK (role IN ('member', 'admin')),
  status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN (
                          'pending', 'active_member', 'active_admin',
                          'deactivated', 'archived'
                        )),
  requested_admin     BOOLEAN NOT NULL DEFAULT false,
  is_credential_admin BOOLEAN NOT NULL DEFAULT false,
  joined_date         DATE NOT NULL DEFAULT ((timezone('Asia/Kolkata', now()))::date),
  approved_by         UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at         TIMESTAMPTZ,
  status_changed_by   UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status_changed_at   TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Only 3rd and 4th year students may request Admin access
  CONSTRAINT profiles_admin_request_year_chk
    CHECK (NOT requested_admin OR academic_year IN (3, 4)),

  -- Non-Credential Admins must be in academic year 3 or 4
  CONSTRAINT profiles_admin_year_eligibility_chk
    CHECK (role <> 'admin' OR is_credential_admin OR academic_year IN (3, 4)),

  -- Consistency between role and account status
  CONSTRAINT profiles_role_status_chk
    CHECK (
      (status = 'active_admin' AND role = 'admin')
      OR (status = 'active_member' AND role = 'member')
      OR (status = 'pending' AND role = 'member')
      OR (status IN ('deactivated', 'archived'))
    ),

  -- Credential Admin must always remain an active Admin
  CONSTRAINT profiles_credential_admin_active_chk
    CHECK (NOT is_credential_admin OR (role = 'admin' AND status = 'active_admin')),

  -- Email & roll number format hygiene
  CONSTRAINT profiles_email_lower_chk
    CHECK (email = lower(btrim(email)) AND email LIKE '%@%'),
  CONSTRAINT profiles_roll_upper_chk
    CHECK (
      roll_number = upper(btrim(roll_number))
      AND (
        roll_number ~ '^\d{2}[A-Z][A-Z0-9/-]{2,17}$'
        OR roll_number ~ '^\d{2}/\d{2,6}$'
      )
    )
);

-- At most one preconfigured Credential Admin at the database level
CREATE UNIQUE INDEX IF NOT EXISTS profiles_single_credential_admin_uidx
  ON public.profiles (is_credential_admin)
  WHERE is_credential_admin = true;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_uidx
  ON public.profiles (lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS profiles_roll_number_uidx
  ON public.profiles (upper(roll_number));

CREATE INDEX IF NOT EXISTS profiles_status_idx
  ON public.profiles (status);

CREATE INDEX IF NOT EXISTS profiles_branch_year_idx
  ON public.profiles (branch, academic_year);

-- ----------------------------------------------------------------------------
-- 2. membership_periods (preserves every active/deactivated/archived span)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.membership_periods (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status      TEXT NOT NULL CHECK (status IN (
                'pending', 'active_member', 'active_admin',
                'deactivated', 'archived'
              )),
  role        TEXT NOT NULL CHECK (role IN ('member', 'admin')),
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at    TIMESTAMPTZ,
  changed_by  UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT membership_periods_span_chk
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- At most one open membership period per member
CREATE UNIQUE INDEX IF NOT EXISTS membership_periods_open_uidx
  ON public.membership_periods (member_id)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS membership_periods_member_idx
  ON public.membership_periods (member_id, started_at DESC);

CREATE INDEX IF NOT EXISTS membership_periods_active_span_idx
  ON public.membership_periods (status, started_at, ended_at)
  WHERE status IN ('active_member', 'active_admin');

-- ----------------------------------------------------------------------------
-- 3. academic_rollover_actions (tracks batch academic-year promotions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academic_rollover_actions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_session  TEXT NOT NULL UNIQUE, -- e.g. "2026-27"
  executed_by       UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  promoted_count    INTEGER NOT NULL DEFAULT 0 CHECK (promoted_count >= 0),
  archived_count    INTEGER NOT NULL DEFAULT 0 CHECK (archived_count >= 0),
  notes             TEXT,
  executed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. academic_year_history (preserves year-by-year progression per member)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academic_year_history (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  academic_year       SMALLINT NOT NULL CHECK (academic_year BETWEEN 1 AND 4),
  branch              TEXT NOT NULL CHECK (branch IN (
                        'CSE', 'IT', 'EIC', 'ECE', 'EE', 'CHEM',
                        'PCHEM', 'PETRO', 'CIVIL', 'MECH', 'AERO/P&I', 'OTHERS'
                      )),
  started_date        DATE NOT NULL DEFAULT ((timezone('Asia/Kolkata', now()))::date),
  ended_date          DATE,
  rollover_action_id  UUID REFERENCES public.academic_rollover_actions(id) ON DELETE RESTRICT,
  recorded_by         UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT academic_year_history_span_chk
    CHECK (ended_date IS NULL OR ended_date >= started_date)
);

-- At most one active (current) academic year row per member
CREATE UNIQUE INDEX IF NOT EXISTS academic_year_history_current_uidx
  ON public.academic_year_history (member_id)
  WHERE ended_date IS NULL;

CREATE INDEX IF NOT EXISTS academic_year_history_member_idx
  ON public.academic_year_history (member_id, started_date DESC);

-- ----------------------------------------------------------------------------
-- 5. attendance_config (single-row club settings — NO invented defaults)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_config (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  location_name         TEXT NOT NULL DEFAULT 'UNCONFIGURED',
  latitude              DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude             DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  radius_meters         INTEGER CHECK (radius_meters IS NULL OR radius_meters BETWEEN 10 AND 5000),
  open_time             TIME,
  close_time            TIME,
  timezone              TEXT NOT NULL DEFAULT 'Asia/Kolkata'
                          CHECK (timezone = 'Asia/Kolkata'),
  tracking_start_date   DATE,
  enabled               BOOLEAN NOT NULL DEFAULT false,
  coordinates_verified  BOOLEAN NOT NULL DEFAULT false,
  updated_by            UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT attendance_config_hours_chk
    CHECK (
      (open_time IS NULL AND close_time IS NULL)
      OR (open_time IS NOT NULL AND close_time IS NOT NULL AND close_time > open_time)
    ),

  -- Cannot enable attendance until real values are entered and verified
  CONSTRAINT attendance_config_enabled_requires_verified_chk
    CHECK (
      NOT enabled
      OR (
        latitude IS NOT NULL
        AND longitude IS NOT NULL
        AND radius_meters IS NOT NULL
        AND open_time IS NOT NULL
        AND close_time IS NOT NULL
        AND tracking_start_date IS NOT NULL
        AND coordinates_verified = true
      )
    )
);

-- Seed single unconfigured disabled row (zero invented coordinates/radius/hours/dates)
INSERT INTO public.attendance_config (id, location_name, enabled, coordinates_verified)
VALUES (1, 'UNCONFIGURED — supply verified club location before enabling', false, false)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. attendance_records (one final record per member per IST calendar date)
--    NOTE: Future-date rejection is enforced in BEFORE INSERT trigger
--          (public.protect_attendance_insert) rather than a non-immutable CHECK.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attendance_date   DATE NOT NULL,
  recorded_time_ist TEXT NOT NULL, -- e.g. "12:56 PM" (Asia/Kolkata)
  original_method   TEXT NOT NULL CHECK (original_method IN ('geofence', 'manual')),
  original_status   TEXT NOT NULL CHECK (original_status IN ('P', 'A', 'L')),
  override_status   TEXT CHECK (override_status IS NULL OR override_status IN ('P', 'A', 'L')),
  override_by       UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  override_at       TIMESTAMPTZ,
  override_note     TEXT,
  final_status          TEXT NOT NULL CHECK (final_status IN ('P', 'A', 'L')),
  revision              INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_synced_revision  INTEGER NOT NULL DEFAULT 0 CHECK (last_synced_revision >= 0),
  created_by            UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Strictly one attendance record per member per IST date
  CONSTRAINT attendance_records_member_date_uniq
    UNIQUE (member_id, attendance_date),

  -- Synced revision can never exceed the authoritative record revision
  CONSTRAINT attendance_records_synced_rev_chk
    CHECK (last_synced_revision <= revision),

  -- final_status always matches override_status if present, else original_status
  CONSTRAINT attendance_records_final_status_chk
    CHECK (final_status = COALESCE(override_status, original_status)),

  -- Override metadata must be complete when override_status is set
  CONSTRAINT attendance_records_override_meta_chk
    CHECK (
      (override_status IS NULL AND override_by IS NULL AND override_at IS NULL)
      OR (override_status IS NOT NULL AND override_by IS NOT NULL AND override_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS attendance_records_date_idx
  ON public.attendance_records (attendance_date DESC);

CREATE INDEX IF NOT EXISTS attendance_records_member_date_idx
  ON public.attendance_records (member_id, attendance_date DESC);

-- ----------------------------------------------------------------------------
-- 7. attendance_corrections (strictly append-only correction history)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id              UUID NOT NULL REFERENCES public.attendance_records(id) ON DELETE RESTRICT,
  member_id              UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attendance_date        DATE NOT NULL,
  original_method        TEXT NOT NULL CHECK (original_method IN ('geofence', 'manual')),
  original_status        TEXT NOT NULL CHECK (original_status IN ('P', 'A', 'L')),
  previous_final_status  TEXT NOT NULL CHECK (previous_final_status IN ('P', 'A', 'L')),
  override_status        TEXT NOT NULL CHECK (override_status IN ('P', 'A', 'L')),
  record_revision        INTEGER NOT NULL CHECK (record_revision >= 2),
  modified_by            UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  modified_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  note                   TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT attendance_corrections_no_noop_chk
    CHECK (override_status <> previous_final_status)
);

CREATE INDEX IF NOT EXISTS attendance_corrections_record_idx
  ON public.attendance_corrections (record_id, modified_at DESC);

CREATE INDEX IF NOT EXISTS attendance_corrections_member_date_idx
  ON public.attendance_corrections (member_id, attendance_date DESC);

-- ----------------------------------------------------------------------------
-- 8. audit_log (strictly append-only security & administrative audit log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type  TEXT NOT NULL CHECK (char_length(btrim(event_type)) >= 3),
  entity_type TEXT NOT NULL CHECK (char_length(btrim(entity_type)) >= 2),
  entity_id   TEXT NOT NULL,
  actor_id    UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_entity_idx
  ON public.audit_log (entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_created_idx
  ON public.audit_log (created_at DESC);

-- Monotonic fencing sequence assigned on every outbox job claim
CREATE SEQUENCE IF NOT EXISTS public.sheet_sync_fence_seq
  AS BIGINT
  START WITH 1
  INCREMENT BY 1;

-- ----------------------------------------------------------------------------
-- 9. sheet_sync_outbox (durable queue for Google Mother Spreadsheet sync)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sheet_sync_outbox (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type      TEXT NOT NULL CHECK (entity_type IN ('attendance_record', 'attendance_correction')),
  entity_id        UUID NOT NULL,
  record_revision  INTEGER NOT NULL DEFAULT 1 CHECK (record_revision >= 1),
  member_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attendance_date  DATE NOT NULL,
  operation        TEXT NOT NULL CHECK (operation IN ('upsert_attendance', 'append_correction')),
  payload          JSONB NOT NULL,
  idempotency_key  TEXT NOT NULL UNIQUE,
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'processing', 'synced', 'failed', 'dead_letter')),
  attempt_count    INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts     INTEGER NOT NULL DEFAULT 8 CHECK (max_attempts >= 1),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  fence_token      BIGINT,
  locked_by        TEXT,
  locked_at        TIMESTAMPTZ,
  lock_expires_at  TIMESTAMPTZ,
  last_error       TEXT,
  synced_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT sheet_sync_outbox_lock_chk
    CHECK (
      (status <> 'processing')
      OR (
        fence_token IS NOT NULL
        AND locked_by IS NOT NULL
        AND locked_at IS NOT NULL
        AND lock_expires_at IS NOT NULL
      )
    )
);

CREATE INDEX IF NOT EXISTS sheet_sync_outbox_claimable_idx
  ON public.sheet_sync_outbox (status, next_attempt_at ASC)
  WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS sheet_sync_outbox_stale_lock_idx
  ON public.sheet_sync_outbox (lock_expires_at ASC)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS sheet_sync_outbox_member_date_idx
  ON public.sheet_sync_outbox (member_id, attendance_date DESC);

-- ----------------------------------------------------------------------------
-- 10. notification_preferences (required by existing SettingsPage.tsx toggles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id               UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  attendance_reminders  BOOLEAN NOT NULL DEFAULT true,
  admin_approval_alerts BOOLEAN NOT NULL DEFAULT true,
  account_updates       BOOLEAN NOT NULL DEFAULT true,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
