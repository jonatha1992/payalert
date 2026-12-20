import type { SupabaseClient } from '@supabase/supabase-js';
import { adminPagination, queryPage } from './adminPagination';
import { ScopeError, type Role } from './scope';

function nameFilter(term: string) {
  const pattern = (value: string) => JSON.stringify(`%${value.replace(/[\\%_*]/g, '\\$&')}%`);
  const value = pattern(term);
  const clauses = [`email.ilike.${value}`, `first_name.ilike.${value}`, `last_name.ilike.${value}`];
  const words = term.split(' ');
  for (let i = 1; i < words.length; i++) {
    clauses.push(`and(first_name.ilike.${pattern(words.slice(0, i).join(' '))},last_name.ilike.${pattern(words.slice(i).join(' '))})`);
  }
  return clauses.join(',');
}

export async function listAdminUsers(db: SupabaseClient, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const role = params.get('role');
  const search = params.get('search')?.trim().replace(/\s+/g, ' ') ?? '';
  const roles: Role[] = ['admin', 'owner', 'employee'];
  if ((role && !roles.some((allowed) => allowed === role)) || search.length > 254 || /[\u0000-\u001f\u007f]/.test(search)) {
    throw new ScopeError('Filtros inválidos', 400);
  }
  // Administrators are platform-wide and do not belong to a tenant.
  const query = db.from('users')
    .select('id,email,first_name,last_name,role,business_id,assigned_store_id,created_at,businesses(name),stores(name)', { count: 'exact' });
  if (role) query.eq('role', role);
  if (search) query.or(nameFilter(search));
  const ordered = query.order('created_at', { ascending: false }).order('id', { ascending: false });
  const { rows, total } = await queryPage(ordered, from, end);
  return { users: rows, total, page, pageSize };
}

export async function listAdminCharges(db: SupabaseClient, businessId: string, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const query = db.from('hub_charges')
    .select('amount,status,created_at,client_apps!inner(slug)', { count: 'exact' })
    .eq('client_apps.business_id', businessId)
    .order('created_at', { ascending: false }).order('id', { ascending: false });
  const { rows, total } = await queryPage(query, from, end);
  const charges = rows.map((row) => {
    const app = Array.isArray(row.client_apps) ? row.client_apps[0] : row.client_apps;
    return { amount: row.amount, status: row.status, created_at: row.created_at, app: app.slug };
  });
  return { charges, total, page, pageSize };
}
