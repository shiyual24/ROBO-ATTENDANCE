import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MapPinCheck,
  ShieldAlert,
} from 'lucide-react';
import { CLUB_CONFIG, formatAttendanceStatus } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { getSheetsIntegrationStatus } from '../services/googleSheetsService.ts';
import { getSingleShotLocation } from '../services/locationService.ts';
import {
  getFinalStatus,
  isWithinAttendanceHours,
  isWithinGeofence,
} from '../utils/attendanceLogic.ts';
import {
  formatDateTime,
  formatLongDate,
  formatTime24To12,
  getTodayIsoDate,
} from '../utils/dateUtils.ts';
import { AttendanceStatusBadge } from '../components/ui/StatusBadge.tsx';

type CheckState =
  | 'idle'
  | 'requesting'
  | 'checking'
  | 'success'
  | 'denied'
  | 'permission_denied'
  | 'unavailable'
  | 'network_error'
  | 'hours_closed';

export const MarkAttendancePage: React.FC = () => {
  const {
    isLiveBackend,
    currentUser,
    records,
    attendanceConfig,
    markGeofenceAttendance,
  } = useApp();
  const { showToast } = useToast();

  const todayIso = getTodayIsoDate();
  const withinHours = isWithinAttendanceHours(new Date(), attendanceConfig);
  const syncStatus = getSheetsIntegrationStatus();

  const [state, setState] = useState<CheckState>('idle');
  const [message, setMessage] = useState<string>('');

  const todaysRecord = useMemo(() => {
    if (!currentUser) return null;
    return (
      records.find((r) => r.memberId === currentUser.id && r.date === todayIso) ?? null
    );
  }, [currentUser, records, todayIso]);

  if (!currentUser) return null;

  const hoursLabel =
    attendanceConfig.openTime && attendanceConfig.closeTime
      ? `${formatTime24To12(attendanceConfig.openTime)} – ${formatTime24To12(
          attendanceConfig.closeTime
        )} IST`
      : 'Not configured yet';

  const handleMarkAttendance = async () => {
    if (todaysRecord) {
      showToast({
        type: 'info',
        title: 'Attendance already recorded',
        message: 'Only one final attendance record is allowed per member per date.',
      });
      return;
    }

    if (!navigator.onLine) {
      setState('network_error');
      setMessage('Network error. Check your internet connection and try again.');
      return;
    }

    if (!attendanceConfig.enabled || !isWithinAttendanceHours(new Date(), attendanceConfig)) {
      setState('hours_closed');
      setMessage(
        attendanceConfig.enabled
          ? `Attendance hours closed. Check-in is open between ${hoursLabel}.`
          : 'Attendance is currently disabled by a Club Admin.'
      );
      return;
    }

    setState('requesting');
    setMessage('Requesting one-time location permission...');

    // Shared Web + Capacitor Android single-shot location check (never continuous tracking)
    const loc = await getSingleShotLocation();

    if (!loc.ok) {
      if (loc.reason === 'permission_denied') {
        setState('permission_denied');
        setMessage(
          'Location permission denied. Allow location access in your device settings and try again, or contact a Club Admin.'
        );
        showToast({
          type: 'error',
          title: 'Location permission denied',
          message: 'Unable to verify attendance without location permission.',
        });
      } else {
        setState('unavailable');
        setMessage(
          'Location unavailable. Ensure device location services are enabled and try again, or contact a Club Admin.'
        );
        showToast({
          type: 'error',
          title: 'Location unavailable',
          message: 'Please retry or contact a Club Admin.',
        });
      }
      return;
    }

    setState('checking');
    setMessage('Verifying club geofence...');

    if (!isLiveBackend) {
      const inside = isWithinGeofence(loc.latitude, loc.longitude, attendanceConfig);
      if (!inside) {
        setState('denied');
        setMessage(
          'Attendance denied. You are outside the configured club geofence. Contact a Club Admin if you need assistance.'
        );
        showToast({
          type: 'error',
          title: 'Attendance denied',
          message: 'Location check did not match the club geofence.',
        });
        return;
      }
    }

    const result = await markGeofenceAttendance(todayIso, {
      latitude: loc.latitude,
      longitude: loc.longitude,
    });
    if (!result.ok) {
      setState(result.code === 'hours_closed' ? 'hours_closed' : 'denied');
      setMessage(result.message);
      showToast({
        type: 'error',
        title:
          result.code === 'duplicate'
            ? 'Attendance already recorded'
            : result.code === 'hours_closed'
              ? 'Attendance hours closed'
              : 'Attendance denied',
        message: result.message,
      });
      return;
    }

    setState('success');
    setMessage(result.message);
    showToast({
      type: 'success',
      title: 'Attendance successful',
      message: result.message,
    });
  };

  const isBusy = state === 'requesting' || state === 'checking';
  const isErrorState =
    state === 'denied' ||
    state === 'permission_denied' ||
    state === 'unavailable' ||
    state === 'network_error' ||
    state === 'hours_closed';

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <span className="page-date-eyebrow">{formatLongDate()} (IST)</span>
          <h1>Mark Attendance</h1>
          <p className="page-description">
            Verify presence at {attendanceConfig.locationName} using a one-time geofence
            check. Location is never tracked continuously.
          </p>
        </div>
      </header>

      {syncStatus.mode === 'local_preview' && (
        <div className="dev-notice">
          <Info size={15} />
          <span>
            <strong>{syncStatus.label}:</strong> Server-side geofence validation and
            Mother Spreadsheet writes await backend integration. Location checks on this
            screen run in frontend preview mode only.
          </span>
        </div>
      )}

      <div className="mark-attendance-wrap">
        <section className="card">
          <div className="mark-hero">
            <div
              className={`mark-emblem ${
                todaysRecord || state === 'success'
                  ? 'is-present'
                  : isErrorState
                    ? 'is-absent'
                    : ''
              }`}
              aria-hidden="true"
            >
              {isBusy ? (
                <Loader2 size={28} className="spin" />
              ) : todaysRecord || state === 'success' ? (
                <CheckCircle2 size={28} />
              ) : isErrorState ? (
                <ShieldAlert size={28} />
              ) : (
                <MapPinCheck size={28} />
              )}
            </div>

            {todaysRecord ? (
              <>
                <h2>Attendance already recorded</h2>
                <p className="page-description">
                  Only one final attendance record exists per member per calendar date (
                  {CLUB_CONFIG.timezone}).
                </p>
                <AttendanceStatusBadge status={getFinalStatus(todaysRecord)} />
              </>
            ) : state === 'denied' ? (
              <>
                <h2 style={{ color: 'var(--status-absent)' }}>Attendance denied</h2>
                <p className="page-description">{message}</p>
              </>
            ) : state === 'permission_denied' ? (
              <>
                <h2>Location permission denied</h2>
                <p className="page-description">{message}</p>
              </>
            ) : state === 'unavailable' ? (
              <>
                <h2>Location unavailable</h2>
                <p className="page-description">{message}</p>
              </>
            ) : state === 'network_error' ? (
              <>
                <h2>Network error</h2>
                <p className="page-description">{message}</p>
              </>
            ) : state === 'hours_closed' || !withinHours ? (
              <>
                <h2>Attendance hours closed</h2>
                <p className="page-description">
                  {attendanceConfig.enabled
                    ? `Attendance check-in is open daily from ${hoursLabel}. If you missed today's session, please contact a Club Admin.`
                    : 'Attendance availability is currently turned off by a Club Admin.'}
                </p>
              </>
            ) : isBusy ? (
              <>
                <h2>
                  {state === 'requesting'
                    ? 'Requesting location permission'
                    : 'Verifying geofence'}
                </h2>
                <p className="page-description">{message}</p>
              </>
            ) : (
              <>
                <h2>Ready to mark attendance</h2>
                <p className="page-description">
                  Tap below to request location permission once and verify your presence
                  for today.
                </p>
              </>
            )}

            <div className="mark-meta-grid" style={{ marginTop: 12 }}>
              <div className="detail-item" style={{ textAlign: 'left' }}>
                <span className="detail-label">Attendance Hours</span>
                <span className="detail-value">{hoursLabel}</span>
              </div>
              <div className="detail-item" style={{ textAlign: 'left' }}>
                <span className="detail-label">Availability</span>
                <span className="detail-value">
                  {withinHours ? (
                    <span style={{ color: 'var(--status-present)' }}>Open now</span>
                  ) : (
                    <span style={{ color: 'var(--status-absent)' }}>Closed</span>
                  )}
                </span>
              </div>
            </div>

            {todaysRecord && (
              <div className="mark-meta-grid">
                <div className="detail-item" style={{ textAlign: 'left' }}>
                  <span className="detail-label">Recorded Status</span>
                  <span className="detail-value">
                    {formatAttendanceStatus(getFinalStatus(todaysRecord))}
                  </span>
                </div>
                <div className="detail-item" style={{ textAlign: 'left' }}>
                  <span className="detail-label">Recorded At (IST)</span>
                  <span className="detail-value">
                    {formatDateTime(todaysRecord.createdAt)}
                  </span>
                </div>
              </div>
            )}

            {!todaysRecord && (
              <button
                type="button"
                className="btn btn-primary btn-lg"
                style={{ marginTop: 10, minWidth: 220 }}
                disabled={isBusy || !withinHours}
                onClick={handleMarkAttendance}
              >
                {isBusy ? (
                  <>
                    <Loader2 size={17} className="spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <MapPinCheck size={17} />
                    Mark Attendance
                  </>
                )}
              </button>
            )}
          </div>
        </section>

        <div className="callout">
          <Info size={16} style={{ color: 'var(--text-muted)' }} />
          <div style={{ color: 'var(--text-secondary)' }}>
            Location permission is requested only when marking attendance and is never
            tracked continuously in the background.
          </div>
        </div>

        <div className="callout">
          {withinHours ? (
            <Clock size={16} style={{ color: 'var(--text-muted)' }} />
          ) : (
            <AlertCircle size={16} style={{ color: 'var(--status-leave)' }} />
          )}
          <div style={{ color: 'var(--text-secondary)' }}>
            If location verification fails or you missed attendance, please contact a
            Club Admin.
          </div>
        </div>
      </div>
    </div>
  );
};
