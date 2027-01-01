import { sql } from 'drizzle-orm';
import { businesses } from '@/db/schema';
import type { DataStore } from '@/lib/server/dataStore';
import { requireRow } from './pageRoutes';
import { adminPagination, queryPage } from './adminPagination';
import { ScopeError } from './scope';

export async function listBusinesses(db: DataStore, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const search = params.get('search')?.trim() ?? '';
  const sort = params.get('sort') ?? 'created_at';
  const dir = params.get('dir') ?? 'desc';
  if (search.length > 120 || /[\u0000-\u001f\u007f]/.test(search) || !['name', 'id', 'created_at'].includes(sort) || !['asc', 'desc'].includes(dir)) {
    throw new ScopeError('Filtros inválidos', 400);
  }
  const query = db.table('businesses').select('id,name,created_at', { count: 'exact' }).neq('name', 'PayAlert');
  if (search) query.where(sql`${businesses.name} ~* ${search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  query.order(sort, { ascending: dir === 'asc' });
  if (sort !== 'id') query.order('id');
  const { rows, total } = await queryPage(query, from, end);
  return { businesses: rows, total, page, pageSize };
}

export async function createBusiness(db: DataStore, input: Record<string, unknown>) {
  const { error } = await db.table('businesses').insert({
    name: input.name,
    settings: { payments: {
      mercado_pago: { access_token: input.mpAccessToken ?? '', public_key: input.mpPublicKey ?? '', enabled: Boolean(input.mpAccessToken) },
      uala: { client_id: input.ualaClientId ?? '', client_secret: input.ualaClientSecret ?? '', enabled: Boolean(input.ualaClientId) },
    } },
  });
  if (error) throw error;
  return { ok: true };
}

export async function getBusiness(db: DataStore, id: string) {
  return requireRow(await db.table('businesses').select('name').eq('id', id).maybeSingle());
}

export async function renameBusiness(db: DataStore, id: string, name: unknown) {
  requireRow(await db.table('businesses').update({ name }).eq('id', id).select('id').maybeSingle());
  return { ok: true };
}

export async function deleteBusiness(db: DataStore, id: string) {
  requireRow(await db.table('businesses').delete().eq('id', id).neq('name', 'PayAlert').select('id').maybeSingle());
  return { ok: true };
}
