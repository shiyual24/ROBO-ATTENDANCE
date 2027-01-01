import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  RotateCcw,
  Search,
  ShieldPlus,
  UserMinus,
  X,
} from 'lucide-react';
import {
  ACADEMIC_YEARS,
  BRANCHES,
  formatAcademicYear,
  getInitials,
} from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type {
  AcademicYear,
  AccountStatus,
  AppRole,
  Branch,
  MemberAccount,
} from '../types/models.ts';
import {
  calculateMemberStats,
  canPromoteToAdmin,
  canRequestAdmin,
  isAccountActive,
} from '../utils/attendanceLogic.ts';
import { formatDateTime, formatDisplayDate, getTodayIsoDate } from '../utils/dateUtils.ts';
import { Modal } from '../components/ui/Modal.tsx';
import { AccountStatusBadge } from '../components/ui/StatusBadge.tsx';

type DirectoryTab = 'active' | 'pending' | 'inactive';

export const ClubPeoplePage: React.FC = () => {
  const {
    currentUser,
    members,
    records,
    attendanceConfig,
    approvePendingAccount,
    declinePendingAccount,
    promoteMemberToAdmin,
    deactivateAccount,
    archiveAccount,
    reactivateAccount,
  } = useApp();
  const { showToast } = useToast();
  const todayIso = getTodayIsoDate();

  const isAdmin = currentUser?.role === 'admin';

  const [adminTab, setAdminTab] = useState<DirectoryTab>('active');
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<Branch | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<AcademicYear | 'all'>('all');
  const [roleFilter, setRoleFilter] = useState<AppRole | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AccountStatus | 'all'>('all');

  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'promote' | 'deactivate' | 'archive' | 'decline' | 'reactivate';
    member: MemberAccount;
  } | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let inactive = 0;
    for (const m of members) {
      if (isAccountActive(m.status)) active++;
      else if (m.status === 'pending') pending++;
      else inactive++;
    }
    return { active, pending, inactive };
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members
      .filter((m) => {
        if (isAdmin) {
          if (adminTab === 'active' && !isAccountActive(m.status)) return false;
          if (adminTab === 'pending' && m.status !== 'pending') return false;
          if (
            adminTab === 'inactive' &&
            m.status !== 'deactivated' &&
            m.status !== 'archived'
          ) {
            return false;
          }
        }
        if (branchFilter !== 'all' && m.branch !== branchFilter) return false;
        if (yearFilter !== 'all' && m.academicYear !== yearFilter) return false;
        if (roleFilter !== 'all' && m.role !== roleFilter) return false;
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        if (q) {
          return (
            m.name.toLowerCase().includes(q) ||
            m.email.toLowerCase().includes(q) ||
            m.rollNumber.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [members, isAdmin, adminTab, branchFilter, yearFilter, roleFilter, statusFilter, search]);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) ?? null,
    [members, selectedMemberId]
  );

  const selectedStats = useMemo(() => {
    if (!selectedMember) return null;
    const memberRecords = records.filter((r) => r.memberId === selectedMember.id);
    return calculateMemberStats(
      memberRecords,
      attendanceConfig.trackingStartDate,
      todayIso
    );
  }, [selectedMember, records, attendanceConfig.trackingStartDate, todayIso]);

  const handleApprove = async (member: MemberAccount, asAdmin: boolean) => {
    const res = await approvePendingAccount(member.id, asAdmin);
    showToast({
      type: res.ok ? 'success' : 'error',
      title: res.ok ? 'Account approved' : 'Action failed',
      message: res.message,
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const { type, member } = confirmAction;
    let res = { ok: false, message: '' };
    if (type === 'promote') res = await promoteMemberToAdmin(member.id);
    else if (type === 'deactivate') res = await deactivateAccount(member.id);
    else if (type === 'archive') res = await archiveAccount(member.id);
    else if (type === 'decline') res = await declinePendingAccount(member.id);
    else if (type === 'reactivate') res = await reactivateAccount(member.id);

    showToast({
      type: res.ok ? 'success' : 'error',
      title: res.ok ? 'Account updated' : 'Action failed',
      message: res.message,
    });
    setConfirmAction(null);
  };

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Club People</h1>
          <p className="page-description">
            {isAdmin
              ? 'Manage registered Robotics Club accounts, review Admin access requests, and archive graduated members without losing attendance history.'
              : 'View registered Robotics Club members and Admins. Click any account to inspect profile details.'}
          </p>
        </div>
      </header>

      <section className="card">
        {isAdmin && (
          <div style={{ marginBottom: 16 }}>
            <div className="segmented" role="tablist" aria-label="Account view">
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === 'active'}
                className={`segmented-item ${adminTab === 'active' ? 'is-active' : ''}`}
                onClick={() => {
                  setAdminTab('active');
                  setStatusFilter('all');
                }}
              >
                Active Accounts
                <span className="segmented-count">{counts.active}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === 'pending'}
                className={`segmented-item ${adminTab === 'pending' ? 'is-active' : ''}`}
                onClick={() => {
                  setAdminTab('pending');
                  setStatusFilter('all');
                }}
              >
                Pending Requests
                <span className="segmented-count">{counts.pending}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === 'inactive'}
                className={`segmented-item ${adminTab === 'inactive' ? 'is-active' : ''}`}
                onClick={() => {
                  setAdminTab('inactive');
                  setStatusFilter('all');
                }}
              >
                Deactivated &amp; Archived
                <span className="segmented-count">{counts.inactive}</span>
              </button>
            </div>
          </div>
        )}

        <div className="toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} />
            <input
              type="search"
              className="input"
              placeholder="Search name, email, or roll number..."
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

          <select
            className="select toolbar-select"
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as AppRole | 'all')}
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="member">Member</option>
          </select>

          {!isAdmin && (
            <select
              className="select toolbar-select"
              aria-label="Filter by account status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as AccountStatus | 'all')
              }
            >
              <option value="all">All Statuses</option>
              <option value="active_admin">Active Admin</option>
              <option value="active_member">Active Member</option>
              <option value="pending">Pending</option>
              <option value="deactivated">Deactivated</option>
              <option value="archived">Archived</option>
            </select>
          )}
        </div>

        {filteredMembers.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No accounts found</p>
            <p className="empty-state-text">
              {isAdmin && adminTab === 'pending'
                ? 'There are currently no pending Admin access requests.'
                : 'No club accounts match the selected search or filter criteria.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="table-wrap desktop-table-only">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Roll No.</th>
                    <th>Branch</th>
                    <th>Year</th>
                    <th>Role</th>
                    <th>Registered</th>
                    <th>Status</th>
                    {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.map((member) => {
                    const isSelf = member.id === currentUser?.id;
                    return (
                      <tr
                        key={member.id}
                        className="is-clickable"
                        onClick={() => setSelectedMemberId(member.id)}
                      >
                        <td>
                          <div className="person-cell">
                            <span className="avatar avatar-sm" aria-hidden="true">
                              {getInitials(member.name)}
                            </span>
                            <div>
                              <div className="person-cell-name">
                                {member.name}
                                {isSelf && (
                                  <span
                                    style={{
                                      marginLeft: 6,
                                      fontSize: '0.72rem',
                                      color: 'var(--text-muted)',
                                    }}
                                  >
                                    (You)
                                  </span>
                                )}
                              </div>
                              <div className="person-cell-sub">{member.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="tabular-nums">{member.rollNumber}</td>
                        <td>{member.branch}</td>
                        <td>{formatAcademicYear(member.academicYear)}</td>
                        <td style={{ textTransform: 'capitalize' }}>
                          {member.role}
                          {member.requestedAdmin && member.status === 'pending' && (
                            <div className="person-cell-sub">Requested Admin</div>
                          )}
                        </td>
                        <td className="tabular-nums">
                          {formatDisplayDate(member.joinedDate)}
                        </td>
                        <td>
                          <AccountStatusBadge status={member.status} />
                        </td>
                        {isAdmin && (
                          <td
                            style={{ textAlign: 'right' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              {member.status === 'pending' && (
                                <>
                                  {member.requestedAdmin &&
                                    canRequestAdmin(member.academicYear) && (
                                      <button
                                        type="button"
                                        className="btn btn-present btn-sm"
                                        onClick={() => handleApprove(member, true)}
                                      >
                                        <Check size={13} />
                                        Approve Admin
                                      </button>
                                    )}
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => handleApprove(member, false)}
                                  >
                                    Approve Member
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-icon btn-sm"
                                    title="Decline request"
                                    aria-label={`Decline ${member.name}`}
                                    onClick={() =>
                                      setConfirmAction({ type: 'decline', member })
                                    }
                                  >
                                    <X size={14} />
                                  </button>
                                </>
                              )}

                              {isAccountActive(member.status) && !isSelf && (
                                <>
                                  {canPromoteToAdmin(member) && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      title="Promote to Admin (3rd/4th year eligible)"
                                      onClick={() =>
                                        setConfirmAction({ type: 'promote', member })
                                      }
                                    >
                                      <ShieldPlus size={14} />
                                      Promote
                                    </button>
                                  )}
                                  {!member.isCredentialAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-icon btn-sm"
                                        title="Archive graduated member"
                                        aria-label={`Archive ${member.name}`}
                                        onClick={() =>
                                          setConfirmAction({ type: 'archive', member })
                                        }
                                      >
                                        <Archive size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-icon btn-sm"
                                        style={{ color: 'var(--status-absent)' }}
                                        title="Deactivate account"
                                        aria-label={`Deactivate ${member.name}`}
                                        onClick={() =>
                                          setConfirmAction({
                                            type: 'deactivate',
                                            member,
                                          })
                                        }
                                      >
                                        <UserMinus size={15} />
                                      </button>
                                    </>
                                  )}
                                </>
                              )}

                              {(member.status === 'deactivated' ||
                                member.status === 'archived') && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() =>
                                    setConfirmAction({ type: 'reactivate', member })
                                  }
                                >
                                  <RotateCcw size={13} />
                                  Reactivate
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mobile-cards-list">
              {filteredMembers.map((member) => {
                const isSelf = member.id === currentUser?.id;
                return (
                  <div
                    className="mobile-record-card"
                    key={member.id}
                    onClick={() => setSelectedMemberId(member.id)}
                  >
                    <div className="mobile-record-head">
                      <div className="person-cell" style={{ minWidth: 0 }}>
                        <span className="avatar avatar-sm" aria-hidden="true">
                          {getInitials(member.name)}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="person-cell-name">{member.name}</div>
                          <div className="person-cell-sub">{member.email}</div>
                        </div>
                      </div>
                      <AccountStatusBadge status={member.status} />
                    </div>
                    <div className="mobile-record-grid">
                      <div className="mobile-record-kv">
                        <span>Roll No.</span>
                        {member.rollNumber}
                      </div>
                      <div className="mobile-record-kv">
                        <span>Role</span>
                        <span style={{ textTransform: 'capitalize' }}>
                          {member.role}
                        </span>
                      </div>
                      <div className="mobile-record-kv">
                        <span>Branch</span>
                        {member.branch}
                      </div>
                      <div className="mobile-record-kv">
                        <span>Year</span>
                        {formatAcademicYear(member.academicYear)}
                      </div>
                    </div>

                    {isAdmin && (
                      <div
                        style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {member.status === 'pending' && (
                          <>
                            {member.requestedAdmin &&
                              canRequestAdmin(member.academicYear) && (
                                <button
                                  type="button"
                                  className="btn btn-present btn-sm"
                                  onClick={() => handleApprove(member, true)}
                                >
                                  Approve Admin
                                </button>
                              )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleApprove(member, false)}
                            >
                              Approve Member
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                setConfirmAction({ type: 'decline', member })
                              }
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {isAccountActive(member.status) && !isSelf && (
                          <>
                            {canPromoteToAdmin(member) && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() =>
                                  setConfirmAction({ type: 'promote', member })
                                }
                              >
                                Promote
                              </button>
                            )}
                            {!member.isCredentialAdmin && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() =>
                                    setConfirmAction({ type: 'archive', member })
                                  }
                                >
                                  Archive
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() =>
                                    setConfirmAction({ type: 'deactivate', member })
                                  }
                                >
                                  Deactivate
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {(member.status === 'deactivated' ||
                          member.status === 'archived') && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              setConfirmAction({ type: 'reactivate', member })
                            }
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Member Profile Modal */}
      <Modal
        open={Boolean(selectedMember)}
        title="Member Profile"
        subtitle={selectedMember ? selectedMember.email : undefined}
        onClose={() => setSelectedMemberId(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSelectedMemberId(null)}
          >
            Close
          </button>
        }
      >
        {selectedMember && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span className="avatar avatar-lg" aria-hidden="true">
                {getInitials(selectedMember.name)}
              </span>
              <div>
                <h3>{selectedMember.name}</h3>
                <div style={{ marginTop: 4, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <AccountStatusBadge status={selectedMember.status} />
                  {selectedMember.isCredentialAdmin && (
                    <span className="badge badge-neutral">Credential Admin</span>
                  )}
                </div>
              </div>
            </div>

            <div className="detail-grid">
              <div className="detail-item">
                <span className="detail-label">Roll Number</span>
                <span className="detail-value tabular-nums">
                  {selectedMember.rollNumber}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Application Role</span>
                <span className="detail-value" style={{ textTransform: 'capitalize' }}>
                  {selectedMember.role}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Branch</span>
                <span className="detail-value">{selectedMember.branch}</span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Academic Year</span>
                <span className="detail-value">
                  {formatAcademicYear(selectedMember.academicYear)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Registration Date</span>
                <span className="detail-value">
                  {formatDisplayDate(selectedMember.joinedDate)}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Attendance Recorded</span>
                <span className="detail-value tabular-nums">
                  {selectedStats
                    ? `${selectedStats.attendancePercentage.toFixed(1)}% (${selectedStats.recordedDays} days)`
                    : '—'}
                </span>
              </div>
            </div>

            {selectedMember.statusChangedAt && (
              <p className="field-hint">
                Status last updated on {formatDateTime(selectedMember.statusChangedAt)}
                {selectedMember.statusChangedBy
                  ? ` by ${selectedMember.statusChangedBy}`
                  : ''}
                . Historical attendance records remain preserved.
              </p>
            )}
          </>
        )}
      </Modal>

      {/* Admin Action Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'promote'
            ? 'Promote to Admin'
            : confirmAction?.type === 'deactivate'
              ? 'Deactivate Account'
              : confirmAction?.type === 'archive'
                ? 'Archive Graduated Member'
                : confirmAction?.type === 'decline'
                  ? 'Decline Pending Request'
                  : 'Reactivate Account'
        }
        onClose={() => setConfirmAction(null)}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${
                confirmAction?.type === 'deactivate' ||
                confirmAction?.type === 'decline'
                  ? 'btn-danger'
                  : 'btn-primary'
              }`}
              onClick={executeConfirmedAction}
            >
              Confirm
            </button>
          </>
        }
      >
        {confirmAction && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            {confirmAction.type === 'promote' && (
              <>
                Grant Admin permissions to <strong>{confirmAction.member.name}</strong> (
                {formatAcademicYear(confirmAction.member.academicYear)})? They will gain
                access to Manual Attendance, Attendance Export, and Club People
                management.
              </>
            )}
            {confirmAction.type === 'deactivate' && (
              <>
                Deactivate <strong>{confirmAction.member.name}</strong>? Application
                access will be revoked immediately. All historical attendance records will
                be preserved.
              </>
            )}
            {confirmAction.type === 'archive' && (
              <>
                Archive <strong>{confirmAction.member.name}</strong> as a graduated
                member? Login access will be revoked while keeping all historical
                attendance records available in exports.
              </>
            )}
            {confirmAction.type === 'decline' && (
              <>
                Decline the pending access request from{' '}
                <strong>{confirmAction.member.name}</strong>? The account will be marked
                deactivated.
              </>
            )}
            {confirmAction.type === 'reactivate' && (
              <>
                Reactivate <strong>{confirmAction.member.name}</strong> as an Active
                Member? They will regain member access with their historical records
                intact.
              </>
            )}
          </p>
        )}
      </Modal>
    </div>
  );
};
