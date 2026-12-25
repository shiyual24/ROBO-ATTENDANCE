import {
  formatSheetMethod,
  formatShortYear,
} from '../config/clubConfig.ts';
import type {
  AcademicYear,
  AccountStatus,
  AttendanceConfig,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  CorrectionLogEntry,
  DailyAttendancePoint,
  ExportMatrixData,
  MemberAccount,
  MemberAttendanceStats,
  SheetAttendanceRow,
} from '../types/models.ts';
import {
  formatMonthLabel,
  formatSheetDate,
  formatShortChartDate,
  formatTimeIST,
  getDatesInMonth,
  getDatesInRange,
  getElapsedCalendarDays,
  getMinutesInIST,
} from './dateUtils.ts';

/** Role & eligibility helpers */
export function isAccountActive(status: AccountStatus): boolean {
  return status === 'active_member' || status === 'active_admin';
}

export function canRequestAdmin(academicYear: AcademicYear): boolean {
  return academicYear === 3 || academicYear === 4;
}

export function canPromoteToAdmin(member: MemberAccount): boolean {
  return (
    member.status === 'active_member' &&
    member.role === 'member' &&
    canRequestAdmin(member.academicYear)
  );
}

/** Final status always respects Admin override while keeping original status intact */
export function getFinalStatus(record: AttendanceRecord): AttendanceStatus {
  return record.adminOverride ? record.adminOverride.status : record.originalStatus;
}

/** Export matrix status code per Mother Spreadsheet spec: P, A, L */
export function getExportStatusCode(record: AttendanceRecord): 'P' | 'A' | 'L' {
  return getFinalStatus(record);
}

/** Converts HH:MM to minutes since midnight */
function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Haversine formula used internally for geofence pass/fail check only (never displayed) */
function computeDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadius = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadius * c;
}

export function isWithinGeofence(
  latitude: number,
  longitude: number,
  config: Pick<AttendanceConfig, 'latitude' | 'longitude' | 'radiusMeters'>
): boolean {
  return (
    computeDistanceMeters(latitude, longitude, config.latitude, config.longitude) <=
    config.radiusMeters
  );
}

export function isWithinAttendanceHours(
  date: Date,
  config: Pick<AttendanceConfig, 'openTime' | 'closeTime' | 'enabled'>
): boolean {
  if (!config.enabled) return false;
  const current = getMinutesInIST(date);
  const open = hhmmToMinutes(config.openTime);
  const close = hhmmToMinutes(config.closeTime);
  return current >= open && current < close;
}

export function validateAttendanceConfig(
  config: Pick<
    AttendanceConfig,
    | 'locationName'
    | 'latitude'
    | 'longitude'
    | 'radiusMeters'
    | 'openTime'
    | 'closeTime'
    | 'trackingStartDate'
  >
): string | null {
  if (!config.locationName.trim()) return 'Location name is required.';
  if (!Number.isFinite(config.latitude) || config.latitude < -90 || config.latitude > 90) {
    return 'Latitude must be between -90 and 90.';
  }
  if (
    !Number.isFinite(config.longitude) ||
    config.longitude < -180 ||
    config.longitude > 180
  ) {
    return 'Longitude must be between -180 and 180.';
  }
  if (
    !Number.isFinite(config.radiusMeters) ||
    config.radiusMeters < 10 ||
    config.radiusMeters > 5000
  ) {
    return 'Geofence radius must be between 10 and 5000 metres.';
  }
  const timePattern = /^\d{2}:\d{2}$/;
  if (!timePattern.test(config.openTime) || !timePattern.test(config.closeTime)) {
    return 'Opening and closing times must use HH:MM format.';
  }
  if (hhmmToMinutes(config.openTime) >= hhmmToMinutes(config.closeTime)) {
    return 'Closing time must be later than opening time.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(config.trackingStartDate)) {
    return 'Tracking start date must be a valid date.';
  }
  return null;
}

/**
 * Calculate attendance statistics using the configured tracking period denominator:
 * Attendance Percentage = (Present Days / Elapsed Calendar Days) × 100
 * - Excludes future dates (> todayIso)
 * - Leave days remain included in the elapsed calendar day denominator
 * - Uses final status after Admin corrections
 */
export function calculateMemberStats(
  records: AttendanceRecord[],
  trackingStartDate: string,
  todayIso: string
): MemberAttendanceStats {
  let presentDays = 0;
  let absentDays = 0;
  let leaveDays = 0;

  for (const record of records) {
    if (record.date > todayIso) continue;
    if (record.date < trackingStartDate) continue;
    const status = getFinalStatus(record);
    if (status === 'P') presentDays++;
    else if (status === 'A') absentDays++;
    else if (status === 'L') leaveDays++;
  }

  const elapsedDays = getElapsedCalendarDays(trackingStartDate, todayIso);
  const attendancePercentage =
    elapsedDays === 0
      ? 0
      : Math.min(100, Math.round((presentDays / elapsedDays) * 1000) / 10);

  return {
    presentDays,
    absentDays,
    leaveDays,
    recordedDays: presentDays + absentDays + leaveDays,
    elapsedDays,
    attendancePercentage,
  };
}

export function calculateClubOverviewStats(
  members: MemberAccount[],
  records: AttendanceRecord[],
  trackingStartDate: string,
  todayIso: string
) {
  const activeMembers = members.filter((m) => isAccountActive(m.status));
  const activeIds = new Set(activeMembers.map((m) => m.id));

  let presentToday = 0;
  let absentToday = 0;
  let leaveToday = 0;
  let totalPresentInPeriod = 0;
  let totalRecordedInPeriod = 0;

  for (const record of records) {
    if (!activeIds.has(record.memberId)) continue;
    if (record.date > todayIso) continue;

    const s = getFinalStatus(record);
    if (record.date === todayIso) {
      if (s === 'P') presentToday++;
      else if (s === 'A') absentToday++;
      else if (s === 'L') leaveToday++;
    }

    if (record.date >= trackingStartDate) {
      totalRecordedInPeriod++;
      if (s === 'P') totalPresentInPeriod++;
    }
  }

  const elapsedDays = getElapsedCalendarDays(trackingStartDate, todayIso);
  const totalMemberDays = activeMembers.length * elapsedDays;
  const overallPercentage =
    totalMemberDays === 0
      ? 0
      : Math.min(100, Math.round((totalPresentInPeriod / totalMemberDays) * 1000) / 10);

  const unrecordedToday = Math.max(
    0,
    activeMembers.length - presentToday - absentToday - leaveToday
  );

  // Daily attendance % excludes members on approved leave from the absent penalty
  const eligibleToday = Math.max(0, activeMembers.length - leaveToday);
  const dailyPercentage =
    eligibleToday === 0
      ? 0
      : Math.min(100, Math.round((presentToday / eligibleToday) * 1000) / 10);

  return {
    totalActiveMembers: activeMembers.length,
    presentToday,
    absentToday,
    leaveToday,
    unrecordedToday,
    eligibleToday,
    dailyPercentage,
    elapsedDays,
    overallPercentage,
    totalRecordedEntries: totalRecordedInPeriod,
  };
}

export function buildDailyTrendSeries(
  members: MemberAccount[],
  records: AttendanceRecord[],
  endIsoDate: string,
  days: number
): DailyAttendancePoint[] {
  const activeMembers = members.filter((m) => isAccountActive(m.status));
  const activeIds = new Set(activeMembers.map((m) => m.id));
  const dateList = getDatesInRange(endIsoDate, days);

  const byDate = new Map<string, AttendanceRecord[]>();
  for (const record of records) {
    if (!activeIds.has(record.memberId)) continue;
    const list = byDate.get(record.date);
    if (list) list.push(record);
    else byDate.set(record.date, [record]);
  }

  return dateList.map((date) => {
    const dayRecords = byDate.get(date) || [];
    let present = 0;
    let absent = 0;
    let leave = 0;
    for (const r of dayRecords) {
      const s = getFinalStatus(r);
      if (s === 'P') present++;
      else if (s === 'A') absent++;
      else if (s === 'L') leave++;
    }
    const percentage =
      activeMembers.length === 0
        ? null
        : Math.round((present / activeMembers.length) * 1000) / 10;

    return {
      date,
      label: formatShortChartDate(date),
      present,
      absent,
      leave,
      unrecorded: Math.max(0, activeMembers.length - dayRecords.length),
      totalActive: activeMembers.length,
      percentage,
    };
  });
}

/**
 * Create a new daily record OR apply an Admin override without erasing
 * originalMethod, originalStatus, or duplicating records for (memberId, date).
 * Also emits a separate CorrectionLogEntry when Admin overrides an existing record.
 */
export function upsertAttendanceRecord(
  records: AttendanceRecord[],
  params: {
    memberId: string;
    memberName?: string;
    memberRoll?: string;
    date: string;
    time?: string;
    status: AttendanceStatus;
    method: AttendanceMethod;
    actorId: string;
    actorName: string;
    isAdminAction: boolean;
    note?: string;
    timestamp?: string;
  }
): {
  records: AttendanceRecord[];
  record: AttendanceRecord;
  correctionLog: CorrectionLogEntry | null;
  wasDuplicate: boolean;
} {
  const nowIso = params.timestamp ?? new Date().toISOString();
  const displayTime = params.time ?? formatTimeIST(nowIso);
  const idx = records.findIndex(
    (r) => r.memberId === params.memberId && r.date === params.date
  );

  if (idx === -1) {
    const newRecord: AttendanceRecord = {
      id: `att_${params.memberId}_${params.date}`,
      memberId: params.memberId,
      date: params.date,
      time: displayTime,
      originalMethod: params.method,
      originalStatus: params.status,
      createdAt: nowIso,
      adminOverride: null,
      finalStatus: params.status,
      auditTrail: [
        {
          id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: nowIso,
          action: 'created',
          actorId: params.actorId,
          actorName: params.actorName,
          method: params.method,
          previousStatus: null,
          newStatus: params.status,
          note: params.note,
        },
      ],
    };
    return {
      records: [...records, newRecord],
      record: newRecord,
      correctionLog: null,
      wasDuplicate: false,
    };
  }

  const existing = records[idx];
  if (!params.isAdminAction) {
    return {
      records,
      record: existing,
      correctionLog: null,
      wasDuplicate: true,
    };
  }

  const previousStatus = getFinalStatus(existing);
  if (previousStatus === params.status) {
    return {
      records,
      record: existing,
      correctionLog: null,
      wasDuplicate: false,
    };
  }

  const updated: AttendanceRecord = {
    ...existing,
    // originalMethod, originalStatus, and createdAt remain strictly preserved
    adminOverride: {
      status: params.status,
      modifiedById: params.actorId,
      modifiedByName: params.actorName,
      modifiedAt: nowIso,
      note: params.note,
    },
    finalStatus: params.status,
    auditTrail: [
      ...existing.auditTrail,
      {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowIso,
        action: 'override',
        actorId: params.actorId,
        actorName: params.actorName,
        method: existing.originalMethod,
        previousStatus,
        newStatus: params.status,
        note: params.note,
      },
    ],
  };

  const correctionLog: CorrectionLogEntry = {
    id: `cor_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recordId: existing.id,
    memberId: params.memberId,
    memberName: params.memberName ?? params.memberId,
    roll: params.memberRoll ?? '',
    date: params.date,
    originalMethod: existing.originalMethod,
    originalStatus: existing.originalStatus,
    adminOverride: params.status,
    finalStatus: params.status,
    modifiedById: params.actorId,
    modifiedByName: params.actorName,
    modifiedAt: nowIso,
    note: params.note,
  };

  const next = records.slice();
  next[idx] = updated;
  return {
    records: next,
    record: updated,
    correctionLog,
    wasDuplicate: false,
  };
}

/**
 * Projects attendance records into the exact Mother Google Sheet schema (A–H):
 * name | roll | branch | year | date | time | method | status (P / A / L)
 * Preserves original method even after Admin overrides; uses final status.
 */
export function buildGoogleSheetRows(
  members: MemberAccount[],
  records: AttendanceRecord[]
): SheetAttendanceRow[] {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  return records
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((record) => {
      const m = memberMap.get(record.memberId);
      return {
        recordId: record.id,
        memberId: record.memberId,
        name: m?.name ?? 'Archived Member',
        roll: m?.rollNumber ?? '—',
        branch: m?.branch ?? 'OTHERS',
        year: m ? formatShortYear(m.academicYear) : '—',
        date: formatSheetDate(record.date),
        time: record.time ?? formatTimeIST(record.createdAt),
        method: formatSheetMethod(record.originalMethod),
        status: getFinalStatus(record),
      };
    });
}

/**
 * Monthly attendance matrix generated from the Mother Spreadsheet for YYYY-MM.
 * - One row per date (DD/MM/YY)
 * - One column per member (includes active & archived/deactivated historical records)
 * - Codes: P, A, L (empty string when unrecorded)
 */
export function buildExportMatrix(
  members: MemberAccount[],
  records: AttendanceRecord[],
  monthKey: string
): ExportMatrixData {
  const includedMembers = members
    .filter((m) => m.status !== 'pending')
    .slice()
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

  const recordMap = new Map<string, AttendanceRecord>();
  for (const record of records) {
    if (record.date.startsWith(monthKey)) {
      recordMap.set(`${record.date}|${record.memberId}`, record);
    }
  }

  const dates = getDatesInMonth(monthKey);
  const rows = dates
    .filter((date) => includedMembers.some((m) => recordMap.has(`${date}|${m.id}`)))
    .map((isoDate) => ({
      isoDate,
      displayDate: formatSheetDate(isoDate),
      cells: includedMembers.map((m) => {
        const rec = recordMap.get(`${isoDate}|${m.id}`);
        return rec ? getExportStatusCode(rec) : '';
      }),
    }));

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    memberColumns: includedMembers.map((m) => ({
      id: m.id,
      name: m.name,
      rollNumber: m.rollNumber,
      status: m.status,
    })),
    rows,
  };
}
