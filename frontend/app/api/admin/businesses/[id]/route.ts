import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, resourceId } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { getBusiness, renameBusiness, deleteBusiness } from '@/lib/server/businesses';


export function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['admin'], 'No pudimos cargar el negocio.', async (db) => ({ business: await getBusiness(db, resourceId((await params).id)) }));
}

export function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['admin'], 'No pudimos actualizar el negocio.', async (db) => renameBusiness(db, resourceId((await params).id), (await readPageBody(request, validationSchemas.settings)).name));
}

export function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['admin'], 'No se pudo eliminar el negocio.', async (db) => deleteBusiness(db, resourceId((await params).id)));
}
