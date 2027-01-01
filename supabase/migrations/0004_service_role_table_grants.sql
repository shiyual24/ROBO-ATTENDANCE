-- ============================================================================
-- ROBO-ATTENDANCE — Migration 0004: Explicit service_role Table Grants (PG 17)
-- ============================================================================
-- Caught during live DEV inspection on PostgreSQL 17.12:
--   supabase default ACL granted service_role only MAINTAIN, REFERENCES,
--   TRIGGER, TRUNCATE (not SELECT/INSERT/UPDATE) on public tables.
--   Edge Functions need least-privilege server-side table access below.
--   Zero DELETE grants on historical/audit tables; zero anon grants.
-- ============================================================================

GRANT SELECT, UPDATE ON TABLE public.profiles TO service_role;

GRANT SELECT ON TABLE
  public.membership_periods,
  public.academic_year_history,
  public.academic_rollover_actions,
  public.attendance_corrections,
  public.audit_log,
  public.sheet_sync_outbox
TO service_role;

GRANT SELECT, UPDATE ON TABLE public.attendance_config TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.attendance_records TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.notification_preferences TO service_role;
