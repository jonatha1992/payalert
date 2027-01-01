import type { DataStore } from '@/lib/server/dataStore';
import { requireRow } from './pageRoutes';
import { assertTenantStore } from './tenantStores';

export async function listExpenses(db: DataStore, businessId: string) {
  const { data, error } = await db.table('transactions').select('id,amount,category,description,created_at,store:stores(name)')
    .eq('business_id', businessId).eq('type', 'expense').order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createExpense(db: DataStore, businessId: string, input: Record<string, unknown>) {
  const storeId = await assertTenantStore(db, businessId, input.store_id);
  const { error } = await db.table('transactions').insert({
    business_id: businessId, store_id: storeId, type: 'expense', amount: input.amount,
    category: input.category, description: input.description,
  });
  if (error) throw error;
  return { ok: true };
}

export async function deleteExpense(db: DataStore, businessId: string, id: string) {
  requireRow(await db.table('transactions').delete().eq('business_id', businessId).eq('type', 'expense').eq('id', id).select('id').maybeSingle());
  return { ok: true };
}
