import {
  formatTimeIST,
  getMinutesIST,
  getTodayIsoIST,
  haversineDistanceMeters,
  parseTimeToMinutes,
} from '../_shared/geo.ts';
import { handlePreflight, jsonResponse } from '../_shared/http.ts';
import { verifyActiveUser } from '../_shared/supabase.ts';

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, message: 'Method not allowed.' }, 405);
  }

  const auth = await verifyActiveUser(req, false);
  if (!auth.ok) {
    return jsonResponse(req, { ok: false, message: auth.message }, auth.status);
  }

  let body: { latitude?: unknown; longitude?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { ok: false, message: 'Invalid JSON request body.' }, 400);
  }

  const lat = Number(body.latitude);
  const lng = Number(body.longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return jsonResponse(
      req,
      { ok: false, message: 'Valid latitude and longitude coordinates are required.' },
      400
    );
  }

  const { data: config, error: cfgErr } = await auth.service
    .from('attendance_config')
    .select(
      'enabled, coordinates_verified, latitude, longitude, radius_meters, open_time, close_time'
    )
    .eq('id', 1)
    .maybeSingle();

  if (cfgErr || !config) {
    return jsonResponse(
      req,
      { ok: false, message: 'Attendance configuration is unavailable.' },
      500
    );
  }

  if (
    !config.enabled ||
    !config.coordinates_verified ||
    config.latitude === null ||
    config.longitude === null ||
    config.radius_meters === null ||
    !config.open_time ||
    !config.close_time
  ) {
    return jsonResponse(
      req,
      {
        ok: false,
        code: 'hours_closed',
        message: 'Attendance is currently disabled by a Club Admin.',
      },
      403
    );
  }

  const now = new Date();
  const nowMinutes = getMinutesIST(now);
  const openMinutes = parseTimeToMinutes(String(config.open_time));
  const closeMinutes = parseTimeToMinutes(String(config.close_time));
  if (nowMinutes < openMinutes || nowMinutes >= closeMinutes) {
    return jsonResponse(
      req,
      {
        ok: false,
        code: 'hours_closed',
        message: 'Attendance hours are closed. Please contact a Club Admin if needed.',
      },
      403
    );
  }

  const distance = haversineDistanceMeters(
    lat,
    lng,
    Number(config.latitude),
    Number(config.longitude)
  );
  if (distance > Number(config.radius_meters)) {
    // Deliberately never expose distance, coordinates, or radius to Members
    return jsonResponse(
      req,
      {
        ok: false,
        code: 'outside_geofence',
        message:
          'Attendance denied. Please make sure you are inside the Robotics Club area or contact a Club Admin.',
      },
      403
    );
  }

  const todayIso = getTodayIsoIST(now);
  const timeIst = formatTimeIST(now);

  const { data: inserted, error: insertErr } = await auth.service
    .from('attendance_records')
    .insert({
      member_id: auth.userId,
      attendance_date: todayIso,
      recorded_time_ist: timeIst,
      original_method: 'geofence',
      original_status: 'P',
      final_status: 'P',
      created_by: auth.userId,
    })
    .select('id, attendance_date, recorded_time_ist, final_status, updated_at')
    .single();

  if (insertErr) {
    if (insertErr.code === '23505') {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'duplicate',
          message: 'Attendance has already been recorded for today.',
        },
        409
      );
    }
    return jsonResponse(
      req,
      { ok: false, message: 'Unable to save attendance. Please try again.' },
      500
    );
  }

  // Return member-safe record ONLY (never expose original_method)
  return jsonResponse(req, {
    ok: true,
    message: 'Attendance recorded successfully.',
    record: {
      id: inserted.id,
      attendance_date: inserted.attendance_date,
      recorded_time_ist: inserted.recorded_time_ist,
      status: inserted.final_status,
      updated_at: inserted.updated_at,
    },
  });
});
