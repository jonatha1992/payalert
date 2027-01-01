import { getServiceClient } from './db';
export { getServiceClient };
import { NextResponse, type NextRequest } from 'next/server';
import { ScopeError, type SessionProfile } from '@/lib/server/scope';
import { getWebSsoProfile } from './webSso';

// Bearer contract documented by mobile/src/api, mobile/src/push and mobile/src/notifications.
const MOBILE_BEARER_ROUTES = new Set([
  'DELETE /api/mobile/session',
  'GET /api/reports/movements',
  'GET /api/expected-payments',
  'GET /api/integrations',
  'GET /api/notification-preferences',
  'POST /api/push/devices',
  'DELETE /api/push/devices',
  'POST /api/mobile/payment-hints',
]);

export async function getSessionProfile(request: NextRequest): Promise<SessionProfile | null> {
  if (request.cookies.has('__Host-payalert_sso') || request.cookies.has('payalert_sso_dev')) {
    return getWebSsoProfile(request);
  }
  if (!MOBILE_BEARER_ROUTES.has(request.method + ' ' + request.nextUrl.pathname)) return null;
  return getWebSsoProfile(request, 'mobile');
}

/** Confirms a store id belongs to the business before using it in a service-role query. */
export async function assertStoreInBusiness(storeId: string | null, businessId: string): Promise<void> {
  if (!storeId) return;
  const { data } = await getServiceClient()
    .table('stores')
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
