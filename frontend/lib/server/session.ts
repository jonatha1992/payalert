// Server-only module: imported exclusively from app/api route handlers.
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { ScopeError, type SessionProfile } from '@/lib/server/scope';
import { requireKnownRole } from '@/lib/server/rbac';
import { getServiceClient as getProfileServiceClient } from '@/lib/server/bootstrapOwner';
import { getWebSsoProfile } from './webSso';
import { webSsoEnabled } from './webSsoHttp';

// Bearer contract documented by mobile/src/api, mobile/src/push and mobile/src/notifications.
const MOBILE_BEARER_ROUTES = new Set([
  'GET /api/reports/movements',
  'GET /api/expected-payments',
  'GET /api/integrations',
  'GET /api/notification-preferences',
  'POST /api/push/devices',
  'DELETE /api/push/devices',
  'POST /api/mobile/payment-hints',
]);

/** Service-role client. Bypasses RLS: every query MUST filter by a server-resolved business. */
export function getServiceClient(): SupabaseClient {
  return getProfileServiceClient();
}


/** Resolve the caller's server-owned profile identically for cookie and bearer sessions. */
async function loadSessionProfile(userId: string): Promise<SessionProfile | null> {
  const { data: row } = await getServiceClient()
    .from('users')
    .select('id, role, business_id, assigned_store_id')
    .eq('id', userId)
    .maybeSingle();
  if (!row) return null;

  return {
    userId: row.id as string,
    role: requireKnownRole(row.role),
    businessId: (row.business_id as string | null) ?? null,
    assignedStoreId: (row.assigned_store_id as string | null) ?? null,
  };
}

/** Resolve the active auth mode without treating a rejected SSO cookie as a mobile request. */
export async function getSessionProfile(request: NextRequest): Promise<SessionProfile | null> {
  const ssoEnabled = webSsoEnabled();
  if (ssoEnabled) {
    const profile = await getWebSsoProfile(request);
    if (profile) return profile;
    if (request.cookies.has('__Host-payalert_sso') || request.cookies.has('payalert_sso_dev')) return null;
    if (!MOBILE_BEARER_ROUTES.has(`${request.method} ${request.nextUrl.pathname}`)) return null;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  const authorization = request.headers.get('authorization');
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i);
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    if (!bearer) return null;
    const supabase = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: { user }, error } = await supabase.auth.getUser(bearer[1]);
    if (error || !user) return null;
    return loadSessionProfile(user.id);
  }

  if (ssoEnabled) return null;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      // Route handlers only read the session; token refresh happens in proxy.ts.
      setAll: () => {},
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  return user ? loadSessionProfile(user.id) : null;
}

/** Confirms a store id belongs to the business before using it in a service-role query. */
export async function assertStoreInBusiness(storeId: string | null, businessId: string): Promise<void> {
  if (!storeId) return;
  const { data } = await getServiceClient()
    .from('stores')
    .select('id')
    .eq('id', storeId)
    .eq('business_id', businessId)
    .maybeSingle();
  if (!data) throw new ScopeError('Acceso denegado a esta tienda', 403);
}

export function scopeErrorResponse(error: unknown): NextResponse | null {
  if (error instanceof ScopeError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return null;
}
