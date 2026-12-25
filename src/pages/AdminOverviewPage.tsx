import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Clock3,
  Info,
  Percent,
  Search,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  ACADEMIC_YEARS,
  BRANCHES,
  formatAcademicYear,
  getInitials,
} from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { getSheetsIntegrationStatus } from '../services/googleSheetsService.ts';
import type { AcademicYear, Branch } from '../types/models.ts';
import {
  buildDailyTrendSeries,
  calculateClubOverviewStats,
  calculateMemberStats,
  isAccountActive,
} from '../utils/attendanceLogic.ts';
import {
  formatDisplayDate,
  formatLongDate,
  getTimeGreeting,
  getTodayIsoDate,
} from '../utils/dateUtils.ts';
import { AttendanceChart } from '../components/ui/AttendanceChart.tsx';
import { AccountStatusBadge } from '../components/ui/StatusBadge.tsx';

type SortKey = 'name' | 'rollNumber' | 'branch' | 'academicYear' | 'attendance' | 'status';

export const AdminOverviewPage: React.FC = () => {
  const { currentUser, members, records, attendanceConfig } = useApp();
  const todayIso = getTodayIsoDate();
  const syncStatus = getSheetsIntegrationStatus();

  const [showRemaining, setShowRemaining] = useState(false);

  // Table filter & sort state
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<Branch | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<AcademicYear | 'all'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('attendance');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const clubStats = useMemo(
    () =>
      calculateClubOverviewStats(
        members,
        records,
        attendanceConfig.trackingStartDate,
        todayIso
      ),
    [members, records, attendanceConfig.trackingStartDate, todayIso]
  );

  const last30Trend = useMemo(
    () => buildDailyTrendSeries(members, records, todayIso, 30),
    [members, records, todayIso]
  );

  const memberRows = useMemo(() => {
    const grouped = new Map<string, typeof records>();
    for (const r of records) {
      const list = grouped.get(r.memberId);
      if (list) list.push(r);
      else grouped.set(r.memberId, [r]);
    }
    return members
      .filter((m) => isAccountActive(m.status))
      .map((m) => ({
        member: m,
        stats: calculateMemberStats(
          grouped.get(m.id) ?? [],
          attendanceConfig.trackingStartDate,
          todayIso
        ),
      }));
  }, [members, records, attendanceConfig.trackingStartDate, todayIso]);

  const rankedActive = useMemo(
    () =>
      memberRows
        .slice()
        .sort(
          (a, b) =>
            b.stats.attendancePercentage - a.stats.attendancePercentage ||
            b.stats.presentDays - a.stats.presentDays ||
            a.member.name.localeCompare(b.member.name)
        ),
    [memberRows]
  );

  const topFive = rankedActive.slice(0, 5);
  const remainingRanked = rankedActive.slice(5);

  const filteredTableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memberRows
      .filter(({ member }) => {
        if (branchFilter !== 'all' && member.branch !== branchFilter) return false;
        if (yearFilter !== 'all' && member.academicYear !== yearFilter) return false;
        if (q) {
          return (
            member.name.toLowerCase().includes(q) ||
            member.rollNumber.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        switch (sortKey) {
          case 'name':
            cmp = a.member.name.localeCompare(b.member.name);
            break;
          case 'rollNumber':
            cmp = a.member.rollNumber.localeCompare(b.member.rollNumber);
            break;
          case 'branch':
            cmp = a.member.branch.localeCompare(b.member.branch);
            break;
          case 'academicYear':
            cmp = a.member.academicYear - b.member.academicYear;
            break;
          case 'attendance':
            cmp = a.stats.attendancePercentage - b.stats.attendancePercentage;
            break;
          case 'status':
            cmp = a.member.status.localeCompare(b.member.status);
            break;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [memberRows, search, branchFilter, yearFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'attendance' ? 'desc' : 'asc');
    }
  };

  if (!currentUser) return null;

  return (
    <div className="page-enter">
      {/* Header — clean, no duplicated Theme/Account/Settings/Logout controls */}
      <header className="page-header">
        <div className="page-header-copy">
          <span className="page-date-eyebrow">{formatLongDate()} (IST)</span>
          <h1>
            {getTimeGreeting()}, {currentUser.name}
          </h1>
          <p className="page-description">
            Club attendance overview calculated from final attendance records since{' '}
            {formatDisplayDate(attendanceConfig.trackingStartDate)} ({clubStats.elapsedDays}{' '}
            elapsed calendar days).
          </p>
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

      {/* A. Main Statistics (5 spreadsheet-backed KPIs accounting for leave) */}
      <section className="stats-grid stats-grid-5" aria-label="Club attendance statistics">
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Total Active Members</span>
            <span className="stat-icon is-accent" aria-hidden="true">
              <Users size={17} />
            </span>
          </div>
          <div className="stat-value">{clubStats.totalActiveMembers}</div>
          <p className="stat-meta">Active Member &amp; Admin accounts</p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Present Today</span>
            <span className="stat-icon is-present" aria-hidden="true">
              <UserCheck size={17} />
            </span>
          </div>
          <div className="stat-value">{clubStats.presentToday}</div>
          <p className="stat-meta">
            {clubStats.unrecordedToday > 0
              ? `${clubStats.unrecordedToday} unrecorded today`
              : 'All active members recorded'}
          </p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Absent Today</span>
            <span className="stat-icon is-absent" aria-hidden="true">
              <UserX size={17} />
            </span>
          </div>
          <div className="stat-value">{clubStats.absentToday}</div>
          <p className="stat-meta">Excludes members on leave</p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Leave Today</span>
            <span className="stat-icon is-leave" aria-hidden="true">
              <Clock3 size={17} />
            </span>
          </div>
          <div className="stat-value">{clubStats.leaveToday}</div>
          <p className="stat-meta">Approved leave entries today</p>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Daily Attendance %</span>
            <span className="stat-icon is-accent" aria-hidden="true">
              <Percent size={17} />
            </span>
          </div>
          <div className="stat-value">{clubStats.dailyPercentage.toFixed(1)}%</div>
          <p className="stat-meta">
            {clubStats.presentToday} / {clubStats.eligibleToday} eligible today
          </p>
        </article>
      </section>

      {/* B. Last 30 Days Activity + C. Most Active Members */}
      <section className="overview-grid">
        <article className="card">
          <div className="card-header">
            <div className="card-header-copy">
              <h2>Last 30 Days Activity</h2>
              <p className="card-subtitle">
                Daily present count, absent count, and club attendance percentage
              </p>
            </div>
          </div>
          <AttendanceChart data={last30Trend} mode="club" />
        </article>

        <article className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div className="card-header-copy">
              <h2>Most Active Members</h2>
              <p className="card-subtitle">
                Top 5 members ranked by attendance percentage
              </p>
            </div>
          </div>

          <div className="ranked-list">
            {topFive.map(({ member, stats }, index) => (
              <div className="ranked-item" key={member.id}>
                <div className="ranked-item-top">
                  <div className="ranked-identity">
                    <span className="rank-num">{index + 1}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="ranked-name">{member.name}</div>
                      <div className="ranked-sub tabular-nums">
                        {stats.presentDays} / {stats.elapsedDays} days present
                      </div>
                    </div>
                  </div>
                  <span className="ranked-pct">
                    {stats.attendancePercentage.toFixed(1)}%
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${stats.attendancePercentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {remainingRanked.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm btn-full"
                aria-expanded={showRemaining}
                onClick={() => setShowRemaining((v) => !v)}
              >
                {showRemaining ? (
                  <>
                    Hide remaining members <ChevronUp size={14} />
                  </>
                ) : (
                  <>
                    Show remaining ({remainingRanked.length}) <ChevronDown size={14} />
                  </>
                )}
              </button>

              {showRemaining && (
                <div className="ranked-more-scroll">
                  {remainingRanked.map(({ member, stats }, idx) => (
                    <div className="ranked-item" key={member.id}>
                      <div className="ranked-item-top">
                        <div className="ranked-identity">
                          <span className="rank-num is-muted">{idx + 6}</span>
                          <div style={{ minWidth: 0 }}>
                            <div className="ranked-name">{member.name}</div>
                            <div className="ranked-sub tabular-nums">
                              {stats.presentDays} / {stats.elapsedDays} days present
                            </div>
                          </div>
                        </div>
                        <span className="ranked-pct">
                          {stats.attendancePercentage.toFixed(1)}%
                        </span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${stats.attendancePercentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>
      </section>

      {/* D. Member Attendance Table */}
      <section className="card">
        <div className="card-header">
          <div className="card-header-copy">
            <h2>Member Attendance</h2>
            <p className="card-subtitle">
              {filteredTableRows.length} of {memberRows.length} active members shown
            </p>
          </div>
        </div>

        <div className="toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} />
            <input
              type="search"
              className="input"
              placeholder="Search by name or roll number..."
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
            aria-label="Filter by year"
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

        {filteredTableRows.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No matching members</p>
            <p className="empty-state-text">
              Adjust your search text or filter selections to view attendance records.
            </p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-table-only">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${sortKey === 'name' ? 'is-active' : ''}`}
                        onClick={() => toggleSort('name')}
                      >
                        Name <ArrowUpDown size={13} />
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${
                          sortKey === 'rollNumber' ? 'is-active' : ''
                        }`}
                        onClick={() => toggleSort('rollNumber')}
                      >
                        Roll Number <ArrowUpDown size={13} />
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${sortKey === 'branch' ? 'is-active' : ''}`}
                        onClick={() => toggleSort('branch')}
                      >
                        Branch <ArrowUpDown size={13} />
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${
                          sortKey === 'academicYear' ? 'is-active' : ''
                        }`}
                        onClick={() => toggleSort('academicYear')}
                      >
                        Year <ArrowUpDown size={13} />
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${
                          sortKey === 'attendance' ? 'is-active' : ''
                        }`}
                        onClick={() => toggleSort('attendance')}
                      >
                        Attendance <ArrowUpDown size={13} />
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`sort-btn ${sortKey === 'status' ? 'is-active' : ''}`}
                        onClick={() => toggleSort('status')}
                      >
                        Account Status <ArrowUpDown size={13} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTableRows.map(({ member, stats }) => (
                    <tr key={member.id}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar avatar-sm" aria-hidden="true">
                            {getInitials(member.name)}
                          </span>
                          <span className="person-cell-name">{member.name}</span>
                        </div>
                      </td>
                      <td className="tabular-nums">{member.rollNumber}</td>
                      <td>{member.branch}</td>
                      <td>{formatAcademicYear(member.academicYear)}</td>
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            minWidth: 120,
                          }}
                        >
                          <div className="progress-track" style={{ width: 64 }}>
                            <div
                              className="progress-fill"
                              style={{ width: `${stats.attendancePercentage}%` }}
                            />
                          </div>
                          <span className="tabular-nums" style={{ fontWeight: 600 }}>
                            {stats.attendancePercentage.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td>
                        <AccountStatusBadge status={member.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-list">
              {filteredTableRows.map(({ member, stats }) => (
                <div className="mobile-record-card" key={member.id}>
                  <div className="mobile-record-head">
                    <div className="person-cell" style={{ minWidth: 0 }}>
                      <span className="avatar avatar-sm" aria-hidden="true">
                        {getInitials(member.name)}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="person-cell-name">{member.name}</div>
                        <div className="person-cell-sub">{member.rollNumber}</div>
                      </div>
                    </div>
                    <AccountStatusBadge status={member.status} />
                  </div>
                  <div className="mobile-record-grid">
                    <div className="mobile-record-kv">
                      <span>Branch</span>
                      {member.branch}
                    </div>
                    <div className="mobile-record-kv">
                      <span>Year</span>
                      {formatAcademicYear(member.academicYear)}
                    </div>
                    <div className="mobile-record-kv" style={{ gridColumn: '1 / -1' }}>
                      <span>Attendance ({stats.attendancePercentage.toFixed(1)}%)</span>
                      <div className="progress-track" style={{ marginTop: 4 }}>
                        <div
                          className="progress-fill"
                          style={{ width: `${stats.attendancePercentage}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
