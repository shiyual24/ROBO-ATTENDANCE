import * as XLSX from 'xlsx';
import type { ExportMatrixData } from '../types/models.ts';

/**
 * Generates and downloads a separate Monthly Attendance Matrix (.xlsx)
 * derived from the permanent Mother Spreadsheet.
 * - One row per date (DD/MM/YY)
 * - One column per member (active + archived historical records)
 * - Status codes: P, A, L
 * The Mother Spreadsheet itself is never overwritten by monthly exports.
 */
export function downloadAttendanceExcel(matrix: ExportMatrixData): void {
  const headerRow = [
    'Date',
    ...matrix.memberColumns.map((m) =>
      m.status === 'archived'
        ? `${m.name} (${m.rollNumber}) [Archived]`
        : m.status === 'deactivated'
          ? `${m.name} (${m.rollNumber}) [Deactivated]`
          : `${m.name} (${m.rollNumber})`
    ),
  ];

  const dataRows = matrix.rows.map((row) => [row.displayDate, ...row.cells]);
  const worksheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);
  worksheet['!cols'] = [
    { wch: 12 },
    ...matrix.memberColumns.map((m) => ({
      wch: Math.max(16, m.name.length + m.rollNumber.length + 6),
    })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, matrix.monthLabel.slice(0, 31));

  const legendSheet = XLSX.utils.aoa_to_sheet([
    ['Status Code', 'Meaning'],
    ['P', 'Present'],
    ['A', 'Absent'],
    ['L', 'Leave'],
  ]);
  legendSheet['!cols'] = [{ wch: 14 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(workbook, legendSheet, 'Legend');

  XLSX.writeFile(workbook, `robotics-club-attendance-${matrix.monthKey}.xlsx`);
}
