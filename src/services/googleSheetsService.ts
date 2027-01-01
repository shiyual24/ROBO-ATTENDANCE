import type {
  AttendanceConfig,
  AttendanceRecord,
  CorrectionLogEntry,
  MemberAccount,
  SheetAttendanceRow,
} from '../types/models.ts';
import { buildGoogleSheetRows } from '../utils/attendanceLogic.ts';
import { apiRequest, isBackendConfigured } from './apiClient.ts';
import { isSupabaseConfigured } from './supabaseClient.ts';

export type SheetsIntegrationMode = 'backend_api' | 'local_preview';

export interface SheetsSyncStatus {
  mode: SheetsIntegrationMode;
  label: string;
  description: string;
}

/** Optional URL to open the single permanent Mother Spreadsheet (read-only link from env) */
export function getMotherSpreadsheetUrl(): string {
  return (import.meta.env.VITE_MOTHER_SHEET_URL as string | undefined)?.trim() ?? '';
}

export function getSheetsIntegrationStatus(): SheetsSyncStatus {
  if (isSupabaseConfigured() || isBackendConfigured()) {
    return {
      mode: 'backend_api',
      label: 'Supabase Backend Connected',
      description:
        'Attendance records are stored in PostgreSQL and synced to the permanent Mother Spreadsheet through the bound Google Apps Script CAS endpoint.',
    };
  }
  return {
    mode: 'local_preview',
    label: 'Local Preview Service (Not Live)',
    description:
      'Backend API is not connected. Records are previewed locally using the exact Mother Spreadsheet A–H schema (P / A / L).',
  };
}

/**
 * Projects records into the exact Mother Spreadsheet schema (columns A–H):
 * name | roll | branch | year | date | time | method | status (P / A / L)
 */
export function getLedgerPreview(
  members: MemberAccount[],
  records: AttendanceRecord[]
): SheetAttendanceRow[] {
  return buildGoogleSheetRows(members, records);
}

/**
 * Backend-ready Google Sheets API calls.
 * Credentials and service-account keys live strictly on the backend server.
 */
export async function syncAttendanceViaBackend(payload: {
  memberId: string;
  date: string;
  status: 'P' | 'A' | 'L';
  method: 'geofence' | 'manual';
  latitude?: number;
  longitude?: number;
  note?: string;
}): Promise<{ ok: boolean; message: string }> {
  if (!isBackendConfigured()) {
    return {
      ok: false,
      message: 'Backend API not configured — handled by local preview store.',
    };
  }
  return apiRequest<{ ok: boolean; message: string }>('/api/attendance', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function saveConfigViaBackend(
  config: AttendanceConfig
): Promise<AttendanceConfig> {
  return apiRequest<AttendanceConfig>('/api/config/attendance', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export async function fetchCorrectionLogsViaBackend(): Promise<CorrectionLogEntry[]> {
  return apiRequest<CorrectionLogEntry[]>('/api/attendance/corrections');
}
