import { testDatabase, uuid } from '../database';
import { businesses, stores, transactions as movements } from '@/db/schema';
import { beforeAll, afterEach } from 'vitest';
import { DataQuery } from '@/lib/server/dataQuery';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aggregateReport, type ReportMeasure } from '@/lib/server/reports/aggregate';

const session = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: session.profile,
  getServiceClient: session.client,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? Response.json({ error: error.message }, { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/reports/route';

const rows = Array.from({ length: 2500 }, (_, index) => ({
  id: `row-${index}`, description: index === 0 ? '=SUM(1,2)' : `Pago ${index}`,
  type: index < 2000 ? 'income' as const : 'expense' as const,
  amount: index < 2000 ? 0.1 : 0.3,
  category: index < 2000 ? 'Venta-online' : 'Operación',
  store_id: index < 2000 ? uuid(3) : uuid(4),
  stores: { name: index < 2000 ? 'Centro' : 'Sur' },
  created_at: new Date(Date.parse(index < 2000 ? '2026-12-15T13:00:00Z' : '2026-12-14T23:59:59.999Z') - index).toISOString(),
}));
const owner = { userId: 'owner', role: 'owner', businessId: uuid(1), assignedStoreId: null };
const url = (params = '') => new NextRequest(`https://payalert.test/api/reports?startDate=2026-12-14&endDate=2026-12-15${params}`);

let fixtureDb: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  fixtureDb = await testDatabase()
  const { db } = fixtureDb
  await db.insert(businesses).values([owner.businessId, uuid(2)].map(id => ({ id, name: id })))
  await db.insert(stores).values([{ id: uuid(3), name: 'Centro' }, { id: uuid(4), name: 'Sur' }].map(store => ({ ...store, business_id: owner.businessId })))
  for (let i = 0; i < rows.length; i += 250) {
    await db.insert(movements).values(rows.slice(i, i + 250).map(row => ({ ...row, business_id: owner.businessId })))
  }
}, 60000)
afterEach(() => { vi.restoreAllMocks() })
function useFixture(cap = 1000) {
  const { queries, store } = fixtureDb
  session.client.mockReturnValue(store)
  queries.length = 0
  const limit = DataQuery.prototype.limit
  vi.spyOn(DataQuery.prototype, 'limit').mockImplementation(function(this: InstanceType<typeof DataQuery>, n) {
    return limit.call(this, Math.min(n, cap))
  })
  
  return () => queries.filter(q => q.text.startsWith('select ') && !q.text.includes('count(*)'))
}
const offset = (q: { text: string; params: unknown[] }) => q.text.includes(' offset ') ? q.params.at(-1) : 0

describe('financial reports', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.profile.mockResolvedValue(owner);
  });

  it('aggregates all 2500 rows without making totals depend on the transaction page', async () => {
    const fetchPage = vi.fn(async (from: number, to: number) => ({ rows: rows.slice(from, to + 1), total: from === 0 ? rows.length : null }));
    const result = await aggregateReport(fetchPage, 'day');
    expect(fetchPage.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(result.summary).toEqual({ income: 200, expenses: 150, balance: 50, incomeCount: 2000, expenseCount: 500, totalTransactions: 2500 });
    expect(result.metrics).toEqual({ avgTransaction: 0.14, avgIncome: 0.1, avgExpense: 0.3, profitMargin: 25 });
    expect(result.groupedData).toMatchObject([{ date: '2026-12-14', expenses: 150, count: 500 }, { date: '2026-12-15', income: 200, count: 2000 }]);
    expect(result.categoriesBreakdown).toEqual([
      { category: 'Venta-online', type: 'income', amount: 200, count: 2000 },
      { category: 'Operación', type: 'expense', amount: 150, count: 500 },
    ]);
    expect(result.storesBreakdown).toMatchObject([{ id: uuid(3), income: 200 }, { id: uuid(4), expenses: 150 }]);
  });

  it('counts an empty interval and refuses to serve silently partial aggregates', async () => {
    const empty = await aggregateReport(async () => ({ rows: [], total: 0 }), 'store');
    expect(empty.summary).toMatchObject({ income: 0, expenses: 0, totalTransactions: 0 });
    expect(empty.groupedData).toEqual([]);
    await expect(aggregateReport(async () => ({ rows: [], total: 2500 }), 'day')).rejects.toThrow('El intervalo cambió');
  });

  it('defaults to a 50-row list; aggregate queries select fewer columns and survive a lower server cap', async () => {
    const fetch = useFixture(800);
    const response = await GET(url('&businessId=other&type=all'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.pagination).toEqual({ page: 1, pageSize: 50, total: 2500 });
    expect(body.summary.totalTransactions).toBe(2500);
    expect(body.transactions).toHaveLength(50);
    const queries = fetch()
    for (const q of queries) {
      expect(q.params).toContain(owner.businessId)
      expect(q.params).toContain('2026-12-16T00:00:00.000Z')
      expect(q.text).toMatch(/order by .*"created_at" desc, .*"id" desc/)
    }
    expect(queries.filter(q => !q.text.includes('description')).map(offset)).toEqual([0, 800, 1600, 2400]);
  });

  it('returns the requested page and exact total without recomputing aggregates', async () => {
    const fetch = useFixture();
    const response = await GET(url('&view=transactions&page=25&pageSize=100'));
    const body = await response.json();
    expect(body.pagination).toEqual({ page: 25, pageSize: 100, total: 2500 });
    expect(body.transactions).toHaveLength(100);
    expect(body.transactions[0].id).toBe('row-2400');
    expect(body).not.toHaveProperty('summary');
    expect(fetch()).toHaveLength(1);
  });

  it('returns an empty out-of-range page without discarding the exact total', async () => {
    useFixture();
    const response = await GET(url('&view=transactions&page=26&pageSize=100'));
    expect(await response.json()).toEqual({ transactions: [], pagination: { page: 26, pageSize: 100, total: 2500 } });
  });

  it.each(['page=0', 'page=1.5', 'page=1e5', 'page=2147483647', 'pageSize=0', 'pageSize=101'])('rejects %s before reading transactions', async (value) => {
    const fetch = useFixture();
    expect((await GET(url(`&${value}`))).status).toBe(400);
    expect(fetch()).toHaveLength(0);
  });

  it('streams all CSV rows, ignoring pagination, and escapes quoted fields and formulas', async () => {
    const fetch = useFixture();
    const response = await GET(url('&format=csv&page=2&pageSize=50&businessId=other'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="reporte-2026-12-14-2026-12-15.csv"');
    const lines = (await response.text()).trimEnd().split('\r\n');
    expect(lines).toHaveLength(2501);
    expect(lines[0]).toBe('Fecha,Tipo,Monto,Categoría,Descripción,Tienda');
    expect(lines[1]).toContain(`,"'=SUM(1,2)",`);
    expect(lines.slice(2).map((line) => Number(line.match(/Pago (\d+)/)?.[1]))).toEqual(Array.from({ length: 2499 }, (_, index) => index + 1));
    expect(fetch().map(offset)).toEqual([0, 1000, 2000])
    expect(fetch().every(q => q.params.includes(owner.businessId))).toBe(true)
  });

  it('escapes commas, double quotes and embedded newlines in CSV text', async () => {
    const row: ReportMeasure & { description: string } = { ...rows[1], description: 'Uno, "dos"\ntres' };
    const { reportCsv } = await import('@/lib/server/reports/csv');
    const response = await reportCsv(async () => ({ rows: [row], total: 1 }), 'reporte.csv');
    expect(await response.text()).toContain('"Uno, ""dos""\ntres"');
  });

  it('rejects unauthenticated, non-owner and foreign store CSV requests', async () => {
    const fetch = useFixture();
    session.profile.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...owner, role: 'employee' });
    expect((await GET(url('&format=csv'))).status).toBe(401);
    expect((await GET(url('&format=csv'))).status).toBe(403);
    expect(fetch()).toHaveLength(0);
    const response = await GET(url('&format=csv&storeId=b75fd1b7-c611-428c-935c-7dbc0ff3a63b'));
    expect(response.status).toBe(403);
    expect(fetch()).toHaveLength(1);
    expect(fetch()[0].text).toContain('from "stores"');
  });
});
