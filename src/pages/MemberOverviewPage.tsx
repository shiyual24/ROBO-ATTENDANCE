import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarX,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Info,
  MapPinCheck,
  Percent,
} from 'lucide-react';
import { formatAttendanceStatus } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { getSheetsIntegrationStatus } from '../services/googleSheetsService.ts';
import type { DailyAttendancePoint } from '../types/models.ts';
import {
  calculateMemberStats,
  getFinalStatus,
} from '../utils/attendanceLogic.ts';
import {
  formatDateTime,
  formatDisplayDate,
  formatLongDate,
  formatShortChartDate,
  getCalendarCells,
  getDatesInRange,
  getTimeGreeting,
  getTodayIsoDate,
} from '../utils/dateUtils.ts';
import { AttendanceChart } from '../components/ui/AttendanceChart.tsx';
import { AttendanceStatusBadge } from '../components/ui/StatusBadge.tsx';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const MemberOverviewPage: React.FC = () => {
  const { currentUser, records, attendanceConfig } = useApp();
  const navigate = useNavigate();
  const todayIso = getTodayIsoDate();
  const syncStatus = getSheetsIntegrationStatus();

  const [initYear, initMonth] = todayIso.split('-').map(Number);
  const [calYear, setCalYear] = useState(initYear);
  const [calMonth, setCalMonth] = useState(initMonth - 1);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);

  const myRecords = useMemo(() => {
    if (!currentUser) return [];
    return records.filter((r) => r.memberId === currentUser.id);
  }, [currentUser, records]);

  const recordByDate = useMemo(() => {
    const map = new Map<string, (typeof myRecords)[number]>();
    for (const r of myRecords) map.set(r.date, r);
    return map;
  }, [myRecords]);

  const stats = useMemo(
    () =>
      calculateMemberStats(
        myRecords,
        attendanceConfig.trackingStartDate,
        todayIso
      ),
    [myRecords, attendanceConfig.trackingStartDate, todayIso]
  );

  const personalTrend: DailyAttendancePoint[] = useMemo(() => {
    const dateList = getDatesInRange(todayIso, 30);
    return dateList.map((date) => {
      const rec = recordByDate.get(date);
      if (!rec) {
        return {
          date,
          label: formatShortChartDate(date),
          present: 0,
          absent: 0,
          leave: 0,
          unrecorded: 1,
          totalActive: 1,
          percentage: null,
          statusLabel: 'No record',
        };
      }
      const s = getFinalStatus(rec);
      return {
        date,
        label: formatShortChartDate(date),
        present: s === 'P' ? 1 : 0,
        absent: s === 'A' ? 1 : 0,
        leave: s === 'L' ? 1 : 0,
        unrecorded: 0,
        totalActive: 1,
        percentage: s === 'P' ? 100 : s === 'L' ? 50 : 0,
        statusLabel: formatAttendanceStatus(s),
      };
    });
  }, [recordByDate, todayIso]);

  const calendarCells = useMemo(
    () => getCalendarCells(calYear, calMonth),
    [calYear, calMonth]
  );

  const monthHeading = new Date(Date.UTC(calYear, calMonth, 1)).toLocaleDateString(
    'en-GB',
    { timeZone: 'UTC', month: 'long', year: 'numeric' }
  );

  const handlePrevMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  if (!currentUser) return null;

  const selectedRecord = recordByDate.get(selectedDate) ?? null;
  const isSelectedFuture = selectedDate > todayIso;
  const alreadyMarkedToday = recordByDate.has(todayIso);

  return (
    <div className="page-enter">
      {/* Header with ONE prominent Mark Attendance action (no repeated Theme/Account/Settings) */}
      <header className="page-header">
        <div className="page-header-copy">
          <span className="page-date-eyebrow">{formatLongDate()} (IST)</span>
          <h1>
            {getTimeGreeting()}, {currentUser.name}
          </h1>
          <p className="page-description">
            Personal attendance summary since{' '}
            {formatDisplayDate(attendanceConfig.trackingStartDate)} ({stats.elapsedDays}{' '}
            elapsed calendar days).
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => navigate('/mark')}
          >
            <MapPinCheck size={18} />
            {alreadyMarkedToday ? 'View Today’s Check-In' : 'Mark Attendance'}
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

      {/* Personal Stats */}
      <section className="stats-grid" aria-label="Personal attendance statistics">
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Attendance Percentage</span>
            <span className="stat-icon is-accent" aria-hidden="true">
              <Percent size={17} />
            </span>
          </div>
          <div className="stat-value">{stats.attendancePercentage.toFixed(1)}%</div>
          <p className="stat-meta">
            {stats.presentDays} present ÷ {stats.elapsedDays} elapsed days
          </p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Present Days</span>
            <span className="stat-icon is-present" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <div className="stat-value">{stats.presentDays}</div>
          <p className="stat-meta">Recorded final Present days</p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Absent Days</span>
            <span className="stat-icon is-absent" aria-hidden="true">
              <CalendarX size={17} />
            </span>
          </div>
          <div className="stat-value">{stats.absentDays}</div>
          <p className="stat-meta">Recorded final Absent days</p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Leave Days</span>
            <span className="stat-icon is-leave" aria-hidden="true">
              <Clock3 size={17} />
            </span>
          </div>
          <div className="stat-value">{stats.leaveDays}</div>
          <p className="stat-meta">Included in elapsed-day denominator</p>
        </article>
      </section>

      {/* Personal Activity Graph + Attendance Calendar */}
      <section className="overview-grid">
        <article className="card">
          <div className="card-header">
            <div className="card-header-copy">
              <h2>Personal Activity — Last 30 Days</h2>
              <p className="card-subtitle">
                Daily attendance status (Present = 100%, Leave = 50%, Absent = 0%)
              </p>
            </div>
          </div>
          <AttendanceChart data={personalTrend} mode="member" />
        </article>

        <article className="card">
          <div className="calendar-header">
            <button
              type="button"
              className="btn btn-secondary btn-icon btn-sm"
              aria-label="Previous month"
              onClick={handlePrevMonth}
            >
              <ChevronLeft size={16} />
            </button>
            <span className="calendar-month-label">{monthHeading}</span>
            <button
              type="button"
              className="btn btn-secondary btn-icon btn-sm"
              aria-label="Next month"
              onClick={handleNextMonth}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="calendar-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <div key={day} className="calendar-weekday">
                {day}
              </div>
            ))}
          </div>

          <div className="calendar-grid" role="grid" aria-label={monthHeading}>
            {calendarCells.map((isoDate, idx) => {
              if (!isoDate) {
                return <div key={`empty_${idx}`} className="calendar-cell is-empty" />;
              }
              const dayNum = Number(isoDate.split('-')[2]);
              const rec = recordByDate.get(isoDate);
              const isFuture = isoDate > todayIso;
              const isToday = isoDate === todayIso;
              const isSelected = isoDate === selectedDate;

              let stateClass = 'is-unrecorded';
              let codeLabel = '';
              if (isFuture) {
                stateClass = 'is-future';
              } else if (rec) {
                const s = getFinalStatus(rec);
                if (s === 'P') {
                  stateClass = 'is-present';
                  codeLabel = 'P';
                } else if (s === 'A') {
                  stateClass = 'is-absent';
                  codeLabel = 'A';
                } else {
                  stateClass = 'is-leave';
                  codeLabel = 'L';
                }
              }

              return (
                <button
                  key={isoDate}
                  type="button"
                  className={`calendar-cell ${stateClass} ${isToday ? 'is-today' : ''} ${
                    isSelected ? 'is-selected' : ''
                  }`}
                  aria-label={`${formatDisplayDate(isoDate)}: ${
                    isFuture
                      ? 'Future date'
                      : rec
                        ? formatAttendanceStatus(getFinalStatus(rec))
                        : 'No record'
                  }`}
                  onClick={() => setSelectedDate(isoDate)}
                >
                  <span>{dayNum}</span>
                  {codeLabel && <span className="calendar-code">{codeLabel}</span>}
                </button>
              );
            })}
          </div>

          <div className="calendar-legend">
            <span className="legend-item">
              <span className="legend-swatch is-present" /> Present
            </span>
            <span className="legend-item">
              <span className="legend-swatch is-absent" /> Absent
            </span>
            <span className="legend-item">
              <span className="legend-swatch is-leave" /> Leave
            </span>
            <span className="legend-item">
              <span className="legend-swatch is-unrecorded" /> No record
            </span>
            <span className="legend-item">
              <span className="legend-swatch is-future" /> Future
            </span>
          </div>

          <div
            style={{
              marginTop: 16,
              padding: 14,
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-card-muted)',
              border: '1px solid var(--border)',
              fontSize: '0.84rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: selectedRecord ? 8 : 2,
              }}
            >
              <strong>{formatDisplayDate(selectedDate)}</strong>
              {isSelectedFuture ? (
                <span className="badge badge-neutral">Future date</span>
              ) : (
                <AttendanceStatusBadge
                  status={selectedRecord ? getFinalStatus(selectedRecord) : null}
                />
              )}
            </div>

            {selectedRecord ? (
              <div style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                <div>
                  Status:{' '}
                  <strong>{formatAttendanceStatus(getFinalStatus(selectedRecord))}</strong>
                </div>
                {selectedRecord.adminOverride && (
                  <div style={{ marginTop: 4 }}>
                    Updated on {formatDateTime(selectedRecord.adminOverride.modifiedAt)}.
                  </div>
                )}
              </div>
            ) : (
              <p style={{ color: 'var(--text-muted)' }}>
                {isSelectedFuture
                  ? 'Future dates cannot have attendance records.'
                  : 'No attendance record for this date. Contact a Club Admin if you attended.'}
              </p>
            )}
          </div>
        </article>
      </section>
    </div>
  );
};
