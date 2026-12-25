import type {
  AcademicYear,
  AttendanceConfig,
  AttendanceRecord,
  AttendanceStatus,
  Branch,
  CorrectionLogEntry,
  DailyAttendancePoint,
  ExportMatrixData,
  MemberAccount,
  MemberAttendanceStats,
  SheetAttendanceRow,
} from '../types/models.ts';

/**
 * Shared async UI state contract for consistent loading, error, and empty states
 * once live backend calls replace the temporary local preview data layer.
 */
export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error' | 'empty';

export interface AsyncState<T> {
  status: AsyncStatus;
  data: T | null;
  error: string | null;
}

export interface ServiceResult<T = void> {
  ok: boolean;
  message: string;
  data?: T;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  rollNumber: string;
  branch: Branch;
  academicYear: AcademicYear;
  requestAdmin: boolean;
}

/** Target implementation: Supabase Authentication */
export interface AuthService {
  getCurrentSession(): Promise<MemberAccount | null>;
  login(
    email: string,
    password: string
  ): Promise<ServiceResult<{ user: MemberAccount; isPending: boolean }>>;
  register(
    payload: RegisterRequest
  ): Promise<ServiceResult<{ user: MemberAccount; isPending: boolean }>>;
  requestPasswordReset(email: string): Promise<ServiceResult>;
  changePassword(currentPassword: string, newPassword: string): Promise<ServiceResult>;
  logout(): Promise<ServiceResult>;
}

/**
 * Target implementation: PostgreSQL + server-side geofence verification +
 * Google Sheets Mother Spreadsheet API (columns A–H, status P / A / L).
 */
export interface AttendanceService {
  listRecords(filters?: {
    memberId?: string;
    date?: string;
    monthKey?: string;
  }): Promise<AttendanceRecord[]>;
  listCorrectionLogs(): Promise<CorrectionLogEntry[]>;
  markGeofenceAttendance(payload: {
    dateIso: string;
    latitude: number;
    longitude: number;
  }): Promise<ServiceResult<AttendanceRecord>>;
  recordManualAttendance(payload: {
    memberId: string;
    dateIso: string;
    status: AttendanceStatus;
    note?: string;
  }): Promise<ServiceResult<AttendanceRecord>>;
}

/** Target implementation: PostgreSQL user accounts & server-enforced RBAC */
export interface MemberService {
  listMembers(): Promise<MemberAccount[]>;
  getMemberById(memberId: string): Promise<MemberAccount | null>;
  approvePending(memberId: string, asAdmin: boolean): Promise<ServiceResult>;
  declinePending(memberId: string): Promise<ServiceResult>;
  promoteToAdmin(memberId: string): Promise<ServiceResult>;
  deactivate(memberId: string): Promise<ServiceResult>;
  archive(memberId: string): Promise<ServiceResult>;
  reactivate(memberId: string): Promise<ServiceResult>;
}

export interface AdminOverviewPayload {
  totalActiveMembers: number;
  presentToday: number;
  absentToday: number;
  leaveToday: number;
  unrecordedToday: number;
  eligibleToday: number;
  dailyPercentage: number;
  overallPercentage: number;
  elapsedDays: number;
  last30Days: DailyAttendancePoint[];
}

export interface MemberOverviewPayload {
  stats: MemberAttendanceStats;
  last30Days: DailyAttendancePoint[];
  records: AttendanceRecord[];
}

/** Target implementation: Server-aggregated queries over Mother Spreadsheet + DB */
export interface DashboardService {
  getAdminOverview(todayIso: string): Promise<AdminOverviewPayload>;
  getMemberOverview(memberId: string, todayIso: string): Promise<MemberOverviewPayload>;
}

/** Target implementation: Generated strictly from the permanent Mother Spreadsheet */
export interface ExportService {
  buildMonthlyMatrix(monthKey: string): Promise<ExportMatrixData>;
  downloadMonthlyMatrixXlsx(matrix: ExportMatrixData): void;
  getMotherSpreadsheetPreview(): Promise<SheetAttendanceRow[]>;
  getMotherSpreadsheetUrl(): string;
}

/** Target implementation: Stored exclusively in PostgreSQL (never Google Sheets) */
export interface ConfigService {
  getAttendanceConfig(): Promise<AttendanceConfig>;
  updateAttendanceConfig(
    next: AttendanceConfig
  ): Promise<ServiceResult<AttendanceConfig>>;
}
