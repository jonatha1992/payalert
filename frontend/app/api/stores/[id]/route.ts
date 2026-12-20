import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, resourceId, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { resolveScope } from '@/lib/server/scope';
import { getStore, saveStore, deleteStore } from '@/lib/server/tenantStores';


export function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner', 'employee'], 'No pudimos cargar la tienda.', async (db, profile) => {
    const id = resourceId((await params).id);
    const { businessId } = resolveScope(profile, { storeId: id });
    return { store: await getStore(db, businessId, id) };
  });
}

export function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner'], 'No pudimos actualizar la sucursal.', async (db, profile) => saveStore(db, sessionBusiness(profile), await readPageBody(request, validationSchemas.store), resourceId((await params).id)));
}

export function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner'], 'No pudimos eliminar la sucursal.', async (db, profile) => deleteStore(db, sessionBusiness(profile), resourceId((await params).id)));
}
