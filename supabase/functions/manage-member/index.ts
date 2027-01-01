import { handlePreflight, jsonResponse } from '../_shared/http.ts';
import { verifyActiveUser } from '../_shared/supabase.ts';

type ManageAction =
  | 'approve_member'
  | 'approve_admin'
  | 'decline_pending'
  | 'promote_admin'
  | 'deactivate'
  | 'archive'
  | 'reactivate';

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

  let body: { memberId?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { ok: false, message: 'Invalid JSON request body.' }, 400);
  }

  const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : '';
  const action = typeof body.action === 'string' ? (body.action.trim() as ManageAction) : '';
  if (!memberId || !action) {
    return jsonResponse(req, { ok: false, message: 'memberId and action are required.' }, 400);
  }

  const { data: target } = await auth.service
    .from('profiles')
    .select('id, full_name, academic_year, role, status, is_credential_admin')
    .eq('id', memberId)
    .maybeSingle();

  if (!target) {
    return jsonResponse(req, { ok: false, message: 'Account not found.' }, 404);
  }

  const nowIso = new Date().toISOString();
  let patch: Record<string, unknown> | null = null;
  let successMsg = '';

  switch (action) {
    case 'approve_member':
      if (target.status !== 'pending') {
        return jsonResponse(req, { ok: false, message: 'Account is not pending approval.' }, 400);
      }
      patch = {
        role: 'member',
        status: 'active_member',
        requested_admin: false,
        approved_by: auth.userId,
        approved_at: nowIso,
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} approved as Active Member.`;
      break;

    case 'approve_admin':
      if (target.status !== 'pending') {
        return jsonResponse(req, { ok: false, message: 'Account is not pending approval.' }, 400);
      }
      if (target.academic_year !== 3 && target.academic_year !== 4) {
        return jsonResponse(
          req,
          { ok: false, message: 'Only 3rd and 4th year students are eligible for Admin access.' },
          400
        );
      }
      patch = {
        role: 'admin',
        status: 'active_admin',
        requested_admin: false,
        approved_by: auth.userId,
        approved_at: nowIso,
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} approved as Active Admin.`;
      break;

    case 'decline_pending':
      if (target.status !== 'pending') {
        return jsonResponse(req, { ok: false, message: 'Account is not pending approval.' }, 400);
      }
      patch = {
        status: 'deactivated',
        requested_admin: false,
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name}'s request was declined.`;
      break;

    case 'promote_admin':
      if (target.status !== 'active_member' || target.role !== 'member') {
        return jsonResponse(req, { ok: false, message: 'Only Active Members can be promoted.' }, 400);
      }
      if (target.academic_year !== 3 && target.academic_year !== 4) {
        return jsonResponse(
          req,
          { ok: false, message: 'Only 3rd and 4th year members are eligible for promotion to Admin.' },
          400
        );
      }
      patch = {
        role: 'admin',
        status: 'active_admin',
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} promoted to Active Admin.`;
      break;

    case 'deactivate':
      if (memberId === auth.userId) {
        return jsonResponse(req, { ok: false, message: 'You cannot deactivate your own account.' }, 400);
      }
      if (target.is_credential_admin) {
        return jsonResponse(
          req,
          { ok: false, message: 'The Credential Admin account cannot be deactivated.' },
          403
        );
      }
      patch = {
        status: 'deactivated',
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} deactivated. Historical attendance records preserved.`;
      break;

    case 'archive':
      if (memberId === auth.userId) {
        return jsonResponse(req, { ok: false, message: 'You cannot archive your own account.' }, 400);
      }
      if (target.is_credential_admin) {
        return jsonResponse(
          req,
          { ok: false, message: 'The Credential Admin account cannot be archived.' },
          403
        );
      }
      patch = {
        status: 'archived',
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} archived as graduated. Attendance history preserved.`;
      break;

    case 'reactivate':
      if (target.is_credential_admin) {
        return jsonResponse(req, { ok: false, message: 'Account is already active.' }, 400);
      }
      patch = {
        role: 'member',
        status: 'active_member',
        status_changed_by: auth.userId,
      };
      successMsg = `${target.full_name} reactivated as Active Member.`;
      break;

    default:
      return jsonResponse(req, { ok: false, message: `Unsupported action: ${action}` }, 400);
  }

  const { error: updErr } = await auth.service
    .from('profiles')
    .update(patch)
    .eq('id', memberId);

  if (updErr) {
    return jsonResponse(
      req,
      { ok: false, message: updErr.message || 'Unable to update member account.' },
      400
    );
  }

  return jsonResponse(req, { ok: true, message: successMsg });
});
