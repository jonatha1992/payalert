import type { SupabaseClient } from '@supabase/supabase-js';
import { requireRow } from './pageRoutes';
import { ScopeError } from './scope';
import { assertTenantStore } from './tenantStores';

export async function listEmployees(db: SupabaseClient, businessId: string) {
  const { data, error } = await db.from('users').select('id,first_name,last_name,email,role,assigned_store_id')
    .eq('business_id', businessId).eq('role', 'employee');
  if (error) throw error;
  return data ?? [];
}

export async function createEmployee(db: SupabaseClient, businessId: string, input: Record<string, unknown>) {
  const storeId = await assertTenantStore(db, businessId, input.assigned_store_id);
  if (typeof input.email !== 'string' || typeof input.password !== 'string') throw new ScopeError('Datos inválidos', 400);
  const { data, error } = await db.auth.admin.createUser({
    email: input.email, password: input.password, email_confirm: true,
    user_metadata: { first_name: input.first_name, last_name: input.last_name },
  });
  if (error) throw error;
  const { error: profileError } = await db.from('users').insert({
    id: data.user.id, email: input.email, first_name: input.first_name, last_name: input.last_name,
    role: 'employee', business_id: businessId, assigned_store_id: storeId,
  });
  if (profileError) {
    const { error: rollbackError } = await db.auth.admin.deleteUser(data.user.id);
    if (rollbackError) console.error('[Employees] auth rollback failed');
    throw profileError;
  }
  return { ok: true };
}

export async function updateEmployee(db: SupabaseClient, businessId: string, id: string, input: Record<string, unknown>) {
  const storeId = await assertTenantStore(db, businessId, input.assigned_store_id);
  requireRow(await db.from('users').update({ first_name: input.first_name, last_name: input.last_name, assigned_store_id: storeId })
    .eq('business_id', businessId).eq('role', 'employee').eq('id', id).select('id').maybeSingle());
  return { ok: true };
}

export async function deleteEmployee(db: SupabaseClient, businessId: string, id: string) {
  requireRow(await db.from('users').delete().eq('business_id', businessId).eq('role', 'employee').eq('id', id).select('id').maybeSingle());
  return { ok: true };
}
