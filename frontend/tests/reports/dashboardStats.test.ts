import { createClient } from '@supabase/supabase-js';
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

const owner = { userId: 'owner', role: 'owner', businessId: 'session-business', assignedStoreId: null };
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
  { ...newest, id: 'other', business_id: 'other-business' },
];

function fixture({ cap = 1000, failPreviousPage = false } = {}) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams: params } = new URL(String(input));
    const columns = params.get('select') ?? '';
    const offset = Number(params.get('offset'));
    const limit = Math.min(cap, Number(params.get('limit') ?? cap));
    const inScope = (column: string, value: string) => !params.has(column) || params.get(column) === `eq.${value}`;
    if (pathname.endsWith('/stores')) {
      const stores = [south, center, empty].filter(({ id }) => inScope('id', id) && inScope('business_id', owner.businessId));
      return Response.json(stores);
    }
    if (failPreviousPage && columns === previousColumns && offset === 1000) {
      return Response.json({ message: 'Falló el segundo lote' }, { status: 500 });
    }
    const [from, until] = params.getAll('created_at');
    const matches = rows.filter((row) => row.created_at >= from.slice(4) && row.created_at < until.slice(3)
      && inScope('business_id', row.business_id) && inScope('store_id', row.store_id)
      && params.get('status') !== `neq.${row.status}`);
    if (params.get('order') === 'created_at.desc,id.desc') {
      matches.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    }
    const page = matches.slice(offset, offset + limit).map((row) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => columns.split(',').includes(key))));
    const count = new Headers(init?.headers).get('prefer') === 'count=exact' ? matches.length : '*';
    const range = page.length ? `${offset}-${offset + page.length - 1}` : '*';
    return Response.json(page, { headers: { 'content-range': `${range}/${count}` } });
  });
  session.client.mockReturnValue(createClient('https://fixture.test', 'fixture-key', { global: { fetch }, auth: { persistSession: false } }));
  return fetch;
}

const query = (input: RequestInfo | URL) => new URL(String(input)).searchParams;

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
    const queries = fetch.mock.calls.map(([input]) => query(input));
    for (const columns of [currentColumns, previousColumns]) {
      const batches = queries.filter((params) => params.get('select') === columns);
      expect(batches.map((params) => [params.get('offset'), params.get('limit'), params.get('order')])).toEqual([
        ['0', '1000', 'created_at.desc,id.desc'], ['1000', '1000', 'created_at.desc,id.desc'], ['2000', '1000', 'created_at.desc,id.desc'],
      ]);
    }
    expect(queries.every((params) => params.get('business_id') === `eq.${owner.businessId}`)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(8);
  });

  it('asks PostgREST for only the recent ten and preserves the DTO and deterministic order on timestamp ties', async () => {
    const fetch = fixture({ cap: 800 });
    const response = await GET(request());
    const stats = await response.json();
    expect(stats.summary.totalTransactions).toBe(2500);
    expect(stats.recentTransactions.map((row: { id: string }) => row.id)).toEqual(current.slice(-10).reverse().map(({ id }) => id));
    expect(stats.recentTransactions[0]).toEqual({ id: newest.id, type: newest.type, amount: newest.amount,
      description: newest.description, category: newest.category, storeId: newest.store_id, createdAt: newest.created_at });
    const recent = fetch.mock.calls.map(([input]) => query(input)).filter((params) => params.get('select') === recentColumns);
    expect(recent).toHaveLength(1);
    expect(recent[0].get('limit')).toBe('10');
    expect(recent[0].get('offset')).toBeNull();
    expect(recent[0].get('order')).toBe('created_at.desc,id.desc');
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
    const queries = fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith('/transactions'));
    expect(queries).toHaveLength(3);
    expect(queries.every(([input]) => query(input).get('store_id') === `eq.${south.id}`)).toBe(true);
  });

  it.each([[null, 401], [{ ...owner, role: 'employee' }, 403]])('rejects missing or unauthorized sessions (%j)', async (profile, status) => {
    session.profile.mockResolvedValue(profile);
    expect((await GET(request())).status).toBe(status);
    expect(session.client).not.toHaveBeenCalled();
  });

  it('rejects a business outside the session scope before querying data', async () => {
    const fetch = fixture();
    expect((await GET(request('&businessId=other-business'))).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a store not owned by the business before querying transactions', async () => {
    const fetch = fixture();
    expect((await GET(request('&storeId=44444444-4444-4444-8444-444444444444'))).status).toBe(403);
    expect(fetch).toHaveBeenCalledOnce();
    expect(query(fetch.mock.calls[0][0]).get('business_id')).toBe(`eq.${owner.businessId}`);
  });

  it('fails instead of returning an incorrect trend when a previous period batch fails', async () => {
    fixture({ failPreviousPage: true });
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Error interno del servidor' });
  });
});
