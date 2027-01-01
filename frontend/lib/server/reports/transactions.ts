import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { transactions, stores } from '@/db/schema';
import type { DataStore } from '@/lib/server/dataStore';
import { adminPagination, queryPage } from '../adminPagination';
import { resourceId } from '../pageRoutes';
import { ScopeError } from '../scope';
import { assertTenantStore } from '../tenantStores';
import { aggregateReport, type GroupBy, type ReportMeasure } from './aggregate';
import type { FetchPage } from './batches';
import { reportCsv } from './csv';

const MEASURE_COLUMNS = 'type,amount,category,store_id,created_at,stores(name)';
const CSV_COLUMNS = 'type,amount,category,description,created_at,stores(name)';
const LIST_COLUMNS = `id,description,${MEASURE_COLUMNS}`;
type Transaction = ReportMeasure & { id: string; description: string | null };
const groups: readonly GroupBy[] = ['day', 'week', 'month', 'store', 'category'];

function parseDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ScopeError('Fecha inválida', 400);
  }
  return date;
}

export async function readTransactionsReport(db: DataStore, businessId: string, params: URLSearchParams, signal: AbortSignal) {
  const now = Date.now();
  const startDate = params.get('startDate') || new Date(now - 30 * 86_400_000).toISOString().slice(0, 10);
  const endDate = params.get('endDate') || new Date(now).toISOString().slice(0, 10);
  const start = parseDate(startDate).toISOString();
  const endDateExclusive = parseDate(endDate);
  endDateExclusive.setUTCDate(endDateExclusive.getUTCDate() + 1);
  if (startDate > endDate) throw new ScopeError('Rango de fechas inválido', 400);

  const type = params.get('type') || 'all';
  if (type !== 'all' && type !== 'income' && type !== 'expense') throw new ScopeError('Tipo inválido', 400);
  const category = params.get('category') || undefined;
  const requestedStore = params.get('storeId');
  const storeId = requestedStore ? await assertTenantStore(db, businessId, resourceId(requestedStore)) : undefined;
  const groupBy = groups.find((group) => group === params.get('groupBy')) ?? 'day';

  function orderedQuery(columns: string, exact: boolean, ascending = false) {
    let query = db.table('transactions').select(columns, exact ? { count: 'exact' } : undefined)
      .eq('business_id', businessId).gte('created_at', start).lt('created_at', endDateExclusive.toISOString())
      .order('created_at', { ascending }).order('id', { ascending }).abortSignal(signal);
    if (storeId) query = query.eq('store_id', storeId);
    if (type !== 'all') query = query.eq('type', type);
    if (category) query = query.eq('category', category);
    return query;
  }

  function fetchBatches<T>(columns: string): FetchPage<T> {
    return async (from, to) => {
      const { data, error, count } = await orderedQuery(columns, from === 0).range(from, to)
        .returns<T[]>();
      if (error) throw error;
      return { rows: data ?? [], total: count };
    };
  }

  const format = params.get('format');
  if (format === 'csv') return reportCsv(fetchBatches<Transaction>(CSV_COLUMNS), `reporte-${startDate}-${endDate}.csv`);
  if (format) throw new ScopeError('Formato inválido', 400);

  const { page, pageSize, from, end } = adminPagination(params);
  const search = params.get('search')?.trim();
  if (search && (search.length > 200 || search.includes('\0'))) throw new ScopeError('Búsqueda inválida', 400);
  const sort = params.get('sort') || 'desc';
  if (sort !== 'asc' && sort !== 'desc') throw new ScopeError('Orden inválido', 400);
  const listQuery = orderedQuery(LIST_COLUMNS, true, sort === 'asc');
  if (search) {
    const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    listQuery.where(sql`(${transactions.description} ~* ${literal} or ${transactions.category} ~* ${literal} or ${stores.name} ~* ${literal})`);
  }

  const listing = queryPage<Transaction>({
    range: (first, last) => listQuery.range(first, last).returns<Transaction[]>(),
  }, from, end).then(({ rows, total }) => ({ transactions: rows, pagination: { page, pageSize, total } }));
  if (params.get('view') === 'transactions') return listing;
  const filter = and(
    eq(transactions.business_id, businessId),
    gte(transactions.created_at, start),
    lt(transactions.created_at, endDateExclusive.toISOString()),
    storeId ? eq(transactions.store_id, storeId) : undefined,
    type !== 'all' ? eq(transactions.type, type) : undefined,
    category ? eq(transactions.category, category) : undefined,
  );
  signal.throwIfAborted();
  const [list, aggregates] = await Promise.all([listing, aggregateReport(db.db, filter, groupBy)]);
  return { filters: { businessId, storeId, startDate, endDate, type, category, groupBy }, ...aggregates, ...list };
}
