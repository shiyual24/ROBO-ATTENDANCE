import type {
  AcademicYear,
  AccountStatus,
  AttendanceConfig,
  AttendanceMethod,
  AttendanceStatus,
  Branch,
} from '../types/models.ts';

export const CLUB_CONFIG = {
  clubName: 'Robotics Club',
  institutionName: 'Engineering Innovation Wing',
  labLocationName: 'Robotics Club Lab',
  contactEmail: 'robotics.club@campus.edu',
  contactPhone: '+91 20 5550 0148',
  appVersion: '2.0.0',
  timezone: 'Asia/Kolkata',
  timezoneLabel: 'India Standard Time (IST)',
  sheetHeaders: [
    'name',
    'roll',
    'branch',
    'year',
    'date',
    'time',
    'method',
    'status',
  ] as const,
} as const;

export const BRANCHES: readonly Branch[] = [
  'CSE',
  'IT',
  'EIC',
  'ECE',
  'EE',
  'CHEM',
  'PCHEM',
  'PETRO',
  'CIVIL',
  'MECH',
  'AERO/P&I',
  'OTHERS',
] as const;

export const ACADEMIC_YEARS: readonly AcademicYear[] = [1, 2, 3, 4] as const;

/** Default attendance configuration — initial coordinates must be verified before deployment */
export const DEFAULT_ATTENDANCE_CONFIG: AttendanceConfig = {
  locationName: 'Robotics Club Lab',
  latitude: 26.8467,
  longitude: 75.809,
  radiusMeters: 120,
  openTime: '09:00',
  closeTime: '19:00',
  enabled: true,
  trackingStartDate: '2026-11-26',
  coordinatesVerified: false,
};

/**
 * Validates college roll numbers (e.g. 25EUC12345, 25EEB042, or short ledger format 25/896)
 * without assuming identical branch prefixes.
 */
export function isValidRollNumber(raw: string): boolean {
  const value = raw.trim();
  if (value.length < 5 || value.length > 20) return false;
  // Accepts patterns like: 25EUC..., 24MEB012, 25/896, 23E-104
  const collegePattern = /^\d{2}[A-Za-z][A-Za-z0-9/-]{2,17}$/;
  const shortSlashPattern = /^\d{2}\/\d{2,6}$/;
  return collegePattern.test(value) || shortSlashPattern.test(value);
}

export function formatAcademicYear(year: AcademicYear): string {
  switch (year) {
    case 1:
      return '1st Year';
    case 2:
      return '2nd Year';
    case 3:
      return '3rd Year';
    case 4:
      return '4th Year';
  }
}

export function formatShortYear(year: AcademicYear): '1st' | '2nd' | '3rd' | '4th' {
  switch (year) {
    case 1:
      return '1st';
    case 2:
      return '2nd';
    case 3:
      return '3rd';
    case 4:
      return '4th';
  }
}

export function formatAccountStatus(status: AccountStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'active_member':
      return 'Active Member';
    case 'active_admin':
      return 'Active Admin';
    case 'deactivated':
      return 'Deactivated';
    case 'archived':
      return 'Archived';
  }
}

export function formatAttendanceStatus(
  status: AttendanceStatus
): 'Present' | 'Absent' | 'Leave' {
  switch (status) {
    case 'P':
      return 'Present';
    case 'A':
      return 'Absent';
    case 'L':
      return 'Leave';
  }
}

export function formatMethod(method: AttendanceMethod): string {
  return method === 'geofence' ? 'Geofence' : 'Manual';
}

export function formatSheetMethod(method: AttendanceMethod): 'geofence' | 'manually' {
  return method === 'geofence' ? 'geofence' : 'manually';
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
