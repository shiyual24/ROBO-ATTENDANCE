import React, { useMemo, useState } from 'react';
import { Calendar, FileClock, Search } from 'lucide-react';
import {
  ACADEMIC_YEARS,
  BRANCHES,
  formatAcademicYear,
  formatAttendanceStatus,
  formatMethod,
  getInitials,
} from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type {
  AcademicYear,
  AttendanceRecord,
  AttendanceStatus,
  Branch,
  MemberAccount,
} from '../types/models.ts';
import { getFinalStatus, isAccountActive } from '../utils/attendanceLogic.ts';
import {
  formatDateTime,
  formatDisplayDate,
  getTodayIsoDate,
} from '../utils/dateUtils.ts';
import { Modal } from '../components/ui/Modal.tsx';
import { AttendanceStatusBadge } from '../components/ui/StatusBadge.tsx';

type ManualTab = 'entry' | 'corrections';

export const ManualAttendancePage: React.FC = () => {
  const { members, records, correctionLogs, setManualAttendance } = useApp();
  const { showToast } = useToast();

  const todayIso = getTodayIsoDate();
  const [tab, setTab] = useState<ManualTab>('entry');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<Branch | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<AcademicYear | 'all'>('all');

  const [auditTarget, setAuditTarget] = useState<{
    member: MemberAccount;
    record: AttendanceRecord;
  } | null>(null);

  // Confirmation dialog ONLY for important corrections (editing existing records)
  const [overrideDraft, setOverrideDraft] = useState<{
    member: MemberAccount;
    existing: AttendanceRecord;
    newStatus: AttendanceStatus;
    note: string;
  } | null>(null);

  const recordsForDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) {
      if (r.date === selectedDate) map.set(r.memberId, r);
    }
    return map;
  }, [records, selectedDate]);

  const registeredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members
      .filter((m) => isAccountActive(m.status))
      .filter((m) => {
        if (branchFilter !== 'all' && m.branch !== branchFilter) return false;
        if (yearFilter !== 'all' && m.academicYear !== yearFilter) return false;
        if (q) {
          return (
            m.name.toLowerCase().includes(q) ||
            m.rollNumber.toLowerCase().includes(q) ||
            m.branch.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
  }, [members, search, branchFilter, yearFilter]);

  const handleStatusClick = async (member: MemberAccount, status: AttendanceStatus) => {
    if (selectedDate > todayIso) {
      showToast({
        type: 'error',
        title: 'Invalid date',
        message: 'Attendance cannot be marked for future dates.',
      });
      return;
    }

    const existing = recordsForDate.get(member.id);
    if (existing) {
      if (getFinalStatus(existing) === status) return;
      // Important correction: confirm and preserve original method/status
      setOverrideDraft({ member, existing, newStatus: status, note: '' });
      return;
    }

    // Ordinary new manual attendance: immediate save with no extra confirmation dialog
    const res = await setManualAttendance(member.id, selectedDate, status);
    showToast({
      type: res.ok ? 'success' : 'error',
      title: res.ok ? 'Attendance saved' : 'Action failed',
      message: res.message,
    });
  };

  const confirmOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideDraft) return;
    const res = await setManualAttendance(
      overrideDraft.member.id,
      selectedDate,
      overrideDraft.newStatus,
      overrideDraft.note
    );
    showToast({
      type: res.ok ? 'success' : 'error',
      title: res.ok ? 'Correction logged' : 'Action failed',
      message: res.message,
    });
    setOverrideDraft(null);
  };

  const dateCounts = useMemo(() => {
    let p = 0;
    let a = 0;
    let l = 0;
    for (const m of members.filter((x) => isAccountActive(x.status))) {
      const rec = recordsForDate.get(m.id);
      if (!rec) continue;
      const s = getFinalStatus(rec);
      if (s === 'P') p++;
      else if (s === 'A') a++;
      else l++;
    }
    return { p, a, l };
  }, [members, recordsForDate]);

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Manual Attendance</h1>
          <p className="page-description">
            Record or correct attendance for any current or previous date. Corrections
            preserve the original method and status in the separate Correction Log.
          </p>
        </div>
        {tab === 'entry' && (
          <div className="page-header-actions">
            <div className="input-with-icon">
              <Calendar size={16} />
              <input
                type="date"
                className="input"
                style={{ width: 176 }}
                max={todayIso}
                aria-label="Select attendance date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
              />
            </div>
          </div>
        )}
      </header>

      <div style={{ marginBottom: 18 }}>
        <div className="segmented" role="tablist" aria-label="Manual attendance view">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'entry'}
            className={`segmented-item ${tab === 'entry' ? 'is-active' : ''}`}
            onClick={() => setTab('entry')}
          >
            Daily Attendance
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'corrections'}
            className={`segmented-item ${tab === 'corrections' ? 'is-active' : ''}`}
            onClick={() => setTab('corrections')}
          >
            Correction Log
            <span className="segmented-count">{correctionLogs.length}</span>
          </button>
        </div>
      </div>

      {tab === 'entry' ? (
        <section className="card">
          <div className="card-header">
            <div className="card-header-copy">
              <h2>{formatDisplayDate(selectedDate)}</h2>
              <p className="card-subtitle">
                Present: {dateCounts.p} · Absent: {dateCounts.a} · Leave: {dateCounts.l}
              </p>
            </div>
          </div>

          <div className="toolbar">
            <div className="input-with-icon toolbar-search">
              <Search size={16} />
              <input
                type="search"
                className="input"
                placeholder="Search members..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="select toolbar-select"
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value as Branch | 'all')}
            >
              <option value="all">All Branches</option>
              {BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              className="select toolbar-select"
              aria-label="Filter by academic year"
              value={yearFilter}
              onChange={(e) =>
                setYearFilter(
                  e.target.value === 'all' ? 'all' : (Number(e.target.value) as AcademicYear)
                )
              }
            >
              <option value="all">All Years</option>
              {ACADEMIC_YEARS.map((y) => (
                <option key={y} value={y}>
                  {formatAcademicYear(y)}
                </option>
              ))}
            </select>
          </div>

          {registeredMembers.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-title">No members match your filters</p>
              <p className="empty-state-text">
                Clear search or filter options to view registered members.
              </p>
            </div>
          ) : (
            <>
              <div className="table-wrap desktop-table-only">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Roll No.</th>
                      <th>Branch / Year</th>
                      <th>Current Status</th>
                      <th>Original Method</th>
                      <th>Mark / Edit</th>
                      <th style={{ textAlign: 'right' }}>Audit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registeredMembers.map((member) => {
                      const rec = recordsForDate.get(member.id) ?? null;
                      const finalStatus = rec ? getFinalStatus(rec) : null;
                      return (
                        <tr key={member.id}>
                          <td>
                            <div className="person-cell">
                              <span className="avatar avatar-sm" aria-hidden="true">
                                {getInitials(member.name)}
                              </span>
                              <div>
                                <div className="person-cell-name">{member.name}</div>
                                <div className="person-cell-sub">{member.email}</div>
                              </div>
                            </div>
                          </td>
                          <td className="tabular-nums">{member.rollNumber}</td>
                          <td>
                            <div>{member.branch}</div>
                            <div className="person-cell-sub">
                              {formatAcademicYear(member.academicYear)}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <AttendanceStatusBadge status={finalStatus} />
                              {rec?.adminOverride && (
                                <span className="badge badge-pending">Edited</span>
                              )}
                            </div>
                          </td>
                          <td>
                            {rec ? (
                              <span className="badge badge-neutral">
                                {formatMethod(rec.originalMethod)}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td>
                            <div
                              className="status-btn-group"
                              role="group"
                              aria-label={`Attendance for ${member.name}`}
                            >
                              {(['P', 'A', 'L'] as AttendanceStatus[]).map((code) => {
                                const cls =
                                  code === 'P'
                                    ? 'is-present'
                                    : code === 'A'
                                      ? 'is-absent'
                                      : 'is-leave';
                                return (
                                  <button
                                    key={code}
                                    type="button"
                                    className={`status-pill-btn ${cls} ${
                                      finalStatus === code ? 'is-selected' : ''
                                    }`}
                                    title={formatAttendanceStatus(code)}
                                    aria-pressed={finalStatus === code}
                                    onClick={() => handleStatusClick(member, code)}
                                  >
                                    {code}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {rec ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => setAuditTarget({ member, record: rec })}
                              >
                                <FileClock size={14} />
                                Audit
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards-list">
                {registeredMembers.map((member) => {
                  const rec = recordsForDate.get(member.id) ?? null;
                  const finalStatus = rec ? getFinalStatus(rec) : null;
                  return (
                    <div className="mobile-record-card" key={member.id}>
                      <div className="mobile-record-head">
                        <div className="person-cell" style={{ minWidth: 0 }}>
                          <span className="avatar avatar-sm" aria-hidden="true">
                            {getInitials(member.name)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="person-cell-name">{member.name}</div>
                            <div className="person-cell-sub">
                              {member.rollNumber} · {member.branch}
                            </div>
                          </div>
                        </div>
                        <AttendanceStatusBadge status={finalStatus} />
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div className="status-btn-group">
                          {(['P', 'A', 'L'] as AttendanceStatus[]).map((code) => {
                            const cls =
                              code === 'P'
                                ? 'is-present'
                                : code === 'A'
                                  ? 'is-absent'
                                  : 'is-leave';
                            return (
                              <button
                                key={code}
                                type="button"
                                className={`status-pill-btn ${cls} ${
                                  finalStatus === code ? 'is-selected' : ''
                                }`}
                                onClick={() => handleStatusClick(member, code)}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                        {rec && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setAuditTarget({ member, record: rec })}
                          >
                            <FileClock size={14} />
                            Audit
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="card-header">
            <div className="card-header-copy">
              <h2>Correction Log Sheet</h2>
              <p className="card-subtitle">
                Separate audit history preserving original method, original status, and
                Admin override details.
              </p>
            </div>
          </div>

          {correctionLogs.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-title">No corrections recorded yet</p>
              <p className="empty-state-text">
                Whenever an Admin modifies an existing attendance entry, the original and
                corrected details appear here.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Member</th>
                    <th>Original Method</th>
                    <th>Original Status</th>
                    <th>Admin Override</th>
                    <th>Modified By</th>
                    <th>Modified Time (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {correctionLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="tabular-nums">{formatDisplayDate(log.date)}</td>
                      <td>
                        <div className="person-cell-name">{log.memberName}</div>
                        <div className="person-cell-sub tabular-nums">{log.roll}</div>
                      </td>
                      <td>
                        <span className="badge badge-neutral">
                          {formatMethod(log.originalMethod)}
                        </span>
                      </td>
                      <td>
                        <AttendanceStatusBadge status={log.originalStatus} />
                      </td>
                      <td>
                        <AttendanceStatusBadge status={log.adminOverride} />
                      </td>
                      <td>{log.modifiedByName}</td>
                      <td className="tabular-nums" style={{ fontSize: '0.82rem' }}>
                        {formatDateTime(log.modifiedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Override Confirmation Dialog */}
      <Modal
        open={Boolean(overrideDraft)}
        title="Confirm Attendance Correction"
        subtitle={
          overrideDraft
            ? `${overrideDraft.member.name} · ${formatDisplayDate(selectedDate)}`
            : undefined
        }
        onClose={() => setOverrideDraft(null)}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setOverrideDraft(null)}
            >
              Cancel
            </button>
            <button type="submit" form="override-form" className="btn btn-primary">
              Save Correction
            </button>
          </>
        }
      >
        {overrideDraft && (
          <form
            id="override-form"
            onSubmit={confirmOverride}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="detail-grid">
              <div className="detail-item">
                <span className="detail-label">Original Method (Preserved)</span>
                <span className="detail-value">
                  {formatMethod(overrideDraft.existing.originalMethod)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Original Status (Preserved)</span>
                <span className="detail-value">
                  {formatAttendanceStatus(overrideDraft.existing.originalStatus)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Current Final Status</span>
                <span className="detail-value">
                  {formatAttendanceStatus(getFinalStatus(overrideDraft.existing))}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Admin Override</span>
                <span className="detail-value">
                  {formatAttendanceStatus(overrideDraft.newStatus)}
                </span>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="override-note">
                Correction note (optional)
              </label>
              <textarea
                id="override-note"
                className="textarea"
                placeholder="Reason for updating this attendance record..."
                value={overrideDraft.note}
                onChange={(e) =>
                  setOverrideDraft({ ...overrideDraft, note: e.target.value })
                }
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Audit Detail Modal */}
      <Modal
        open={Boolean(auditTarget)}
        title="Attendance Audit Record"
        subtitle={
          auditTarget
            ? `${auditTarget.member.name} (${auditTarget.member.rollNumber}) · ${formatDisplayDate(
                auditTarget.record.date
              )}`
            : undefined
        }
        wide
        onClose={() => setAuditTarget(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setAuditTarget(null)}
          >
            Close
          </button>
        }
      >
        {auditTarget && (
          <>
            <div className="detail-grid">
              <div className="detail-item">
                <span className="detail-label">Original Method</span>
                <span className="detail-value">
                  {formatMethod(auditTarget.record.originalMethod)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Original Status</span>
                <span className="detail-value">
                  {formatAttendanceStatus(auditTarget.record.originalStatus)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Admin Override</span>
                <span className="detail-value">
                  {auditTarget.record.adminOverride
                    ? formatAttendanceStatus(auditTarget.record.adminOverride.status)
                    : 'None'}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Final Status</span>
                <span className="detail-value">
                  {formatAttendanceStatus(getFinalStatus(auditTarget.record))}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Modified By</span>
                <span className="detail-value">
                  {auditTarget.record.adminOverride
                    ? auditTarget.record.adminOverride.modifiedByName
                    : '—'}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Modification Time (IST)</span>
                <span className="detail-value">
                  {auditTarget.record.adminOverride
                    ? formatDateTime(auditTarget.record.adminOverride.modifiedAt)
                    : '—'}
                </span>
              </div>
            </div>

            <div>
              <h3 style={{ marginBottom: 10 }}>Audit History</h3>
              <div className="audit-timeline">
                {auditTarget.record.auditTrail.map((entry) => (
                  <div key={entry.id} className="audit-entry">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        marginBottom: 3,
                      }}
                    >
                      <strong>
                        {entry.action === 'created'
                          ? `Created (${formatMethod(entry.method)})`
                          : 'Admin Override'}
                      </strong>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {formatDateTime(entry.timestamp)}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                      {entry.previousStatus
                        ? `${formatAttendanceStatus(entry.previousStatus)} → ${formatAttendanceStatus(
                            entry.newStatus
                          )}`
                        : `Status: ${formatAttendanceStatus(entry.newStatus)}`}{' '}
                      · By {entry.actorName}
                    </div>
                    {entry.note && (
                      <div
                        style={{
                          marginTop: 4,
                          fontSize: '0.8rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        Note: {entry.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};
