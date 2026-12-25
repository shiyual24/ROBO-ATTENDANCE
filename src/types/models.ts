export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export type AppRole = 'admin' | 'member';

export type AccountStatus =
  | 'pending'
  | 'active_member'
  | 'active_admin'
  | 'deactivated'
  | 'archived';

export type AcademicYear = 1 | 2 | 3 | 4;

export type Branch =
  | 'CSE'
  | 'IT'
  | 'EIC'
  | 'ECE'
  | 'EE'
  | 'CHEM'
  | 'PCHEM'
  | 'PETRO'
  | 'CIVIL'
  | 'MECH'
  | 'AERO/P&I'
  | 'OTHERS';

export type AttendanceStatus = 'P' | 'A' | 'L';
export type AttendanceMethod = 'geofence' | 'manual';

export interface AttendanceConfig {
  locationName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  openTime: string; // HH:MM (24h, Asia/Kolkata)
  closeTime: string; // HH:MM (24h, Asia/Kolkata)
  enabled: boolean;
  trackingStartDate: string; // YYYY-MM-DD (inclusive start for elapsed calendar day denominator)
  updatedAt?: string;
  updatedBy?: string;
  coordinatesVerified?: boolean;
}

export interface AdminOverride {
  status: AttendanceStatus;
  modifiedById: string;
  modifiedByName: string;
  modifiedAt: string; // ISO timestamp
  note?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string; // ISO timestamp
  action: 'created' | 'override';
  actorId: string;
  actorName: string;
  method: AttendanceMethod;
  previousStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  note?: string;
}

/**
 * Single final attendance record per member per date (Asia/Kolkata).
 * originalMethod and originalStatus are immutable after creation.
 * Admin corrections are stored in adminOverride + auditTrail + Correction Log.
 */
export interface AttendanceRecord {
  id: string;
  memberId: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  time?: string; // e.g. "12:56 PM" (Asia/Kolkata)
  originalMethod: AttendanceMethod;
  originalStatus: AttendanceStatus;
  createdAt: string; // ISO timestamp
  adminOverride: AdminOverride | null;
  finalStatus: AttendanceStatus;
  auditTrail: AuditEntry[];
}

/**
 * Exact Mother Google Sheet structure (columns A–H):
 * name | roll | branch | year | date | time | method | status
 * (plus internal stable member_id mapping for concurrency-safe updates)
 */
export interface SheetAttendanceRow {
  recordId: string;
  memberId: string;
  name: string;
  roll: string;
  branch: Branch;
  year: string; // "1st" | "2nd" | "3rd" | "4th"
  date: string; // DD/MM/YY
  time: string; // e.g. "12:56 PM"
  method: 'geofence' | 'manually';
  status: 'P' | 'A' | 'L';
}

/** Separate Correction Log sheet entry preserving full original history */
export interface CorrectionLogEntry {
  id: string;
  recordId: string;
  memberId: string;
  memberName: string;
  roll: string;
  date: string; // YYYY-MM-DD
  originalMethod: AttendanceMethod;
  originalStatus: AttendanceStatus;
  adminOverride: AttendanceStatus;
  finalStatus: AttendanceStatus;
  modifiedById: string;
  modifiedByName: string;
  modifiedAt: string; // ISO timestamp
  note?: string;
}

/**
 * Non-sensitive member profile model.
 * Passwords are NEVER stored in this object or in localStorage.
 */
export interface MemberAccount {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  branch: Branch;
  academicYear: AcademicYear;
  role: AppRole;
  status: AccountStatus;
  requestedAdmin: boolean;
  isCredentialAdmin?: boolean;
  joinedDate: string; // YYYY-MM-DD (Asia/Kolkata)
  statusChangedAt?: string;
  statusChangedBy?: string;
}

export interface NotificationPreferences {
  attendanceReminders: boolean;
  adminApprovalAlerts: boolean;
  accountUpdates: boolean;
}

/** Persisted non-sensitive local preview state (NO passwords or auth secrets!) */
export interface LocalStoreState {
  version: number;
  members: MemberAccount[];
  records: AttendanceRecord[];
  correctionLogs: CorrectionLogEntry[];
  config: AttendanceConfig;
  notifications: NotificationPreferences;
}

export type AdminRoute =
  | 'overview'
  | 'export'
  | 'people'
  | 'manual'
  | 'configuration'
  | 'account'
  | 'settings';

export type MemberRoute =
  | 'overview'
  | 'mark'
  | 'people'
  | 'account'
  | 'settings';

export type AppRoute = AdminRoute | MemberRoute;

export interface MemberAttendanceStats {
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  recordedDays: number;
  elapsedDays: number;
  attendancePercentage: number; // (Present / Elapsed Calendar Days) * 100
}

export interface DailyAttendancePoint {
  date: string; // YYYY-MM-DD
  label: string; // e.g. "24 Dec"
  present: number;
  absent: number;
  leave: number;
  unrecorded: number;
  totalActive: number;
  percentage: number | null;
  statusLabel?: string; // used on Member chart
}

export interface ExportMatrixData {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "December 2026"
  memberColumns: Array<{
    id: string;
    name: string;
    rollNumber: string;
    status: AccountStatus;
  }>;
  rows: Array<{
    isoDate: string;
    displayDate: string; // DD/MM/YY
    cells: string[]; // 'P' | 'A' | 'L' | ''
  }>;
}
