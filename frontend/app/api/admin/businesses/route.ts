import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { createBusiness, listBusinesses } from '@/lib/server/businesses';


export function GET(request: NextRequest) {
  return pageRoute(request, ['admin'], 'No pudimos cargar los negocios.', async (db) => ({ businesses: await listBusinesses(db) }));
}

export function POST(request: NextRequest) {
  return pageRoute(request, ['admin'], 'No se pudo crear el negocio. Revisá los datos e intentá de nuevo.', async (db) => createBusiness(db, await readPageBody(request, validationSchemas.newBusiness)));
}
