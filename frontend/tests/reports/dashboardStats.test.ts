import { testDatabase, uuid } from '../database';
import { businesses, stores, transactions as movements } from '@/db/schema';
import { beforeAll, afterEach } from 'vitest';
import { DataQuery } from '@/lib/server/dataQuery';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/stats/dashboard/route';
import { ScopeError } from '@/lib/server/scope';

const session = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: session.profile,
  getServiceClient: session.client,
  scopeErrorResponse: (error: unknown) => error instanceof ScopeError
    ? Response.json({ error: error.message }, { status: error.status }) : null,
}));

const owner = { userId: 'owner', role: 'owner', businessId: uuid(1), assignedStoreId: null };
const center = { id: '11111111-1111-4111-8111-111111111111', name: 'Centro' };
const south = { id: '22222222-2222-4222-8222-222222222222', name: 'Sur' };
const empty = { id: '33333333-3333-4333-8333-333333333333', name: 'Sin actividad' };
const currentColumns = 'type,amount,store_id';
const previousColumns = 'type,amount';
const recentColumns = 'id,type,amount,description,category,store_id,created_at';
const request = (suffix = '') => new NextRequest(`https://payalert.test/api/stats/dashboard?startDate=2026-12-15&endDate=2026-12-15${suffix}`);

function transactions(day: number, income: number, expense: number) {
  return Array.from({ length: 2500 }, (_, i) => ({
    id: `${day}-${i.toString().padStart(4, '0')}`,
    business_id: owner.businessId,
    type: i < 2000 ? 'income' : 'expense',
    amount: i < 2000 ? income : expense,
    store_id: i < 2000 ? center.id : south.id,
    status: 'completed',
    created_at: `2026-12-${day}T23:59:59.${String(Math.floor(i / 3)).padStart(3, '0')}Z`,
    description: `Movimiento ${i}`,
    category: 'Caja',
  }));
}

const current = transactions(15, 2, 3);
const previous = transactions(14, 1, 6);
const newest = current[current.length - 1];
const rows = [
  ...current,
  ...previous,
  { ...newest, id: 'pending', status: 'pending' },
  { ...newest, id: 'other', business_id: uuid(2) },
];


let fixtureDb: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  fixtureDb = await testDatabase()
  const { db } = fixtureDb
  await db.insert(businesses).values([owner.businessId, uuid(2)].map(id => ({ id, name: id })))
  await db.insert(stores).values([south, center, empty].map(store => ({ ...store, business_id: owner.businessId })))
  for (let i = 0; i < rows.length; i += 250) {
    await db.insert(movements).values(rows.slice(i, i + 250).map(row => (row)))
  }
}, 60000)
afterEach(() => { vi.restoreAllMocks() })
function fixture({ cap = 1000, failPreviousPage = false } = {}) {
  const { queries, store } = fixtureDb
  session.client.mockReturnValue(store)
  queries.length = 0
  const limit = DataQuery.prototype.limit
  vi.spyOn(DataQuery.prototype, 'limit').mockImplementation(function(this: InstanceType<typeof DataQuery>, n) {
    return limit.call(this, Math.min(n, cap))
  })
  if (failPreviousPage) {
    const range = DataQuery.prototype.range
    vi.spyOn(DataQuery.prototype, 'range').mockImplementation(function(this: InstanceType<typeof DataQuery>, start, end) {
      if (start === 1000 && queries.some(q => q.text.startsWith('select "type", "amount" from'))) {
        throw new Error('Fall? el segundo lote')
      }
      return range.call(this, start, end)
    })
  }
  return () => queries.filter(q => q.text.startsWith('select ') && !q.text.includes('count(*)'))
}
const offset = (q: { text: string; params: unknown[] }) => q.text.includes(' offset ') ? q.params.at(-1) : 0

describe('dashboard stats', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.profile.mockResolvedValue(owner);
  });

  it('sums 2500 transactions and the previous period in bounded batches with exact store totals', async () => {
    const fetch = fixture();
    const response = await GET(request());
    expect(response.status).toBe(200);
    const stats = await response.json();
    expect(stats.summary).toEqual({ income: 4000, expenses: 1500, balance: 2500, incomeCount: 2000, expenseCount: 500, totalTransactions: 2500, activeStores: 3 });
    expect(stats.trends).toEqual({ incomeChange: 100, expensesChange: -50, period: { start: '2026-12-15', end: '2026-12-15' } });
    expect(stats.storeBreakdown).toEqual([
      { ...center, income: 4000, expenses: 0, balance: 4000, transactionCount: 2000 },
      { ...south, income: 0, expenses: 1500, balance: -1500, transactionCount: 500 },
      { ...empty, income: 0, expenses: 0, balance: 0, transactionCount: 0 },
    ]);
    const queries = fetch()
    for (const columns of [currentColumns, previousColumns]) {
      const batches = queries.filter(q => q.text.startsWith('select "' + columns.split(',').join('", "') + '" from'))
      expect(batches.map(offset)).toEqual([0, 1000, 2000])
      for (const q of batches) {
        expect(q.params).toContain(1000)
        expect(q.text).toMatch(/order by .*"created_at" desc, .*"id" desc/)
      }
    }
    expect(queries.every(q => q.params.includes(owner.businessId))).toBe(true)
    expect(queries).toHaveLength(8)
  });

  it('asks PostgreSQL for only the recent ten and preserves the DTO and deterministic order on timestamp ties', async () => {
    const fetch = fixture({ cap: 800 });
    const response = await GET(request());
    const stats = await response.json();
    expect(stats.summary.totalTransactions).toBe(2500);
    expect(stats.recentTransactions.map((row: { id: string }) => row.id)).toEqual(current.slice(-10).reverse().map(({ id }) => id));
    expect(stats.recentTransactions[0]).toEqual({ id: newest.id, type: newest.type, amount: newest.amount,
      description: newest.description, category: newest.category, storeId: newest.store_id, createdAt: newest.created_at });
    const recent = fetch().filter(q => q.text.startsWith('select "' + recentColumns.split(',').join('", "') + '" from'))
    expect(recent).toHaveLength(1)
    expect(recent[0].params.at(-1)).toBe(10)
    expect(recent[0].text).not.toContain(' offset ')
    expect(recent[0].text).toMatch(/order by .*"created_at" desc, .*"id" desc/)
  });

  it('applies a valid store filter to both periods and recent transactions without hiding inactive stores from the breakdown', async () => {
    const fetch = fixture();
    const response = await GET(request(`&businessId=${owner.businessId}&storeId=${south.id}`));
    expect(response.status).toBe(200);
    const stats = await response.json();
    expect(stats.summary).toMatchObject({ totalTransactions: 500, expenses: 1500, activeStores: 3 });
    expect(stats.trends).toMatchObject({ incomeChange: 0, expensesChange: -50 });
    expect(stats.storeBreakdown).toHaveLength(3);
    expect(stats.storeBreakdown).toContainEqual({ ...center, income: 0, expenses: 0, balance: 0, transactionCount: 0 });
    const queries = fetch().filter(q => q.text.includes('from "transactions"'));
    expect(queries).toHaveLength(3);
    expect(queries.every(q => q.params.includes(south.id))).toBe(true);
  });

  it.each([[null, 401], [{ ...owner, role: 'employee' }, 403]])('rejects missing or unauthorized sessions (%j)', async (profile, status) => {
    session.profile.mockResolvedValue(profile);
    expect((await GET(request())).status).toBe(status);
    expect(session.client).not.toHaveBeenCalled();
  });

  it('rejects a business outside the session scope before querying data', async () => {
    const fetch = fixture();
    expect((await GET(request('&businessId=other-business'))).status).toBe(403);
    expect(fetch()).toHaveLength(0);
  });

  it('rejects a store not owned by the business before querying transactions', async () => {
    const fetch = fixture();
    expect((await GET(request('&storeId=44444444-4444-4444-8444-444444444444'))).status).toBe(403);
    expect(fetch()).toHaveLength(1);
    expect(fetch()[0].params).toContain(owner.businessId);
  });

  it('fails instead of returning an incorrect trend when a previous period batch fails', async () => {
    fixture({ failPreviousPage: true });
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Error interno del servidor' });
  });
});
