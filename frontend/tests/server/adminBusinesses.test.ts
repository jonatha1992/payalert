import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: () => ({ from: mocks.from }),
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(null, { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/businesses/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile.mockResolvedValue({ userId: 'admin', role: 'admin', businessId: null });
});

it('applies the literal name filter and stable order before fetching a bounded page', async () => {
  const row = { id: 'b-2', name: 'Ejemplo_2*', created_at: '2026-01-02' };
  const dbQuery = {
    select: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(),
    filter: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [row], count: 11, error: null }),
  };
  mocks.from.mockReturnValue(dbQuery);
  const response = await GET(new NextRequest('https://payalert.test/api/admin/businesses?page=2&pageSize=10&sort=name&dir=asc&search=Ejemplo_2%2A'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ businesses: [row], total: 11, page: 2, pageSize: 10 });
  expect(dbQuery.select).toHaveBeenCalledWith('id,name,created_at', { count: 'exact' });
  expect(dbQuery.neq).toHaveBeenCalledWith('name', 'PayAlert');
  expect(dbQuery.filter).toHaveBeenCalledWith('name', 'imatch', 'Ejemplo_2\\*');
  expect(dbQuery.order.mock.calls).toEqual([['name', { ascending: true }], ['id']]);
  expect(dbQuery.range).toHaveBeenCalledExactlyOnceWith(10, 19);
});

it('rejects invalid sort and forbids owner access before querying', async () => {
  expect((await GET(new NextRequest('https://payalert.test/api/admin/businesses?sort=settings'))).status).toBe(400);
  mocks.profile.mockResolvedValue({ userId: 'owner', role: 'owner', businessId: 'b' });
  expect((await GET(new NextRequest('https://payalert.test/api/admin/businesses'))).status).toBe(403);
  expect(mocks.from).not.toHaveBeenCalled();
});