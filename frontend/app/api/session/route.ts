import { NextResponse, type NextRequest } from 'next/server';
import { getServiceClient, getSessionProfile, scopeErrorResponse } from '@/lib/server/session';
import { requireRole } from '@/lib/server/scope';
import { webSsoEnabled } from '@/lib/server/webSsoHttp';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const { userId, role, businessId, assignedStoreId } = requireRole(
      await getSessionProfile(request), ['admin', 'owner', 'employee'],
    );
    if (!webSsoEnabled()) return NextResponse.json({ role }, { headers: NO_STORE });
    const namesQuery = getServiceClient().from('users').select('first_name, last_name').eq('id', userId);
    const { data: names, error } = await (businessId === null
      ? namesQuery.is('business_id', null)
      : namesQuery.eq('business_id', businessId)).maybeSingle();
    if (error) throw error;

    return NextResponse.json({
      role,
      profile: {
        id: userId,
        role,
        business_id: businessId,
        assigned_store_id: assignedStoreId,
        first_name: names?.first_name ?? '',
        last_name: names?.last_name ?? '',
      },
    }, { headers: NO_STORE });
  } catch (error) {
    const denied = scopeErrorResponse(error);
    if (denied) {
      denied.headers.set('Cache-Control', NO_STORE['Cache-Control']);
      return denied;
    }
    console.error('[Session API] profile lookup failed');
    return NextResponse.json({ error: 'No pudimos cargar el perfil.' }, { status: 500, headers: NO_STORE });
  }
}
