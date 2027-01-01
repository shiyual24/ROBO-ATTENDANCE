/**
 * Service layer barrel.
 * - `contracts.ts` defines backend-ready interfaces (Supabase Auth, PostgreSQL,
 *   server-side geofence validation, Google Sheets Mother Spreadsheet API).
 * - `storageService.ts` and `localAuthStore.ts` are TEMPORARY local preview adapters
 *   that will be replaced once the backend API is built.
 */
export type * from './contracts.ts';
export { apiRequest, isBackendConfigured } from './apiClient.ts';
export { downloadAttendanceExcel } from './exportService.ts';
export {
  getLedgerPreview,
  getMotherSpreadsheetUrl,
  getSheetsIntegrationStatus,
} from './googleSheetsService.ts';
export { getSingleShotLocation } from './locationService.ts';
export { isSupabaseConfigured, supabase } from './supabaseClient.ts';
