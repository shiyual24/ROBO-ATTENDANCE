import { handlePreflight, jsonResponse, timingSafeEqual } from '../_shared/http.ts';
import { getServiceClient, verifyActiveUser } from '../_shared/supabase.ts';

interface ClaimedJob {
  id: string;
  entity_type: 'attendance_record' | 'attendance_correction';
  entity_id: string;
  record_revision: number;
  operation: 'upsert_attendance' | 'append_correction';
  payload: Record<string, unknown>;
  latest_attendance_row: Record<string, unknown> | null;
  latest_record_revision: number | null;
  idempotency_key: string;
  attempt_count: number;
  fence_token: number;
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, message: 'Method not allowed.' }, 405);
  }

  // Authorize either trusted scheduler secret OR verified Active Admin
  const expectedSecret = Deno.env.get('SYNC_WORKER_SECRET')?.trim() ?? '';
  const providedSecret = req.headers.get('x-sync-secret')?.trim() ?? '';
  let service;

  if (expectedSecret && providedSecret && timingSafeEqual(providedSecret, expectedSecret)) {
    service = getServiceClient();
  } else {
    const auth = await verifyActiveUser(req, true);
    if (!auth.ok) {
      return jsonResponse(req, { ok: false, message: auth.message }, auth.status);
    }
    service = auth.service;
  }

  const webAppUrl = Deno.env.get('APPS_SCRIPT_WEBAPP_URL')?.trim() ?? '';
  const sharedSecret = Deno.env.get('APPS_SCRIPT_SHARED_SECRET')?.trim() ?? '';

  if (!webAppUrl || !sharedSecret) {
    return jsonResponse(
      req,
      {
        ok: false,
        configured: false,
        message:
          'Google Apps Script CAS endpoint secrets are not configured yet (APPS_SCRIPT_WEBAPP_URL / APPS_SCRIPT_SHARED_SECRET). Outbox jobs remain safely queued in PostgreSQL.',
      },
      503
    );
  }

  const workerId = `edge-sync-${crypto.randomUUID()}`;
  const { data: jobs, error: claimErr } = await service.rpc('claim_sheet_sync_jobs', {
    p_worker_id: workerId,
    p_limit: 20,
    p_lease_seconds: 120,
  });

  if (claimErr) {
    return jsonResponse(
      req,
      { ok: false, message: `Failed to claim outbox jobs: ${claimErr.message}` },
      500
    );
  }

  const claimed = (jobs ?? []) as ClaimedJob[];
  let synced = 0;
  let failed = 0;
  let staleRejected = 0;

  for (const job of claimed) {
    try {
      const requestBody =
        job.operation === 'upsert_attendance'
          ? {
              sharedSecret,
              operation: 'upsert_attendance',
              row: job.latest_attendance_row ?? job.payload,
            }
          : {
              sharedSecret,
              operation: 'append_correction',
              correction: job.payload,
            };

      const res = await fetch(webAppUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });

      const resText = await res.text();
      let resJson: {
        ok?: boolean;
        error?: string;
        skipped_stale?: boolean;
        duplicate_skipped?: boolean;
      } = {};
      try {
        resJson = JSON.parse(resText);
      } catch {
        throw new Error(`Non-JSON Apps Script response (HTTP ${res.status})`);
      }

      if (!res.ok || !resJson.ok) {
        throw new Error(resJson.error || `Apps Script returned HTTP ${res.status}`);
      }

      const syncedRev =
        job.operation === 'upsert_attendance' && !resJson.skipped_stale
          ? job.latest_record_revision ?? job.record_revision
          : null;

      const { data: completed, error: compErr } = await service.rpc(
        'complete_sheet_sync_job',
        {
          p_job_id: job.id,
          p_worker_id: workerId,
          p_fence_token: job.fence_token,
          p_success: true,
          p_error: null,
          p_synced_revision: syncedRev,
        }
      );
      if (compErr || completed !== true) {
        staleRejected++;
      } else {
        synced++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await service.rpc('complete_sheet_sync_job', {
        p_job_id: job.id,
        p_worker_id: workerId,
        p_fence_token: job.fence_token,
        p_success: false,
        p_error: msg.slice(0, 500),
        p_synced_revision: null,
      });
      failed++;
    }
  }

  return jsonResponse(req, {
    ok: failed === 0,
    configured: true,
    claimed: claimed.length,
    synced,
    failed,
    staleRejected,
    message:
      claimed.length === 0
        ? 'No pending outbox jobs.'
        : `Processed ${claimed.length} outbox job(s): ${synced} synced, ${failed} failed, ${staleRejected} stale lease rejected.`,
  });
});
