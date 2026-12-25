import React from 'react';
import { formatAccountStatus, formatAttendanceStatus } from '../../config/clubConfig.ts';
import type { AccountStatus, AttendanceStatus } from '../../types/models.ts';

export const AccountStatusBadge: React.FC<{ status: AccountStatus }> = ({ status }) => {
  const variant =
    status === 'active_admin'
      ? 'badge-accent'
      : status === 'active_member'
        ? 'badge-present'
        : status === 'pending'
          ? 'badge-pending'
          : 'badge-neutral';
  return (
    <span className={`badge ${variant}`}>
      <span className="badge-dot" aria-hidden="true" />
      {formatAccountStatus(status)}
    </span>
  );
};

export const AttendanceStatusBadge: React.FC<{
  status: AttendanceStatus | null;
  labelOverride?: string;
}> = ({ status, labelOverride }) => {
  if (!status) {
    return <span className="badge badge-neutral">Not Recorded</span>;
  }
  const variant =
    status === 'P' ? 'badge-present' : status === 'A' ? 'badge-absent' : 'badge-leave';
  return (
    <span className={`badge ${variant}`}>
      {labelOverride ?? formatAttendanceStatus(status)}
    </span>
  );
};
