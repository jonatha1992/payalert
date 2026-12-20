import type { NextRequest } from 'next/server';
import { listAdminCharges } from '@/lib/server/adminLists';
import { pageRoute, sessionBusiness } from '@/lib/server/pageRoutes';

export function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos cargar los cobros.', (db, profile) =>
    listAdminCharges(db, sessionBusiness(profile), request.nextUrl.searchParams));
}
