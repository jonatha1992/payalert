import type { SupabaseClient } from '@supabase/supabase-js';
import { requireRow } from './pageRoutes';
import { ScopeError } from './scope';

export async function listStores(db: SupabaseClient, businessId: string, details: boolean) {
  const query = db.from('stores').select(details ? 'id,name,address,phone,is_active' : 'id,name').eq('business_id', businessId);
  const { data, error } = await (details ? query.order('created_at', { ascending: false }) : query);
  if (error) throw error;
  return data ?? [];
}

export async function getStore(db: SupabaseClient, businessId: string, id: string) {
  return requireRow(await db.from('stores').select('name').eq('business_id', businessId).eq('id', id).maybeSingle());
}

export async function assertTenantStore(db: SupabaseClient, businessId: string, id: unknown): Promise<string | null> {
  if (typeof id !== 'string') return null;
  const { data, error } = await db.from('stores').select('id').eq('business_id', businessId).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new ScopeError('Acceso denegado a esta tienda', 403);
  return id;
}

export async function saveStore(db: SupabaseClient, businessId: string, input: Record<string, unknown>, id?: string) {
  const fields = { name: input.name, address: input.address ?? '', phone: input.phone ?? '' };
  if (id) {
    requireRow(await db.from('stores').update(fields).eq('business_id', businessId).eq('id', id).select('id').maybeSingle());
  } else {
    const { error } = await db.from('stores').insert({ ...fields, business_id: businessId, is_active: true });
    if (error) throw error;
  }
  return { ok: true };
}

export async function deleteStore(db: SupabaseClient, businessId: string, id: string) {
  requireRow(await db.from('stores').delete().eq('business_id', businessId).eq('id', id).select('id').maybeSingle());
  return { ok: true };
}
