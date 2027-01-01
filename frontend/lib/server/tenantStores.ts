import type { DataStore } from '@/lib/server/dataStore';
import { requireRow } from './pageRoutes';
import { ScopeError } from './scope';

export async function listStores(db: DataStore, businessId: string, details: boolean) {
  const query = db.table('stores').select(details ? 'id,name,address,phone,is_active' : 'id,name').eq('business_id', businessId);
  const { data, error } = await (details ? query.order('created_at', { ascending: false }) : query);
  if (error) throw error;
  return data ?? [];
}

export async function getStore(db: DataStore, businessId: string, id: string) {
  return requireRow(await db.table('stores').select('name').eq('business_id', businessId).eq('id', id).maybeSingle());
}

export async function assertTenantStore(db: DataStore, businessId: string, id: unknown): Promise<string | null> {
  if (typeof id !== 'string') return null;
  const { data, error } = await db.table('stores').select('id').eq('business_id', businessId).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new ScopeError('Acceso denegado a esta tienda', 403);
  return id;
}

export async function saveStore(db: DataStore, businessId: string, input: Record<string, unknown>, id?: string) {
  const fields = { name: input.name, address: input.address ?? '', phone: input.phone ?? '' };
  if (id) {
    requireRow(await db.table('stores').update(fields).eq('business_id', businessId).eq('id', id).select('id').maybeSingle());
  } else {
    const { error } = await db.table('stores').insert({ ...fields, business_id: businessId, is_active: true });
    if (error) throw error;
  }
  return { ok: true };
}

export async function deleteStore(db: DataStore, businessId: string, id: string) {
  requireRow(await db.table('stores').delete().eq('business_id', businessId).eq('id', id).select('id').maybeSingle());
  return { ok: true };
}
