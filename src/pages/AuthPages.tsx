import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Cog,
  Info,
  Loader2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import {
  ACADEMIC_YEARS,
  BRANCHES,
  CLUB_CONFIG,
  formatAcademicYear,
  isValidRollNumber,
} from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { AcademicYear, Branch } from '../types/models.ts';
import { canRequestAdmin } from '../utils/attendanceLogic.ts';
import { formatDisplayDate } from '../utils/dateUtils.ts';
import { ThemeToggle } from '../components/ui/ThemeToggle.tsx';

type AuthScreen = 'login' | 'register' | 'reset' | 'pending';

export const AuthPages: React.FC = () => {
  const {
    isLiveBackend,
    login,
    register,
    resetPassword,
    pendingApprovalUser,
    clearPendingView,
  } = useApp();
  const { showToast } = useToast();

  const [screen, setScreen] = useState<AuthScreen>(
    pendingApprovalUser ? 'pending' : 'login'
  );

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  // Register form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regRoll, setRegRoll] = useState('');
  const [regBranch, setRegBranch] = useState<Branch>('CSE');
  const [regYear, setRegYear] = useState<AcademicYear>(1);
  const [requestAdmin, setRequestAdmin] = useState(false);
  const [regError, setRegError] = useState('');

  // Reset form state
  const [resetEmail, setResetEmail] = useState('');
  const [resetFeedback, setResetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const activeScreen: AuthScreen = pendingApprovalUser ? 'pending' : screen;
  const eligibleForAdmin = canRequestAdmin(regYear);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!loginEmail.trim() || !loginPassword) {
      setLoginError('Please enter both your email and password.');
      return;
    }
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
    }
    setSubmitting(true);
    submitTimerRef.current = window.setTimeout(() => {
      submitTimerRef.current = null;
      void (async () => {
        const result = await login(loginEmail, loginPassword);
        setSubmitting(false);
        if (!result.ok) {
          setLoginError(result.message);
          return;
        }
        if (result.isPending) {
          setScreen('pending');
          showToast({ type: 'info', title: 'Approval pending', message: result.message });
        } else {
          showToast({ type: 'success', title: 'Signed in', message: result.message });
        }
      })();
    }, 80);
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    if (!regName.trim() || regName.trim().length < 2) {
      setRegError('Please enter your full name.');
      return;
    }
    if (!regEmail.trim() || !regEmail.includes('@')) {
      setRegError('Please enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setRegError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirm) {
      setRegError('Passwords do not match.');
      return;
    }
    if (!isValidRollNumber(regRoll)) {
      setRegError(
        'Enter a valid college roll number (e.g. 25EUC00123 or 25/896).'
      );
      return;
    }

    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
    }
    setSubmitting(true);
    submitTimerRef.current = window.setTimeout(() => {
      submitTimerRef.current = null;
      void (async () => {
        const result = await register({
          name: regName,
          email: regEmail,
          password: regPassword,
          rollNumber: regRoll,
          branch: regBranch,
          academicYear: regYear,
          requestAdmin: eligibleForAdmin && requestAdmin,
        });
        setSubmitting(false);
        if (!result.ok) {
          setRegError(result.message);
          return;
        }
        if (result.isPending) {
          setScreen('pending');
          showToast({ type: 'info', title: 'Request submitted', message: result.message });
        } else {
          showToast({ type: 'success', title: 'Account created', message: result.message });
        }
      })();
    }, 80);
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resetPassword(resetEmail);
    setResetFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const fillDevAccount = (email: string) => {
    setLoginEmail(email);
    setLoginPassword('Password@123');
    setLoginError('');
  };

  return (
    <div className="auth-shell">
      <header className="auth-topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <Cog size={18} strokeWidth={2.2} />
          </div>
          <div className="brand-text">
            <span className="brand-name">{CLUB_CONFIG.clubName}</span>
            <span className="brand-subtitle">Attendance Management System</span>
          </div>
        </div>
        {/* Theme control available before sign-in; after sign-in it lives solely in Settings */}
        <ThemeToggle />
      </header>

      <main className="auth-center">
        {activeScreen === 'login' && (
          <section className="auth-card" aria-label="Sign in">
            <div style={{ marginBottom: 20 }}>
              <h1 style={{ fontSize: '1.35rem' }}>Sign in</h1>
              <p className="page-description" style={{ marginTop: 4 }}>
                Access the Robotics Club attendance portal.
              </p>
            </div>

            {loginError && (
              <div className="callout callout-absent" style={{ marginBottom: 16 }}>
                <AlertCircle size={16} />
                <span>{loginError}</span>
              </div>
            )}

            <form
              onSubmit={handleLogin}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div className="field">
                <label className="field-label" htmlFor="login-email">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  className="input"
                  autoComplete="email"
                  placeholder="name@robotics.edu"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <label className="field-label" htmlFor="login-password">
                    Password
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 'auto', padding: '2px 4px', fontSize: '0.78rem' }}
                    onClick={() => {
                      setResetEmail(loginEmail);
                      setResetFeedback(null);
                      setScreen('reset');
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-full btn-lg"
                disabled={submitting}
                style={{ marginTop: 4 }}
              >
                {submitting && <Loader2 size={16} className="spin" />}
                Sign in
              </button>
            </form>

            <p
              style={{
                textAlign: 'center',
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
                marginTop: 18,
              }}
            >
              New to the club?{' '}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{
                  height: 'auto',
                  padding: '0 2px',
                  color: 'var(--accent)',
                  fontWeight: 600,
                }}
                onClick={() => {
                  setRegError('');
                  setScreen('register');
                }}
              >
                Create an account
              </button>
            </p>

            {/* Shown strictly in local preview mode (hidden when live Supabase is connected) */}
            {!isLiveBackend && (
              <div className="demo-accounts-box">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: 'var(--text-muted)',
                }}
              >
                <Info size={13} />
                Local Preview Accounts (In-Memory Auth)
              </div>
              <p className="field-hint" style={{ marginTop: 3 }}>
                Passwords are kept strictly in memory — not stored in localStorage.
              </p>
              <div className="demo-account-list">
                <button
                  type="button"
                  className="demo-account-btn"
                  onClick={() => fillDevAccount('admin@robotics.edu')}
                >
                  <span>
                    <strong>Credential Admin</strong> · admin@robotics.edu
                  </span>
                  <span className="badge badge-accent">Admin</span>
                </button>
                <button
                  type="button"
                  className="demo-account-btn"
                  onClick={() => fillDevAccount('shiyual@robotics.edu')}
                >
                  <span>
                    <strong>Shiyual</strong> · shiyual@robotics.edu
                  </span>
                  <span className="badge badge-present">Member</span>
                </button>
                <button
                  type="button"
                  className="demo-account-btn"
                  onClick={() => fillDevAccount('pranav@robotics.edu')}
                >
                  <span>
                    <strong>Pranav</strong> · pranav@robotics.edu
                  </span>
                  <span className="badge badge-pending">Pending</span>
                </button>
                <button
                  type="button"
                  className="demo-account-btn"
                  onClick={() => fillDevAccount('karan@robotics.edu')}
                >
                  <span>
                    <strong>Karan</strong> · karan@robotics.edu
                  </span>
                  <span className="badge badge-neutral">Deactivated</span>
                </button>
              </div>
              </div>
            )}
          </section>
        )}

        {activeScreen === 'register' && (
          <section className="auth-card is-wide" aria-label="Create account">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginBottom: 12, marginLeft: -6 }}
              onClick={() => setScreen('login')}
            >
              <ArrowLeft size={15} />
              Back to sign in
            </button>

            <div style={{ marginBottom: 18 }}>
              <h1 style={{ fontSize: '1.35rem' }}>Create account</h1>
              <p className="page-description" style={{ marginTop: 4 }}>
                Register as a Robotics Club member. Role eligibility depends on your
                academic year.
              </p>
            </div>

            {regError && (
              <div className="callout callout-absent" style={{ marginBottom: 16 }}>
                <AlertCircle size={16} />
                <span>{regError}</span>
              </div>
            )}

            <form
              onSubmit={handleRegister}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div className="field">
                <label className="field-label" htmlFor="reg-name">
                  Full name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  className="input"
                  placeholder="Enter full name"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  required
                />
              </div>

              <div className="auth-form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="reg-email">
                    Email
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    className="input"
                    placeholder="you@robotics.edu"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="reg-roll">
                    Roll number
                  </label>
                  <input
                    id="reg-roll"
                    type="text"
                    className="input tabular-nums"
                    placeholder="e.g. 25EUC00123"
                    value={regRoll}
                    onChange={(e) => setRegRoll(e.target.value)}
                    required
                  />
                  <span className="field-hint">Format example: 25EUC----- or 25/896</span>
                </div>
              </div>

              <div className="auth-form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="reg-branch">
                    Branch
                  </label>
                  <select
                    id="reg-branch"
                    className="select"
                    value={regBranch}
                    onChange={(e) => setRegBranch(e.target.value as Branch)}
                  >
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="reg-year">
                    Academic year
                  </label>
                  <select
                    id="reg-year"
                    className="select"
                    value={regYear}
                    onChange={(e) => {
                      const yr = Number(e.target.value) as AcademicYear;
                      setRegYear(yr);
                      if (!canRequestAdmin(yr)) setRequestAdmin(false);
                    }}
                  >
                    {ACADEMIC_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {formatAcademicYear(y)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="auth-form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="reg-password">
                    Password
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    className="input"
                    placeholder="Minimum 8 characters"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="reg-confirm">
                    Confirm password
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    className="input"
                    placeholder="Repeat password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    required
                  />
                </div>
              </div>

              {eligibleForAdmin ? (
                <div className="callout callout-accent">
                  <ShieldCheck size={16} />
                  <div style={{ flex: 1 }}>
                    <label className="checkbox-row" style={{ color: 'inherit' }}>
                      <input
                        type="checkbox"
                        checked={requestAdmin}
                        onChange={(e) => setRequestAdmin(e.target.checked)}
                      />
                      <span>
                        <strong>Request Admin access</strong> — requires approval from an
                        existing Club Admin before sign-in is enabled.
                      </span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="callout">
                  <Info size={16} style={{ color: 'var(--text-muted)' }} />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    1st and 2nd year students register as Members. Admin access requests
                    are available from 3rd year onward.
                  </span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-full btn-lg"
                disabled={submitting}
              >
                {submitting && <Loader2 size={16} className="spin" />}
                {eligibleForAdmin && requestAdmin
                  ? 'Submit registration for approval'
                  : 'Create account'}
              </button>
            </form>
          </section>
        )}

        {activeScreen === 'reset' && (
          <section className="auth-card" aria-label="Forgot password">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginBottom: 12, marginLeft: -6 }}
              onClick={() => setScreen('login')}
            >
              <ArrowLeft size={15} />
              Back to sign in
            </button>

            <div style={{ marginBottom: 18 }}>
              <h1 style={{ fontSize: '1.35rem' }}>Forgot password</h1>
              <p className="page-description" style={{ marginTop: 4 }}>
                Enter your registered email address to request a password reset link.
              </p>
            </div>

            {resetFeedback && (
              <div
                className={`callout ${
                  resetFeedback.type === 'success' ? 'callout-present' : 'callout-absent'
                }`}
                style={{ marginBottom: 16 }}
              >
                {resetFeedback.type === 'success' ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <AlertCircle size={16} />
                )}
                <span>{resetFeedback.text}</span>
              </div>
            )}

            <form
              onSubmit={handleReset}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div className="field">
                <label className="field-label" htmlFor="reset-email">
                  Email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  className="input"
                  placeholder="name@robotics.edu"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="btn btn-primary btn-full btn-lg">
                Send reset request
              </button>
            </form>
          </section>
        )}

        {activeScreen === 'pending' && (
          <section className="auth-card" aria-label="Pending approval">
            <div className="mark-hero" style={{ padding: '8px 0 4px' }}>
              <div className="mark-emblem">
                <Clock size={28} />
              </div>
              <h1 style={{ fontSize: '1.3rem' }}>Pending Approval</h1>
              <p className="page-description" style={{ textAlign: 'center' }}>
                Your registration is awaiting review by an existing Robotics Club Admin.
                Sign-in will be enabled once approved.
              </p>
            </div>

            {pendingApprovalUser && (
              <div className="detail-grid" style={{ marginTop: 18 }}>
                <div className="detail-item">
                  <span className="detail-label">Name</span>
                  <span className="detail-value">{pendingApprovalUser.name}</span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Roll number</span>
                  <span className="detail-value tabular-nums">
                    {pendingApprovalUser.rollNumber}
                  </span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Branch</span>
                  <span className="detail-value">{pendingApprovalUser.branch}</span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Year</span>
                  <span className="detail-value">
                    {formatAcademicYear(pendingApprovalUser.academicYear)}
                  </span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Requested access</span>
                  <span className="detail-value">
                    {pendingApprovalUser.requestedAdmin ? 'Admin' : 'Member'}
                  </span>
                </div>
                <div className="detail-item">
                  <span className="detail-label">Submitted</span>
                  <span className="detail-value">
                    {formatDisplayDate(pendingApprovalUser.joinedDate)}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary btn-full btn-lg"
              style={{ marginTop: 20 }}
              onClick={() => {
                clearPendingView();
                setScreen('login');
              }}
            >
              <LogOut size={16} />
              Back to sign in
            </button>
          </section>
        )}
      </main>
    </div>
  );
};
