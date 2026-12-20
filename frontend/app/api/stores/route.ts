import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { listStores, saveStore } from '@/lib/server/tenantStores';


export function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos cargar las sucursales.', async (db, profile) => ({ stores: await listStores(db, sessionBusiness(profile), request.nextUrl.searchParams.get('details') === 'true') }));
}

export function POST(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos crear la sucursal.', async (db, profile) => saveStore(db, sessionBusiness(profile), await readPageBody(request, validationSchemas.store)));
}
