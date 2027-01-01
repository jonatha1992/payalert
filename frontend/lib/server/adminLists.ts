import { and, or, ilike } from 'drizzle-orm';
import { users } from '@/db/schema';
import type { DataStore } from '@/lib/server/dataStore';
import { adminPagination, queryPage } from './adminPagination';
import { ScopeError, type Role } from './scope';

function nameFilter(term: string) {
  const pattern = (value: string) => (`%${value.replace(/[\\%_*]/g, '\\$&')}%`);
  const value = pattern(term);
  const clauses = [ilike(users.email, value), ilike(users.first_name, value), ilike(users.last_name, value)];
  const words = term.split(' ');
  for (let i = 1; i < words.length; i++) {
    clauses.push(and(ilike(users.first_name, pattern(words.slice(0, i).join(' '))), ilike(users.last_name, pattern(words.slice(i).join(' '))))!);
  }
  return or(...clauses);
}

export async function listAdminUsers(db: DataStore, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const role = params.get('role');
  const search = params.get('search')?.trim().replace(/\s+/g, ' ') ?? '';
  const roles: Role[] = ['admin', 'owner', 'employee'];
  if ((role && !roles.some((allowed) => allowed === role)) || search.length > 254 || /[\u0000-\u001f\u007f]/.test(search)) {
    throw new ScopeError('Filtros inválidos', 400);
  }
  // Administrators are platform-wide and do not belong to a tenant.
  const query = db.table('users')
    .select('id,email,first_name,last_name,role,business_id,assigned_store_id,created_at,businesses(name),stores(name)', { count: 'exact' });
  if (role) query.eq('role', role);
  if (search) query.where(nameFilter(search));
  const ordered = query.order('created_at', { ascending: false }).order('id', { ascending: false });
  const { rows, total } = await queryPage(ordered, from, end);
  return { users: rows, total, page, pageSize };
}

export async function listAdminApps(db: DataStore, businessId: string | null, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const query = db.table('client_apps')
    .select('slug,active,allowed_origins,deposit_default,connect_return_url,connection_id,payment_connections(provider,provider_account_id,status)', { count: 'exact' });
  if (businessId !== null) query.eq('business_id', businessId);
  const { rows, total } = await queryPage(query.order('slug'), from, end);
  const apps = rows.map((row) => {
    const connection = Array.isArray(row.payment_connections) ? row.payment_connections[0] : row.payment_connections;
    const connected = row.connection_id !== null && connection?.status === 'CONNECTED';
    return {
      slug: row.slug,
      active: row.active,
      allowed_origins: row.allowed_origins,
      deposit_default: row.deposit_default,
      connect_return_url: row.connect_return_url,
      connected,
      account: connected && connection ? {
        provider: connection.provider,
        provider_account_id: connection.provider_account_id,
      } : null,
    };
  });
  return { apps, total, page, pageSize };
}

export async function listAdminCharges(db: DataStore, businessId: string, params: URLSearchParams) {
  const { page, pageSize, from, end } = adminPagination(params);
  const query = db.table('hub_charges')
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
