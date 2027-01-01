import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Info,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Shield,
  Sun,
} from 'lucide-react';
import { CLUB_CONFIG } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { ThemePreference } from '../types/models.ts';

export const SettingsPage: React.FC = () => {
  const {
    isLiveBackend,
    currentUser,
    notifications,
    updateNotifications,
    changePassword,
    logout,
  } = useApp();
  const { preference, resolvedTheme, setPreference } = useTheme();
  const { showToast } = useToast();

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState('');

  if (!currentUser) return null;

  const themeChoices: Array<{
    value: ThemePreference;
    label: string;
    icon: React.ReactNode;
  }> = [
    { value: 'light', label: 'Light', icon: <Sun size={18} /> },
    { value: 'dark', label: 'Dark', icon: <Moon size={18} /> },
    { value: 'system', label: 'System', icon: <Monitor size={18} /> },
  ];

  const handleToggle = (key: keyof typeof notifications, label: string) => {
    const next = { ...notifications, [key]: !notifications[key] };
    updateNotifications(next);
    showToast({
      type: 'info',
      title: 'Preference saved',
      message: `${label} ${next[key] ? 'enabled' : 'disabled'} locally.`,
    });
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    if (newPwd.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New passwords do not match.');
      return;
    }
    const res = await changePassword(currentPwd, newPwd);
    if (!res.ok) {
      setPwdError(res.message);
      return;
    }
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    showToast({
      type: 'success',
      title: 'Password updated',
      message: res.message,
    });
  };

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Settings</h1>
          <p className="page-description">
            Manage appearance, notification preferences, account security, and club
            information.
          </p>
        </div>
      </header>

      <div className="settings-grid">
        {/* Theme Settings */}
        <section className="card">
          <div className="card-header">
            <div className="card-header-copy">
              <h2>Appearance</h2>
              <p className="card-subtitle">
                Active theme: {resolvedTheme === 'dark' ? 'Dark' : 'Light'}
                {preference === 'system' ? ' (following system)' : ''}
              </p>
            </div>
          </div>

          <div className="theme-options-grid" role="radiogroup" aria-label="Theme">
            {themeChoices.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={preference === opt.value}
                className={`theme-option ${preference === opt.value ? 'is-active' : ''}`}
                onClick={() => {
                  setPreference(opt.value);
                  showToast({
                    type: 'info',
                    title: 'Theme updated',
                    message: `Theme preference set to ${opt.label}.`,
                  });
                }}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Notification Preferences */}
        <section className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Bell size={18} style={{ color: 'var(--accent)' }} />
              <div className="card-header-copy">
                <h2>Notification Preferences</h2>
                <p className="card-subtitle">
                  {isLiveBackend
                    ? 'Saved to your account in Supabase'
                    : 'Saved locally in browser storage'}
                </p>
              </div>
            </div>
          </div>

          <div>
            <div className="switch-row">
              <div className="switch-copy">
                <span className="switch-title">Attendance reminders</span>
                <span className="switch-desc">
                  Remind before the daily club attendance window closes.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifications.attendanceReminders}
                className={`switch-btn ${
                  notifications.attendanceReminders ? 'is-checked' : ''
                }`}
                onClick={() =>
                  handleToggle('attendanceReminders', 'Attendance reminders')
                }
              />
            </div>

            {currentUser.role === 'admin' && (
              <div className="switch-row">
                <div className="switch-copy">
                  <span className="switch-title">Admin approval alerts</span>
                  <span className="switch-desc">
                    Highlight pending 3rd and 4th year Admin access requests.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifications.adminApprovalAlerts}
                  className={`switch-btn ${
                    notifications.adminApprovalAlerts ? 'is-checked' : ''
                  }`}
                  onClick={() =>
                    handleToggle('adminApprovalAlerts', 'Admin approval alerts')
                  }
                />
              </div>
            )}

            <div className="switch-row">
              <div className="switch-copy">
                <span className="switch-title">Account status updates</span>
                <span className="switch-desc">
                  Notify when role or attendance override changes are logged.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifications.accountUpdates}
                className={`switch-btn ${
                  notifications.accountUpdates ? 'is-checked' : ''
                }`}
                onClick={() => handleToggle('accountUpdates', 'Account status updates')}
              />
            </div>
          </div>
        </section>

        {/* Password Management */}
        <section className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <KeyRound size={18} style={{ color: 'var(--accent)' }} />
              <div className="card-header-copy">
                <h2>Password Management</h2>
                <p className="card-subtitle">Update your sign-in password</p>
              </div>
            </div>
          </div>

          <form
            onSubmit={handlePasswordSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            {pwdError && (
              <div className="callout callout-absent" style={{ padding: '9px 12px' }}>
                {pwdError}
              </div>
            )}
            <div className="field">
              <label className="field-label" htmlFor="pwd-current">
                Current password
              </label>
              <input
                id="pwd-current"
                type="password"
                className="input"
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pwd-new">
                New password
              </label>
              <input
                id="pwd-new"
                type="password"
                className="input"
                placeholder="Minimum 8 characters"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pwd-confirm">
                Confirm new password
              </label>
              <input
                id="pwd-confirm"
                type="password"
                className="input"
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                required
              />
            </div>
            <div>
              <button type="submit" className="btn btn-primary">
                Update Password
              </button>
            </div>
          </form>
        </section>

        {/* Privacy, Club Info, About & Logout */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Shield size={18} style={{ color: 'var(--accent)' }} />
                <h2>Privacy &amp; Security</h2>
              </div>
            </div>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              Location permission is requested only once when a member clicks{' '}
              <strong>Mark Attendance</strong>. Coordinates are never tracked in the
              background. Historical attendance records are retained for audit integrity
              even if an account is deactivated or archived.
            </p>
          </section>

          <section className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Building2 size={18} style={{ color: 'var(--accent)' }} />
                <h2>Club Information &amp; Contact</h2>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.86rem' }}>
              <div>
                <strong>{CLUB_CONFIG.clubName}</strong> — {CLUB_CONFIG.institutionName}
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                {CLUB_CONFIG.labLocationName}
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                Email: {CLUB_CONFIG.contactEmail}
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                Phone: {CLUB_CONFIG.contactPhone}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Info size={18} style={{ color: 'var(--accent)' }} />
                <h2>About the Application</h2>
              </div>
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Robotics Club Attendance Management System v{CLUB_CONFIG.appVersion}.{' '}
              {isLiveBackend
                ? 'Connected to Supabase Auth, PostgreSQL (with RLS), and Edge Functions.'
                : 'Running in local preview mode without storing passwords in localStorage.'}
            </p>
            <div
              style={{
                marginTop: 16,
                paddingTop: 16,
                borderTop: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Signed in as {currentUser.email}
              </span>
              <button type="button" className="btn btn-danger" onClick={logout}>
                <LogOut size={16} />
                Log out
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
