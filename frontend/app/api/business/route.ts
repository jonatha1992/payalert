import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { getBusiness, renameBusiness } from '@/lib/server/businesses';


export function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos cargar el negocio.', async (db, profile) => ({ business: await getBusiness(db, sessionBusiness(profile)) }));
}

export function PATCH(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos actualizar el negocio.', async (db, profile) => renameBusiness(db, sessionBusiness(profile), (await readPageBody(request, validationSchemas.settings)).name));
}
