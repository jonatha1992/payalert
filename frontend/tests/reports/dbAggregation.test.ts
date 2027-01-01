import { and, eq, gte, lt } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { businesses, client_apps, hub_charges, payment_connections, stores, transactions } from '@/db/schema';
import { readDashboardStats } from '@/lib/server/dashboardStats';
import { aggregateReport, type GroupBy } from '@/lib/server/reports/aggregate';
import { testDatabase, uuid } from '../database';
import { referenceReport, type ReferenceRow } from './referenceAggregate';

const session = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({ getSessionProfile: session.profile, getServiceClient: session.client }));
import { GET as overview } from '@/app/api/admin/overview/route';

const mine = uuid(1);
const other = uuid(2);
const storeNames = new Map([[uuid(11), 'Centro'], [uuid(12), 'Sur'], [uuid(13), '']]);
const storeIds = [uuid(11), uuid(12), uuid(13), null];
const categories = ['Venta', 'Insumos', 'Sin categoría', '', null, 'Alquiler', 'Otros', 'A', 'B', 'C', 'D', 'E'];
// Monday/Sunday, month and year edges, one millisecond apart.
const edges = [
  '2026-11-29T23:59:59.999Z', '2026-11-30T00:00:00.000Z', '2026-11-30T23:59:59.999Z', '2026-12-01T00:00:00.000Z',
  '2026-12-06T23:59:59.999Z', '2026-12-07T00:00:00.000Z', '2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00.000Z',
];

const movements = Array.from({ length: 2600 }, (_, i) => ({
  id: `m-${String(i).padStart(5, '0')}`,
  business_id: i % 13 === 0 ? other : mine,
  type: (i % 3 === 0 ? 'expense' : 'income') as 'income' | 'expense',
  amount: ((i * 37) % 10_000 + 1) / 100,
  category: categories[(i * 7) % categories.length],
  store_id: storeIds[(i * 5) % storeIds.length],
  status: i % 17 === 0 ? 'pending' : 'completed',
  created_at: i < 800 ? edges[i % edges.length] : new Date(Date.parse('2026-11-20T00:00:00Z') + (i - 800) * 2_000_003).toISOString(),
}));

const newestFirst = [...movements].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
const within = (business: string, from: string, until: string) => newestFirst.filter(row =>
  row.business_id === business && row.created_at >= from && row.created_at < until);
const toReference = (row: typeof movements[number]): ReferenceRow => ({
  ...row, stores: row.store_id ? { name: storeNames.get(row.store_id)! } : null,
});

let fixture: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  fixture = await testDatabase();
  const { db } = fixture;
  await db.insert(businesses).values([mine, other].map(id => ({ id, name: id })));
  await db.insert(stores).values([...storeNames].map(([id, name]) => ({ id, name, business_id: mine })));
  for (let i = 0; i < movements.length; i += 250) await db.insert(transactions).values(movements.slice(i, i + 250));
}, 60000);
afterEach(() => { vi.useRealTimers(); });

const ranges = [
  ['2026-11-20', '2027-01-01'], ['2026-11-30', '2026-11-30'], ['2026-12-01', '2026-12-31'],
  ['2026-12-07', '2026-12-07'], ['2027-02-01', '2027-02-02'],
];
const dayStart = (day: string, shift = 0) => new Date(Date.parse(`${day}T00:00:00Z`) + shift * 86_400_000).toISOString();

describe('database aggregation matches the previous in-memory calculation', () => {
  it.each<GroupBy>(['day', 'week', 'month', 'store', 'category'])('financial report grouped by %s', async (groupBy) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-07T15:00:00Z') });
    for (const [start, end] of ranges) {
      const from = dayStart(start);
      const until = dayStart(end, 1);
      const filter = and(eq(transactions.business_id, mine), gte(transactions.created_at, from), lt(transactions.created_at, until));
      const result = await aggregateReport(fixture.store.db, filter, groupBy);
      expect(result).toEqual(referenceReport(within(mine, from, until).map(toReference), groupBy));
    }
  }, 60000);

  it.each([null, uuid(12)])('dashboard totals, trends and stores (store filter %s)', async (storeId) => {
    for (const [start, end] of ranges) {
      const scoped = (from: string, until: string) => within(mine, from, until)
        .filter(row => row.status !== 'pending' && (!storeId || row.store_id === storeId));
      const current = scoped(dayStart(start), dayStart(end, 1));
      const previous = scoped(dayStart(start, -1), dayStart(end));
      const cents = (rows: typeof movements, type: string) => rows.filter(row => row.type === type)
        .reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
      const figures = (rows: typeof movements) => {
        const income = cents(rows, 'income');
        const expenses = cents(rows, 'expense');
        return { income: income / 100, expenses: expenses / 100, balance: (income - expenses) / 100 };
      };
      const change = (now: number, before: number) => before > 0 ? Math.round((now - before) / before * 10_000) / 100 : now > 0 ? 100 : 0;

      const stats = await readDashboardStats(fixture.store, mine, storeId,
        new URLSearchParams({ startDate: start, endDate: end }), new AbortController().signal);

      expect(stats.summary).toEqual({
        ...figures(current), activeStores: 3, totalTransactions: current.length,
        incomeCount: current.filter(row => row.type === 'income').length,
        expenseCount: current.filter(row => row.type === 'expense').length,
      });
      expect(stats.trends.incomeChange).toBe(change(cents(current, 'income'), cents(previous, 'income')));
      expect(stats.trends.expensesChange).toBe(change(cents(current, 'expense'), cents(previous, 'expense')));
      expect(stats.recentTransactions.map(row => row.id)).toEqual(current.slice(0, 10).map(row => row.id));
      expect(stats.storeBreakdown).toHaveLength(3);
      for (const store of stats.storeBreakdown) {
        const rows = current.filter(row => row.store_id === store.id);
        expect(store).toEqual({ id: store.id, name: storeNames.get(store.id), ...figures(rows), transactionCount: rows.length });
      }
    }
  }, 60000);

  it('never mixes another business into the grouped figures', async () => {
    const filter = eq(transactions.business_id, other);
    const result = await aggregateReport(fixture.store.db, filter, 'store');
    expect(result).toEqual(referenceReport(newestFirst.filter(row => row.business_id === other).map(toReference), 'store'));
    expect(result.summary.totalTransactions).toBe(200);
  }, 30000);

  it('admin overview counts more than 1000 rows with the same day and month cut', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) });
    const { db, store } = await testDatabase();
    await db.insert(businesses).values({ id: mine, name: 'Mine' });
    const connections = (['mercado_pago', 'uala', 'mock'] as const).flatMap((provider, p) =>
      ['CONNECTED', 'ERROR', 'DISCONNECTED'].slice(0, p + 1).map((status) => ({ business_id: mine, provider, status, credentials_encrypted: 'enc:v1:x' })));
    await db.insert(payment_connections).values(connections);
    await db.insert(client_apps).values({ id: uuid(5), business_id: mine, slug: 'app', api_key_hash: 'a'.repeat(64) });
    const today = new Date(2026, 11, 15).getTime();
    const month = new Date(2026, 11, 1).getTime();
    const instants = [today, today - 1, month, month - 1];
    const charges = Array.from({ length: 2400 }, (_, i) => ({
      client_app_id: uuid(5), status: ['approved', 'pending', 'rejected'][i % 3], amount: 100, booking_id: `b${i}`,
      external_reference: `r${i}`, idempotency_key: `k${i}`, expires_at: '2030-01-01T00:00:00.000Z',
      created_at: new Date(instants[Math.floor(i / 3) % 4]).toISOString(),
    }));
    for (let i = 0; i < charges.length; i += 300) await db.insert(hub_charges).values(charges.slice(i, i + 300));
    session.profile.mockResolvedValue({ role: 'admin' });
    session.client.mockReturnValue(store);

    const body = await (await overview(new NextRequest('https://payalert.test/api/admin/overview'))).json();

    const count = (status: string, since: number) =>
      charges.filter(row => row.status === status && Date.parse(row.created_at) >= since).length;
    expect(body.charges).toEqual({
      today: { approved: count('approved', today), pending: count('pending', today) },
      month: { approved: count('approved', month), pending: count('pending', month) },
    });
    expect(body.connections).toEqual({
      total: 6,
      mercado_pago: { total: 1, connected: 1, disconnected: 0 },
      uala: { total: 2, connected: 1, disconnected: 1 },
    });
    expect(body.apps).toEqual({ total: 1, unconnected: 1 });
  }, 60000);
});
