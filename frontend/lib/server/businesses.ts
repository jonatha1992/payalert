import type { SupabaseClient } from '@supabase/supabase-js';
import { requireRow } from './pageRoutes';

export async function listBusinesses(db: SupabaseClient) {
  const { data, error } = await db.from('businesses').select('id,name,created_at').neq('name', 'PayAlert').order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createBusiness(db: SupabaseClient, input: Record<string, unknown>) {
  const { error } = await db.from('businesses').insert({
    name: input.name,
    settings: { payments: {
      mercado_pago: { access_token: input.mpAccessToken ?? '', public_key: input.mpPublicKey ?? '', enabled: Boolean(input.mpAccessToken) },
      uala: { client_id: input.ualaClientId ?? '', client_secret: input.ualaClientSecret ?? '', enabled: Boolean(input.ualaClientId) },
    } },
  });
  if (error) throw error;
  return { ok: true };
}

export async function getBusiness(db: SupabaseClient, id: string) {
  return requireRow(await db.from('businesses').select('name').eq('id', id).maybeSingle());
}

export async function renameBusiness(db: SupabaseClient, id: string, name: unknown) {
  requireRow(await db.from('businesses').update({ name }).eq('id', id).select('id').maybeSingle());
  return { ok: true };
}

export async function deleteBusiness(db: SupabaseClient, id: string) {
  requireRow(await db.from('businesses').delete().eq('id', id).neq('name', 'PayAlert').select('id').maybeSingle());
  return { ok: true };
}
