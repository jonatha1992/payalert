import { randomUUID } from 'node:crypto';
import type { DataStore } from '@/lib/server/dataStore';
import { requireRow } from './pageRoutes';
import { ScopeError } from './scope';
import { assertTenantStore } from './tenantStores';

export async function listEmployees(db: DataStore, businessId: string) {
  const { data, error } = await db.table('users').select('id,first_name,last_name,email,role,assigned_store_id')
    .eq('business_id', businessId).eq('role', 'employee');
  if (error) throw error;
  return data ?? [];
}

export async function createEmployee(db: DataStore, businessId: string, input: Record<string, unknown>) {
  const storeId = await assertTenantStore(db, businessId, input.assigned_store_id);
  if (typeof input.email !== 'string' || !input.email.trim()) throw new ScopeError('Correo inválido', 400);
  const { error: profileError } = await db.table('users').insert({
    id: randomUUID(), email: input.email, first_name: input.first_name, last_name: input.last_name,
    role: 'employee', business_id: businessId, assigned_store_id: storeId,
  });
  if (profileError) throw profileError;
  return { ok: true };
}

export async function updateEmployee(db: DataStore, businessId: string, id: string, input: Record<string, unknown>) {
  const storeId = await assertTenantStore(db, businessId, input.assigned_store_id);
  requireRow(await db.table('users').update({ first_name: input.first_name, last_name: input.last_name, assigned_store_id: storeId })
    .eq('business_id', businessId).eq('role', 'employee').eq('id', id).select('id').maybeSingle());
  return { ok: true };
}

export async function deleteEmployee(db: DataStore, businessId: string, id: string) {
  requireRow(await db.table('users').delete().eq('business_id', businessId).eq('role', 'employee').eq('id', id).select('id').maybeSingle());
  return { ok: true };
}
