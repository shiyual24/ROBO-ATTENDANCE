import { getTodayIsoIST, parseTimeToMinutes } from '../_shared/geo.ts';
import { handlePreflight, jsonResponse } from '../_shared/http.ts';
import { verifyActiveUser } from '../_shared/supabase.ts';

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'PUT' && req.method !== 'POST') {
    return jsonResponse(req, { ok: false, message: 'Method not allowed.' }, 405);
  }

  const auth = await verifyActiveUser(req, true);
  if (!auth.ok) {
    return jsonResponse(req, { ok: false, message: auth.message }, auth.status);
  }

  let body: {
    locationName?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    radiusMeters?: unknown;
    openTime?: unknown;
    closeTime?: unknown;
    trackingStartDate?: unknown;
    enabled?: unknown;
    coordinatesVerified?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { ok: false, message: 'Invalid JSON request body.' }, 400);
  }

  const locationName =
    typeof body.locationName === 'string' ? body.locationName.trim() : '';
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const radiusMeters = Math.round(Number(body.radiusMeters));
  const openTime = typeof body.openTime === 'string' ? body.openTime.trim().slice(0, 5) : '';
  const closeTime = typeof body.closeTime === 'string' ? body.closeTime.trim().slice(0, 5) : '';
  const trackingStartDate =
    typeof body.trackingStartDate === 'string' ? body.trackingStartDate.trim() : '';
  const enabled = Boolean(body.enabled);
  const coordinatesVerified = body.coordinatesVerified !== false;

  if (!locationName) {
    return jsonResponse(req, { ok: false, message: 'Location name is required.' }, 400);
  }
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return jsonResponse(req, { ok: false, message: 'Latitude must be between -90 and 90.' }, 400);
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return jsonResponse(
      req,
      { ok: false, message: 'Longitude must be between -180 and 180.' },
      400
    );
  }
  if (!Number.isFinite(radiusMeters) || radiusMeters < 10 || radiusMeters > 5000) {
    return jsonResponse(
      req,
      { ok: false, message: 'Geofence radius must be between 10 and 5000 metres.' },
      400
    );
  }
  if (!/^\d{2}:\d{2}$/.test(openTime) || !/^\d{2}:\d{2}$/.test(closeTime)) {
    return jsonResponse(
      req,
      { ok: false, message: 'Opening and closing times must use HH:MM format.' },
      400
    );
  }
  if (parseTimeToMinutes(openTime) >= parseTimeToMinutes(closeTime)) {
    return jsonResponse(
      req,
      { ok: false, message: 'Closing time must be later than opening time.' },
      400
    );
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trackingStartDate)) {
    return jsonResponse(
      req,
      { ok: false, message: 'Tracking start date must be a valid YYYY-MM-DD date.' },
      400
    );
  }
  if (trackingStartDate > getTodayIsoIST(new Date())) {
    return jsonResponse(
      req,
      { ok: false, message: 'Tracking start date cannot be in the future.' },
      400
    );
  }
  if (enabled && !coordinatesVerified) {
    return jsonResponse(
      req,
      { ok: false, message: 'Verify club coordinates on-site before enabling attendance.' },
      400
    );
  }

  const { data: updated, error: updErr } = await auth.service
    .from('attendance_config')
    .update({
      location_name: locationName,
      latitude,
      longitude,
      radius_meters: radiusMeters,
      open_time: openTime,
      close_time: closeTime,
      tracking_start_date: trackingStartDate,
      enabled,
      coordinates_verified: coordinatesVerified,
      updated_by: auth.userId,
    })
    .eq('id', 1)
    .select('*')
    .single();

  if (updErr) {
    return jsonResponse(
      req,
      { ok: false, message: updErr.message || 'Failed to save attendance configuration.' },
      400
    );
  }

  return jsonResponse(req, {
    ok: true,
    message: 'Attendance configuration saved and applied to subsequent check-ins.',
    config: updated,
  });
});
