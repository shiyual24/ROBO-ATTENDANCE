import React from 'react';
import { Lock } from 'lucide-react';
import { formatAcademicYear, getInitials } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { formatDisplayDate } from '../utils/dateUtils.ts';
import { AccountStatusBadge } from '../components/ui/StatusBadge.tsx';

export const AccountPage: React.FC = () => {
  const { currentUser } = useApp();
  if (!currentUser) return null;

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Account</h1>
          <p className="page-description">
            Your registered Robotics Club profile and membership details.
          </p>
        </div>
      </header>

      <section className="card" style={{ maxWidth: 780 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            paddingBottom: 20,
            marginBottom: 20,
            borderBottom: '1px solid var(--border)',
            flexWrap: 'wrap',
          }}
        >
          <span className="avatar avatar-lg" aria-hidden="true">
            {getInitials(currentUser.name)}
          </span>
          <div style={{ flex: 1, minWidth: 180 }}>
            <h2>{currentUser.name}</h2>
            <p className="card-subtitle">{currentUser.email}</p>
          </div>
          <AccountStatusBadge status={currentUser.status} />
        </div>

        <div className="detail-grid">
          <div className="detail-item">
            <span className="detail-label">Name</span>
            <span className="detail-value">{currentUser.name}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Email</span>
            <span className="detail-value">{currentUser.email}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Roll Number</span>
            <span className="detail-value tabular-nums">{currentUser.rollNumber}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Branch</span>
            <span className="detail-value">{currentUser.branch}</span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Academic Year</span>
            <span className="detail-value">
              {formatAcademicYear(currentUser.academicYear)}
            </span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Application Role</span>
            <span className="detail-value" style={{ textTransform: 'capitalize' }}>
              {currentUser.role}
              {currentUser.isCredentialAdmin ? ' (Credential Admin)' : ''}
            </span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Account Status</span>
            <span className="detail-value" style={{ marginTop: 2 }}>
              <AccountStatusBadge status={currentUser.status} />
            </span>
          </div>
          <div className="detail-item">
            <span className="detail-label">Joined Date</span>
            <span className="detail-value">
              {formatDisplayDate(currentUser.joinedDate)}
            </span>
          </div>
        </div>

        <div className="callout" style={{ marginTop: 20 }}>
          <Lock size={16} style={{ color: 'var(--text-muted)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>
            Users cannot change their own application role. Role updates for eligible
            3rd and 4th year members are managed by existing Club Admins.
          </span>
        </div>
      </section>
    </div>
  );
};
