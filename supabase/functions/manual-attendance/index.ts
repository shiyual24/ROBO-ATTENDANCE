import { formatTimeIST, getTodayIsoIST } from '../_shared/geo.ts';
import { handlePreflight, jsonResponse } from '../_shared/http.ts';
import { verifyActiveUser } from '../_shared/supabase.ts';

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, message: 'Method not allowed.' }, 405);
  }

  const auth = await verifyActiveUser(req, true);
  if (!auth.ok) {
    return jsonResponse(req, { ok: false, message: auth.message }, auth.status);
  }

  let body: {
    memberId?: unknown;
    dateIso?: unknown;
    status?: unknown;
    note?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { ok: false, message: 'Invalid JSON request body.' }, 400);
  }

  const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : '';
  const dateIso = typeof body.dateIso === 'string' ? body.dateIso.trim() : '';
  const status = typeof body.status === 'string' ? body.status.trim() : '';
  const note =
    typeof body.note === 'string' && body.note.trim().length > 0
      ? body.note.trim().slice(0, 500)
      : null;

  if (!memberId) {
    return jsonResponse(req, { ok: false, message: 'Member ID is required.' }, 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return jsonResponse(req, { ok: false, message: 'Valid date (YYYY-MM-DD) is required.' }, 400);
  }
  if (status !== 'P' && status !== 'A' && status !== 'L') {
    return jsonResponse(req, { ok: false, message: 'Status must be P, A, or L.' }, 400);
  }

  const todayIso = getTodayIsoIST(new Date());
  if (dateIso > todayIso) {
    return jsonResponse(
      req,
      { ok: false, message: 'Future attendance dates are not permitted.' },
      400
    );
  }

  const { data: targetProfile } = await auth.service
    .from('profiles')
    .select('id, full_name')
    .eq('id', memberId)
    .maybeSingle();

  if (!targetProfile) {
    return jsonResponse(req, { ok: false, message: 'Member profile not found.' }, 404);
  }

  const { data: existing } = await auth.service
    .from('attendance_records')
    .select('id, final_status, override_at')
    .eq('member_id', memberId)
    .eq('attendance_date', dateIso)
    .maybeSingle();

  if (!existing) {
    const { data: created, error: createErr } = await auth.service
      .from('attendance_records')
      .insert({
        member_id: memberId,
        attendance_date: dateIso,
        recorded_time_ist: formatTimeIST(new Date()),
        original_method: 'manual',
        original_status: status,
        final_status: status,
        created_by: auth.userId,
      })
      .select('*')
      .single();

    if (createErr) {
      return jsonResponse(
        req,
        { ok: false, message: createErr.message || 'Unable to record manual attendance.' },
        400
      );
    }

    return jsonResponse(req, {
      ok: true,
      mode: 'created',
      message: `Manual attendance saved for ${targetProfile.full_name}.`,
      record: created,
    });
  }

  if (existing.final_status === status) {
    return jsonResponse(req, {
      ok: true,
      mode: 'noop',
      message: `${targetProfile.full_name} is already marked ${status} for ${dateIso}.`,
    });
  }

  const nowIso = new Date().toISOString();
  const safeOverrideAt =
    existing.override_at && new Date(existing.override_at).getTime() > Date.now()
      ? existing.override_at
      : nowIso;

  // Actor identity is strictly auth.userId from verified JWT (never client-supplied)
  const { data: updated, error: updErr } = await auth.service
    .from('attendance_records')
    .update({
      override_status: status,
      override_by: auth.userId,
      override_at: safeOverrideAt,
      override_note: note,
    })
    .eq('id', existing.id)
    .select('*')
    .single();

  if (updErr) {
    return jsonResponse(
      req,
      { ok: false, message: updErr.message || 'Unable to save attendance correction.' },
      400
    );
  }

  return jsonResponse(req, {
    ok: true,
    mode: 'corrected',
    message: `Correction saved for ${targetProfile.full_name}. Original method preserved in Correction Log.`,
    record: updated,
  });
});
