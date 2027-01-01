import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export interface VerifiedProfile {
  id: string;
  full_name: string;
  email: string;
  roll_number: string;
  branch: string;
  academic_year: number;
  role: 'member' | 'admin';
  status: 'pending' | 'active_member' | 'active_admin' | 'deactivated' | 'archived';
  requested_admin: boolean;
  is_credential_admin: boolean;
  joined_date: string;
}

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type AuthCheckResult =
  | { ok: true; userId: string; profile: VerifiedProfile; service: SupabaseClient }
  | { ok: false; status: number; message: string };

export async function verifyActiveUser(
  req: Request,
  requireAdmin = false
): Promise<AuthCheckResult> {
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, message: 'Authentication required.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, message: 'Authentication token missing.' };
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) {
    return { ok: false, status: 500, message: 'Server auth configuration missing.' };
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userErr } = await authClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { ok: false, status: 401, message: 'Invalid or expired session.' };
  }

  const service = getServiceClient();
  const { data: profile, error: profErr } = await service
    .from('profiles')
    .select(
      'id, full_name, email, roll_number, branch, academic_year, role, status, requested_admin, is_credential_admin, joined_date'
    )
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profErr || !profile) {
    return { ok: false, status: 403, message: 'Account profile not found.' };
  }

  if (profile.status === 'pending') {
    return { ok: false, status: 403, message: 'Your account is pending Admin approval.' };
  }
  if (profile.status === 'deactivated' || profile.status === 'archived') {
    return { ok: false, status: 403, message: 'This account is no longer active.' };
  }
  if (requireAdmin && (profile.role !== 'admin' || profile.status !== 'active_admin')) {
    return { ok: false, status: 403, message: 'Active Admin permission required.' };
  }

  return {
    ok: true,
    userId: userData.user.id,
    profile: profile as VerifiedProfile,
    service,
  };
}
