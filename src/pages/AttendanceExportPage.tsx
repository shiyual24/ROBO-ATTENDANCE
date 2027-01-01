import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Loader2,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { CLUB_CONFIG, formatMethod } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { downloadAttendanceExcel } from '../services/exportService.ts';
import {
  getLedgerPreview,
  getMotherSpreadsheetUrl,
  getSheetsIntegrationStatus,
} from '../services/googleSheetsService.ts';
import { buildExportMatrix } from '../utils/attendanceLogic.ts';
import {
  formatDateTime,
  formatDisplayDate,
  formatMonthLabel,
  getCurrentMonthKey,
} from '../utils/dateUtils.ts';
import { Modal } from '../components/ui/Modal.tsx';
import { AttendanceStatusBadge } from '../components/ui/StatusBadge.tsx';

const MONTHS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

type MotherTab = 'attendance' | 'corrections';

export const AttendanceExportPage: React.FC = () => {
  const {
    isLiveBackend,
    currentUser,
    members,
    records,
    correctionLogs,
    syncSheetsNow,
    refreshWorkspace,
  } = useApp();
  const { showToast } = useToast();

  const currentMonthKey = getCurrentMonthKey();
  const [defaultYear, defaultMonth] = currentMonthKey.split('-');
  const syncStatus = getSheetsIntegrationStatus();
  const motherSheetUrl = getMotherSpreadsheetUrl();

  const [selectedYear, setSelectedYear] = useState(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [motherModalOpen, setMotherModalOpen] = useState(false);
  const [motherTab, setMotherTab] = useState<MotherTab>('attendance');
  const [syncing, setSyncing] = useState(false);

  const canSync = isLiveBackend && currentUser?.role === 'admin';

  const handleSyncNow = async () => {
    if (syncing || !canSync) return;
    setSyncing(true);
    try {
      const res = await syncSheetsNow();
      showToast({
        type: res.ok ? 'success' : 'error',
        title: res.ok ? 'Sheet sync complete' : 'Sheet sync failed',
        message: res.message,
      });
      if (res.ok) {
        await refreshWorkspace();
      }
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Sheet sync failed',
        message:
          err instanceof Error ? err.message : 'Unable to reach sync endpoint.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const selectedMonthKey = `${selectedYear}-${selectedMonth}`;

  const yearOptions = useMemo(() => {
    const years = new Set<string>([defaultYear, String(Number(defaultYear) - 1)]);
    for (const r of records) {
      years.add(r.date.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [defaultYear, records]);

  const previewMatrix = useMemo(
    () => buildExportMatrix(members, records, selectedMonthKey),
    [members, records, selectedMonthKey]
  );

  const motherLedgerRows = useMemo(
    () => getLedgerPreview(members, records),
    [members, records]
  );

  const handleDownload = () => {
    if (previewMatrix.rows.length === 0) {
      showToast({
        type: 'info',
        title: 'No records for this month',
        message: `No attendance entries were found for ${previewMatrix.monthLabel}.`,
      });
      return;
    }
    try {
      downloadAttendanceExcel(previewMatrix);
      showToast({
        type: 'success',
        title: 'Monthly matrix downloaded',
        message: `Exported robotics-club-attendance-${previewMatrix.monthKey}.xlsx`,
      });
    } catch {
      showToast({
        type: 'error',
        title: 'Export failed',
        message: 'Could not generate the Excel file. Please try again.',
      });
    }
  };

  const getCellClass = (code: string) => {
    if (code === 'P') return 'matrix-code-pg';
    if (code === 'A') return 'matrix-code-a';
    if (code === 'L') return 'matrix-code-l';
    return 'matrix-code-empty';
  };

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Attendance Export</h1>
          <p className="page-description">
            Generate monthly Excel attendance matrices from the single permanent Mother
            Spreadsheet. Monthly exports never replace the Mother Spreadsheet.
          </p>
        </div>
        <div className="page-header-actions">
          {canSync && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={syncing}
              onClick={handleSyncNow}
            >
              {syncing ? (
                <>
                  <Loader2 size={16} className="spin" />
                  Syncing...
                </>
              ) : (
                <>
                  <RefreshCw size={16} />
                  Sync Now
                </>
              )}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setMotherModalOpen(true)}
          >
            <Table2 size={16} />
            View Mother Spreadsheet
          </button>
        </div>
      </header>

      {syncStatus.mode === 'local_preview' && (
        <div className="dev-notice">
          <Info size={15} />
          <span>
            <strong>{syncStatus.label}:</strong> {syncStatus.description}
          </span>
        </div>
      )}

      {/* Month & Year Selector + Export Action */}
      <section className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="stat-icon is-accent" style={{ width: 40, height: 40 }}>
              <Calendar size={20} />
            </span>
            <div>
              <h2>Monthly Matrix Export</h2>
              <p className="card-subtitle">
                Choose month and year to preview and export (P, A, L format)
              </p>
            </div>
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 0 }}>
          <select
            className="select toolbar-select"
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            className="select toolbar-select"
            aria-label="Select year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary"
            disabled={previewMatrix.rows.length === 0}
            onClick={handleDownload}
          >
            <Download size={16} />
            Download {formatMonthLabel(selectedMonthKey)} (.xlsx)
          </button>
        </div>
      </section>

      <div className="callout" style={{ marginBottom: 20 }}>
        <Info size={16} style={{ color: 'var(--text-muted)' }} />
        <div style={{ color: 'var(--text-secondary)' }}>
          <strong>Status codes:</strong> <span className="matrix-code-pg">P</span> =
          Present · <span className="matrix-code-a">A</span> = Absent ·{' '}
          <span className="matrix-code-l">L</span> = Leave. Historical records of
          archived members are preserved.
        </div>
      </div>

      {/* Generated Monthly Matrix Preview */}
      <section className="card">
        <div className="card-header">
          <div className="card-header-copy">
            <h2>
              <FileSpreadsheet
                size={18}
                style={{ verticalAlign: '-3px', marginRight: 6, color: 'var(--accent)' }}
              />
              Matrix Preview — {previewMatrix.monthLabel}
            </h2>
            <p className="card-subtitle">
              {previewMatrix.rows.length} date rows · {previewMatrix.memberColumns.length}{' '}
              member columns
            </p>
          </div>
        </div>

        {previewMatrix.rows.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No attendance records for this month</p>
            <p className="empty-state-text">
              Select another month and year with recorded attendance to preview and export.
            </p>
          </div>
        ) : (
          <div className="matrix-wrap">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th>Date</th>
                  {previewMatrix.memberColumns.map((col) => (
                    <th key={col.id} title={`${col.name} (${col.rollNumber})`}>
                      <div>{col.name}</div>
                      <div
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 400,
                          color: 'var(--text-muted)',
                        }}
                      >
                        {col.rollNumber}
                        {col.status === 'archived'
                          ? ' · Archived'
                          : col.status === 'deactivated'
                            ? ' · Deact.'
                            : ''}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewMatrix.rows.map((row) => (
                  <tr key={row.isoDate}>
                    <td>{row.displayDate}</td>
                    {row.cells.map((code, idx) => (
                      <td
                        key={previewMatrix.memberColumns[idx].id}
                        className={getCellClass(code)}
                      >
                        {code || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* View Mother Spreadsheet Modal */}
      <Modal
        open={motherModalOpen}
        title="Mother Spreadsheet (Attendance Only)"
        subtitle="One permanent spreadsheet with Attendance (A–H) and Correction Log tabs"
        wide
        onClose={() => setMotherModalOpen(false)}
        footer={
          <>
            {motherSheetUrl && (
              <a
                href={motherSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                <ExternalLink size={15} />
                Open in Google Sheets
              </a>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setMotherModalOpen(false)}
            >
              Close
            </button>
          </>
        }
      >
        <div className="segmented" role="tablist" aria-label="Mother spreadsheet tabs">
          <button
            type="button"
            role="tab"
            aria-selected={motherTab === 'attendance'}
            className={`segmented-item ${motherTab === 'attendance' ? 'is-active' : ''}`}
            onClick={() => setMotherTab('attendance')}
          >
            Attendance ({motherLedgerRows.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={motherTab === 'corrections'}
            className={`segmented-item ${motherTab === 'corrections' ? 'is-active' : ''}`}
            onClick={() => setMotherTab('corrections')}
          >
            Correction Log ({correctionLogs.length})
          </button>
        </div>

        {!motherSheetUrl && (
          <p className="field-hint">
            Set <code className="mono">VITE_MOTHER_SHEET_URL</code> to enable the direct
            Google Sheets link.
          </p>
        )}

        {motherTab === 'attendance' ? (
          <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  {CLUB_CONFIG.sheetHeaders.map((h) => (
                    <th key={h} style={{ textTransform: 'lowercase' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {motherLedgerRows.slice(0, 120).map((r) => (
                  <tr key={r.recordId}>
                    <td>{r.name}</td>
                    <td className="tabular-nums">{r.roll}</td>
                    <td>{r.branch}</td>
                    <td>{r.year}</td>
                    <td className="tabular-nums">{r.date}</td>
                    <td className="tabular-nums">{r.time}</td>
                    <td>{r.method}</td>
                    <td>
                      <strong className={getCellClass(r.status)}>{r.status}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : correctionLogs.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 16px' }}>
            <p className="empty-state-title">No corrections logged</p>
            <p className="empty-state-text">
              Admin overrides appear here while preserving original attendance methods.
            </p>
          </div>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Member</th>
                  <th>Orig. Method</th>
                  <th>Orig. Status</th>
                  <th>Override</th>
                  <th>Modified By</th>
                  <th>Time (IST)</th>
                </tr>
              </thead>
              <tbody>
                {correctionLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="tabular-nums">{formatDisplayDate(log.date)}</td>
                    <td>
                      {log.memberName}{' '}
                      <span className="person-cell-sub">({log.roll})</span>
                    </td>
                    <td>{formatMethod(log.originalMethod)}</td>
                    <td>
                      <AttendanceStatusBadge status={log.originalStatus} />
                    </td>
                    <td>
                      <AttendanceStatusBadge status={log.adminOverride} />
                    </td>
                    <td>{log.modifiedByName}</td>
                    <td className="tabular-nums" style={{ fontSize: '0.8rem' }}>
                      {formatDateTime(log.modifiedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};
