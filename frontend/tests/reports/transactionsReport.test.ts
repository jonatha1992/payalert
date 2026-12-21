import { createClient } from '@supabase/supabase-js';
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
  store_id: index < 2000 ? 'first' : 'last',
  stores: { name: index < 2000 ? 'Centro' : 'Sur' },
  created_at: index < 2000 ? '2026-12-15T13:00:00Z' : '2026-12-14T23:59:59.999Z',
}));
const owner = { userId: 'owner', role: 'owner', businessId: 'session-business', assignedStoreId: null };
const url = (params = '') => new NextRequest(`https://payalert.test/api/reports?startDate=2026-12-14&endDate=2026-12-15${params}`);
const headers = { 'content-type': 'application/json' };

function fixtureFetch(cap = 1000) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const params = new URL(String(input)).searchParams;
    const offset = Number(params.get('offset'));
    const limit = Math.min(cap, Number(params.get('limit')));
    if (new URL(String(input)).pathname.endsWith('/stores')) return Response.json([]);
    if (offset >= rows.length) return Response.json({ code: 'PGRST103', message: 'Invalid range' }, { status: 416 });
    const count = new Headers(init?.headers).get('prefer') === 'count=exact' ? rows.length : '*';
    const data = rows.slice(offset, offset + limit);
    return new Response(JSON.stringify(data), {
      headers: { ...headers, 'content-range': `${offset}-${offset + data.length - 1}/${count}` },
    });
  });
}

function useFixture(cap?: number) {
  const fetch = fixtureFetch(cap);
  session.client.mockReturnValue(createClient('https://fixture.test', 'fixture-key', { global: { fetch }, auth: { persistSession: false } }));
  return fetch;
}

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
    expect(result.storesBreakdown).toMatchObject([{ id: 'first', income: 200 }, { id: 'last', expenses: 150 }]);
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
    const queries = fetch.mock.calls.map(([input]) => new URL(String(input)).searchParams);
    expect(queries.every((query) => query.get('business_id') === 'eq.session-business'
      && query.get('order') === 'created_at.desc,id.desc'
      && query.getAll('created_at').includes('lt.2026-12-16T00:00:00.000Z'))).toBe(true);
    const aggregateQueries = queries.filter((query) => !query.get('select')?.includes('description'));
    expect(aggregateQueries.map((query) => query.get('offset'))).toEqual(['0', '800', '1600', '2400']);
  });

  it('returns the requested page and exact total without recomputing aggregates', async () => {
    const fetch = useFixture();
    const response = await GET(url('&view=transactions&page=25&pageSize=100'));
    const body = await response.json();
    expect(body.pagination).toEqual({ page: 25, pageSize: 100, total: 2500 });
    expect(body.transactions).toHaveLength(100);
    expect(body.transactions[0].id).toBe('row-2400');
    expect(body).not.toHaveProperty('summary');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('returns an empty out-of-range page without discarding the exact total', async () => {
    useFixture();
    const response = await GET(url('&view=transactions&page=26&pageSize=100'));
    expect(await response.json()).toEqual({ transactions: [], pagination: { page: 26, pageSize: 100, total: 2500 } });
  });

  it.each(['page=0', 'page=1.5', 'page=1e5', 'page=2147483647', 'pageSize=0', 'pageSize=101'])('rejects %s before reading transactions', async (value) => {
    const fetch = useFixture();
    expect((await GET(url(`&${value}`))).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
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
    expect(fetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('offset'))).toEqual(['0', '1000', '2000']);
    expect(fetch.mock.calls.every(([input]) => new URL(String(input)).searchParams.get('business_id') === 'eq.session-business')).toBe(true);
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
    expect(fetch).not.toHaveBeenCalled();
    const response = await GET(url('&format=csv&storeId=b75fd1b7-c611-428c-935c-7dbc0ff3a63b'));
    expect(response.status).toBe(403);
    expect(fetch).toHaveBeenCalledOnce();
    expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe('/rest/v1/stores');
  });
});
