import type { NextRequest } from 'next/server';
import { listAdminApps } from '@/lib/server/adminLists';
import { pageRoute, sessionBusiness } from '@/lib/server/pageRoutes';

export function GET(request: NextRequest) {
  return pageRoute(request, ['admin', 'owner'], 'No pudimos cargar las apps.', (db, profile) =>
    listAdminApps(db, profile.role === 'admin' ? null : sessionBusiness(profile), request.nextUrl.searchParams));
}
