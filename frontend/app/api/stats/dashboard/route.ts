import type { NextRequest } from 'next/server';
import { readDashboardStats } from '@/lib/server/dashboardStats';
import { pageRoute, resourceId } from '@/lib/server/pageRoutes';
import { resolveScope } from '@/lib/server/scope';
import { assertTenantStore } from '@/lib/server/tenantStores';

export async function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'Error interno del servidor', async (db, profile) => {
    const { searchParams } = request.nextUrl;
    const { businessId, storeId: requestedStore } = resolveScope(profile, {
      businessId: searchParams.get('businessId'),
      storeId: searchParams.get('storeId'),
    });
    const storeId = requestedStore ? await assertTenantStore(db, businessId, resourceId(requestedStore)) : null;
    return readDashboardStats(db, businessId, storeId, searchParams, request.signal);
  });
}
