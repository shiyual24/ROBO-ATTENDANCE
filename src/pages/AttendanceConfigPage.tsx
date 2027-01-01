import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { CLUB_CONFIG } from '../config/clubConfig.ts';
import { useApp } from '../context/AppContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { validateAttendanceConfig } from '../utils/attendanceLogic.ts';
import {
  formatDateTime,
  formatDisplayDate,
  formatTime24To12,
  getTodayIsoDate,
} from '../utils/dateUtils.ts';

export const AttendanceConfigPage: React.FC = () => {
  const { isLiveBackend, attendanceConfig, updateAttendanceConfig } = useApp();
  const { showToast } = useToast();

  const [locationName, setLocationName] = useState(attendanceConfig.locationName);
  const [latitude, setLatitude] = useState(
    attendanceConfig.coordinatesVerified ? String(attendanceConfig.latitude) : ''
  );
  const [longitude, setLongitude] = useState(
    attendanceConfig.coordinatesVerified ? String(attendanceConfig.longitude) : ''
  );
  const [radiusMeters, setRadiusMeters] = useState(
    attendanceConfig.radiusMeters > 0 ? String(attendanceConfig.radiusMeters) : ''
  );
  const [openTime, setOpenTime] = useState(attendanceConfig.openTime);
  const [closeTime, setCloseTime] = useState(attendanceConfig.closeTime);
  const [enabled, setEnabled] = useState(attendanceConfig.enabled);
  const [trackingStartDate, setTrackingStartDate] = useState(
    attendanceConfig.trackingStartDate
  );
  const [error, setError] = useState('');

  useEffect(() => {
    setLocationName(attendanceConfig.locationName);
    setLatitude(
      attendanceConfig.coordinatesVerified ? String(attendanceConfig.latitude) : ''
    );
    setLongitude(
      attendanceConfig.coordinatesVerified ? String(attendanceConfig.longitude) : ''
    );
    setRadiusMeters(
      attendanceConfig.radiusMeters > 0 ? String(attendanceConfig.radiusMeters) : ''
    );
    setOpenTime(attendanceConfig.openTime);
    setCloseTime(attendanceConfig.closeTime);
    setEnabled(attendanceConfig.enabled);
    setTrackingStartDate(attendanceConfig.trackingStartDate);
  }, [attendanceConfig]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const candidate = {
      locationName,
      latitude: Number(latitude),
      longitude: Number(longitude),
      radiusMeters: Number(radiusMeters),
      openTime,
      closeTime,
      enabled,
      trackingStartDate,
    };

    const validationMsg = validateAttendanceConfig(candidate);
    if (validationMsg) {
      setError(validationMsg);
      return;
    }

    const res = await updateAttendanceConfig(candidate);
    if (!res.ok) {
      setError(res.message);
      showToast({
        type: 'error',
        title: 'Save failed',
        message: res.message,
      });
      return;
    }

    showToast({
      type: 'success',
      title: 'Configuration saved',
      message: res.message,
    });
  };

  return (
    <div className="page-enter">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Attendance Configuration</h1>
          <p className="page-description">
            Configure the Robotics Club geofence coordinates, daily attendance hours (
            {CLUB_CONFIG.timezoneLabel}), and tracking period start date.
          </p>
        </div>
      </header>

      {!attendanceConfig.coordinatesVerified && (
        <div className="callout callout-leave" style={{ marginBottom: 20 }}>
          <AlertCircle size={17} />
          <div>
            <strong>Verification required before deployment:</strong> Initial club
            coordinates and geofence radius are defaults and must be verified on-site
            before enabling live member check-ins.
          </div>
        </div>
      )}

      <div className="settings-grid">
        {/* Form Card */}
        <section className="card">
          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
          >
            {error && (
              <div className="callout callout-absent">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <MapPin size={17} style={{ color: 'var(--accent)' }} />
                <h2>Geofence</h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="field">
                  <label className="field-label" htmlFor="cfg-location-name">
                    Club location name
                  </label>
                  <input
                    id="cfg-location-name"
                    type="text"
                    className="input"
                    value={locationName}
                    onChange={(e) => setLocationName(e.target.value)}
                    required
                  />
                </div>

                <div className="auth-form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="cfg-lat">
                      Latitude
                    </label>
                    <input
                      id="cfg-lat"
                      type="number"
                      step="0.000001"
                      className="input tabular-nums"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="cfg-lng">
                      Longitude
                    </label>
                    <input
                      id="cfg-lng"
                      type="number"
                      step="0.000001"
                      className="input tabular-nums"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="cfg-radius">
                    Geofence radius (metres)
                  </label>
                  <input
                    id="cfg-radius"
                    type="number"
                    min={10}
                    max={5000}
                    step={5}
                    className="input tabular-nums"
                    value={radiusMeters}
                    onChange={(e) => setRadiusMeters(e.target.value)}
                    required
                  />
                  <span className="field-hint">Allowed range: 10 m – 5000 m.</span>
                </div>
              </div>
            </div>

            <div style={{ paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <Clock size={17} style={{ color: 'var(--accent)' }} />
                <h2>Attendance Hours &amp; Tracking Period</h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="auth-form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="cfg-open">
                      Opening time (IST)
                    </label>
                    <input
                      id="cfg-open"
                      type="time"
                      className="input tabular-nums"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="cfg-close">
                      Closing time (IST)
                    </label>
                    <input
                      id="cfg-close"
                      type="time"
                      className="input tabular-nums"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="cfg-start-date">
                    Tracking period start date
                  </label>
                  <input
                    id="cfg-start-date"
                    type="date"
                    max={getTodayIsoDate()}
                    className="input tabular-nums"
                    value={trackingStartDate}
                    onChange={(e) => setTrackingStartDate(e.target.value)}
                    required
                  />
                  <span className="field-hint">
                    Used as the denominator start date for elapsed calendar days in
                    attendance percentage calculations.
                  </span>
                </div>

                <div className="switch-row" style={{ paddingBottom: 4 }}>
                  <div className="switch-copy">
                    <span className="switch-title">Attendance availability</span>
                    <span className="switch-desc">
                      When disabled, members cannot submit geofence attendance even
                      during configured hours.
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    className={`switch-btn ${enabled ? 'is-checked' : ''}`}
                    onClick={() => setEnabled((v) => !v)}
                  />
                </div>
              </div>
            </div>

            <div>
              <button type="submit" className="btn btn-primary">
                <Save size={16} />
                Save Configuration
              </button>
            </div>
          </form>
        </section>

        {/* Active Configuration Summary */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={18} style={{ color: 'var(--accent)' }} />
                <h2>Active Configuration</h2>
              </div>
              <span
                className={`badge ${
                  attendanceConfig.enabled ? 'badge-present' : 'badge-absent'
                }`}
              >
                <span className="badge-dot" aria-hidden="true" />
                {attendanceConfig.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>

            <div className="detail-grid">
              <div className="detail-item" style={{ gridColumn: '1 / -1' }}>
                <span className="detail-label">Location Name</span>
                <span className="detail-value">{attendanceConfig.locationName}</span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Latitude</span>
                <span className="detail-value tabular-nums">
                  {attendanceConfig.coordinatesVerified
                    ? attendanceConfig.latitude
                    : 'Not set'}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Longitude</span>
                <span className="detail-value tabular-nums">
                  {attendanceConfig.coordinatesVerified
                    ? attendanceConfig.longitude
                    : 'Not set'}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Radius</span>
                <span className="detail-value tabular-nums">
                  {attendanceConfig.radiusMeters > 0
                    ? `${attendanceConfig.radiusMeters} m`
                    : 'Not set'}
                </span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Hours (IST)</span>
                <span className="detail-value tabular-nums">
                  {attendanceConfig.openTime && attendanceConfig.closeTime
                    ? `${formatTime24To12(attendanceConfig.openTime)} – ${formatTime24To12(
                        attendanceConfig.closeTime
                      )}`
                    : 'Not set'}
                </span>
              </div>
              <div className="detail-item" style={{ gridColumn: '1 / -1' }}>
                <span className="detail-label">Tracking Period Start</span>
                <span className="detail-value">
                  {formatDisplayDate(attendanceConfig.trackingStartDate)}
                </span>
              </div>
            </div>

            {attendanceConfig.updatedAt && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 14,
                  fontSize: '0.8rem',
                  color: 'var(--status-present)',
                }}
              >
                <CheckCircle2 size={14} />
                Last saved {formatDateTime(attendanceConfig.updatedAt)}
                {attendanceConfig.updatedBy ? ` by ${attendanceConfig.updatedBy}` : ''}
              </div>
            )}
          </section>

          <div className="callout">
            <Info size={16} style={{ color: 'var(--text-muted)' }} />
            <div style={{ color: 'var(--text-secondary)' }}>
              {isLiveBackend
                ? 'Coordinates, radius, and attendance hours are stored exclusively in PostgreSQL (never in Google Sheets) and validated server-side for every attendance request.'
                : 'In production, these coordinates, radius, and attendance hours are stored exclusively in the backend database (never in Google Sheets). This preview saves changes to local browser storage.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
