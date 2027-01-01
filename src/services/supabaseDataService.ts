import type {
  AcademicYear,
  AccountStatus,
  AppRole,
  AttendanceConfig,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  Branch,
  CorrectionLogEntry,
  MemberAccount,
  NotificationPreferences,
} from '../types/models.ts';
import { isSupabaseConfigured, supabase } from './supabaseClient.ts';

interface DbProfileRow {
  id: string;
  full_name: string;
  email: string;
  roll_number: string;
  branch: string;
  academic_year: number;
  role: AppRole;
  status: AccountStatus;
  requested_admin: boolean;
  is_credential_admin: boolean;
  joined_date: string;
  status_changed_at?: string | null;
  status_changed_by?: string | null;
}

interface DbDirectoryRow {
  id: string;
  full_name: string;
  branch: string;
  academic_year: number;
  role: AppRole;
}

interface DbAttendanceRow {
  id: string;
  member_id: string;
  attendance_date: string;
  recorded_time_ist: string;
  original_method: AttendanceMethod;
  original_status: AttendanceStatus;
  override_status: AttendanceStatus | null;
  override_by: string | null;
  override_at: string | null;
  override_note: string | null;
  final_status: AttendanceStatus;
  created_at: string;
}

interface DbMemberAttendanceRow {
  id: string;
  attendance_date: string;
  recorded_time_ist: string;
  status: AttendanceStatus;
  updated_at: string;
}

interface DbCorrectionRow {
  id: string;
  record_id: string;
  member_id: string;
  attendance_date: string;
  original_method: AttendanceMethod;
  original_status: AttendanceStatus;
  previous_final_status: AttendanceStatus;
  override_status: AttendanceStatus;
  modified_by: string;
  modified_at: string;
  note: string | null;
}

interface DbConfigRow {
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number | null;
  open_time: string | null;
  close_time: string | null;
  tracking_start_date: string | null;
  enabled: boolean;
  coordinates_verified: boolean;
  updated_at?: string | null;
  updated_by?: string | null;
}

export function mapProfileRow(row: DbProfileRow): MemberAccount {
  return {
    id: row.id,
    name: row.full_name,
    email: row.email,
    rollNumber: row.roll_number,
    branch: row.branch as Branch,
    academicYear: row.academic_year as AcademicYear,
    role: row.role,
    status: row.status,
    requestedAdmin: row.requested_admin,
    isCredentialAdmin: row.is_credential_admin,
    joinedDate: row.joined_date,
    statusChangedAt: row.status_changed_at ?? undefined,
    statusChangedBy: row.status_changed_by ?? undefined,
  };
}

export function mapDirectoryRow(row: DbDirectoryRow): MemberAccount {
  return {
    id: row.id,
    name: row.full_name,
    email: '',
    rollNumber: '—',
    branch: row.branch as Branch,
    academicYear: row.academic_year as AcademicYear,
    role: row.role,
    status: row.role === 'admin' ? 'active_admin' : 'active_member',
    requestedAdmin: false,
    joinedDate: '',
  };
}

export function mapConfigRow(row: DbConfigRow): AttendanceConfig {
  return {
    locationName: row.location_name,
    latitude: row.latitude ?? 0,
    longitude: row.longitude ?? 0,
    radiusMeters: row.radius_meters ?? 0,
    openTime: row.open_time ? row.open_time.slice(0, 5) : '',
    closeTime: row.close_time ? row.close_time.slice(0, 5) : '',
    enabled: row.enabled,
    trackingStartDate: row.tracking_start_date ?? '',
    coordinatesVerified: row.coordinates_verified,
    updatedAt: row.updated_at ?? undefined,
  };
}

export async function invokeEdgeFunction<T = Record<string, unknown>>(
  name: string,
  body: Record<string, unknown>,
  method: 'POST' | 'PUT' = 'POST'
): Promise<{ ok: boolean; status: number; data: T }> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      ok: false,
      status: 503,
      data: { ok: false, message: 'Supabase backend is not configured.' } as T,
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    return {
      ok: false,
      status: 401,
      data: { ok: false, message: 'Your session has expired. Please sign in again.' } as T,
    };
  }

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string).trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string).trim();

  const res = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });

  let parsed: unknown = {};
  try {
    parsed = await res.json();
  } catch {
    parsed = { ok: false, message: `Server returned HTTP ${res.status}` };
  }

  return { ok: res.ok, status: res.status, data: parsed as T };
}

export async function fetchMyProfile(userId: string): Promise<MemberAccount | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, full_name, email, roll_number, branch, academic_year, role, status, requested_admin, is_credential_admin, joined_date, status_changed_at, status_changed_by'
    )
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return mapProfileRow(data as DbProfileRow);
}

export async function loadSupabaseWorkspace(profile: MemberAccount): Promise<{
  members: MemberAccount[];
  records: AttendanceRecord[];
  correctionLogs: CorrectionLogEntry[];
  config: AttendanceConfig | null;
  notifications: NotificationPreferences | null;
}> {
  if (!supabase) {
    return {
      members: [],
      records: [],
      correctionLogs: [],
      config: null,
      notifications: null,
    };
  }

  const { data: notifRow } = await supabase
    .from('notification_preferences')
    .select('attendance_reminders, admin_approval_alerts, account_updates')
    .eq('user_id', profile.id)
    .maybeSingle();

  const notifications: NotificationPreferences | null = notifRow
    ? {
        attendanceReminders: notifRow.attendance_reminders,
        adminApprovalAlerts: notifRow.admin_approval_alerts,
        accountUpdates: notifRow.account_updates,
      }
    : null;

  if (profile.role === 'admin' && profile.status === 'active_admin') {
    const [profilesRes, recordsRes, correctionsRes, configRes] = await Promise.all([
      supabase
        .from('profiles')
        .select(
          'id, full_name, email, roll_number, branch, academic_year, role, status, requested_admin, is_credential_admin, joined_date, status_changed_at, status_changed_by'
        )
        .order('full_name', { ascending: true }),
      supabase
        .from('attendance_records')
        .select(
          'id, member_id, attendance_date, recorded_time_ist, original_method, original_status, override_status, override_by, override_at, override_note, final_status, created_at'
        )
        .order('attendance_date', { ascending: false }),
      supabase
        .from('attendance_corrections')
        .select(
          'id, record_id, member_id, attendance_date, original_method, original_status, previous_final_status, override_status, modified_by, modified_at, note'
        )
        .order('modified_at', { ascending: false }),
      supabase
        .from('attendance_config')
        .select(
          'location_name, latitude, longitude, radius_meters, open_time, close_time, tracking_start_date, enabled, coordinates_verified, updated_at, updated_by'
        )
        .eq('id', 1)
        .maybeSingle(),
    ]);

    const members = ((profilesRes.data ?? []) as DbProfileRow[]).map(mapProfileRow);
    const nameMap = new Map(members.map((m) => [m.id, m]));

    const records: AttendanceRecord[] = ((recordsRes.data ?? []) as DbAttendanceRow[]).map(
      (r) => {
        const modBy = r.override_by ? nameMap.get(r.override_by)?.name ?? 'Admin' : 'Admin';
        const auditTrail: AttendanceRecord['auditTrail'] = [
          {
            id: `created_${r.id}`,
            timestamp: r.created_at,
            action: 'created',
            actorId: r.member_id,
            actorName: nameMap.get(r.member_id)?.name ?? 'Member',
            method: r.original_method,
            previousStatus: null,
            newStatus: r.original_status,
          },
        ];
        if (r.override_status && r.override_by && r.override_at) {
          auditTrail.push({
            id: `ovr_${r.id}`,
            timestamp: r.override_at,
            action: 'override',
            actorId: r.override_by,
            actorName: modBy,
            method: r.original_method,
            previousStatus: r.original_status,
            newStatus: r.override_status,
            note: r.override_note ?? undefined,
          });
        }
        return {
          id: r.id,
          memberId: r.member_id,
          date: r.attendance_date,
          time: r.recorded_time_ist,
          originalMethod: r.original_method,
          originalStatus: r.original_status,
          createdAt: r.created_at,
          adminOverride:
            r.override_status && r.override_by && r.override_at
              ? {
                  status: r.override_status,
                  modifiedById: r.override_by,
                  modifiedByName: modBy,
                  modifiedAt: r.override_at,
                  note: r.override_note ?? undefined,
                }
              : null,
          finalStatus: r.final_status,
          auditTrail,
        };
      }
    );

    const correctionLogs: CorrectionLogEntry[] = (
      (correctionsRes.data ?? []) as DbCorrectionRow[]
    ).map((c) => ({
      id: c.id,
      recordId: c.record_id,
      memberId: c.member_id,
      memberName: nameMap.get(c.member_id)?.name ?? 'Archived Member',
      roll: nameMap.get(c.member_id)?.rollNumber ?? '—',
      date: c.attendance_date,
      originalMethod: c.original_method,
      originalStatus: c.original_status,
      adminOverride: c.override_status,
      finalStatus: c.override_status,
      modifiedById: c.modified_by,
      modifiedByName: nameMap.get(c.modified_by)?.name ?? 'Admin',
      modifiedAt: c.modified_at,
      note: c.note ?? undefined,
    }));

    const config = configRes.data ? mapConfigRow(configRes.data as DbConfigRow) : null;
    return { members, records, correctionLogs, config, notifications };
  }

  // Active Member: privacy-safe RPCs ONLY (no email, no coordinates, no original_method)
  const [dirRes, myAttRes, availRes] = await Promise.all([
    supabase.rpc('get_club_directory'),
    supabase.rpc('get_my_attendance'),
    supabase.rpc('get_attendance_availability'),
  ]);

  const members = ((dirRes.data ?? []) as DbDirectoryRow[]).map((d) =>
    d.id === profile.id ? profile : mapDirectoryRow(d)
  );
  if (!members.some((m) => m.id === profile.id)) {
    members.unshift(profile);
  }

  // Never store or expose attendance method for Members
  const records: AttendanceRecord[] = ((myAttRes.data ?? []) as DbMemberAttendanceRow[]).map(
    (r) => ({
      id: r.id,
      memberId: profile.id,
      date: r.attendance_date,
      time: r.recorded_time_ist,
      originalMethod: 'geofence', // placeholder never rendered for Members
      originalStatus: r.status,
      createdAt: r.updated_at,
      adminOverride: null,
      finalStatus: r.status,
      auditTrail: [],
    })
  );

  const avail = Array.isArray(availRes.data) ? availRes.data[0] : null;
  const config: AttendanceConfig | null = avail
    ? {
        locationName: avail.location_name,
        latitude: 0, // intentionally omitted for Members
        longitude: 0, // intentionally omitted for Members
        radiusMeters: 0, // intentionally omitted for Members
        openTime: avail.open_time ? String(avail.open_time).slice(0, 5) : '',
        closeTime: avail.close_time ? String(avail.close_time).slice(0, 5) : '',
        enabled: Boolean(avail.enabled),
        trackingStartDate: avail.tracking_start_date ?? '',
        coordinatesVerified: Boolean(avail.enabled),
      }
    : null;

  return { members, records, correctionLogs: [], config, notifications };
}
