import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ profile: vi.fn(), from: vi.fn(), select: vi.fn(), order: vi.fn(), eq: vi.fn(), or: vi.fn(), range: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: db.profile,
  getServiceClient: () => db,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? Response.json({ error: error.message }, { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/users/route';

const request = (params = '') => new NextRequest(`https://payalert.test/api/admin/users${params}`);
const admin = { userId: 'admin', role: 'admin', businessId: null, assignedStoreId: null };

describe('GET /api/admin/users', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.profile.mockResolvedValue(admin);
    for (const method of [db.from, db.select, db.order, db.eq, db.or]) method.mockReturnValue(db);
    db.range.mockResolvedValue({ data: [], count: 0, error: null });
  });

  it('rejects missing sessions and non-admins before querying users', async () => {
    db.profile.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...admin, role: 'owner', businessId: 'biz' });
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request())).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
  });

  it('returns exact totals and a stable requested range for platform admins', async () => {
    const users = [{ id: 'u', email: 'user@example.test', role: 'employee', business_id: 'biz' }];
    db.range.mockResolvedValueOnce({ data: users, count: 42, error: null });
    const response = await GET(request('?page=3&pageSize=10&role=employee'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ users, total: 42, page: 3, pageSize: 10 });
    expect(db.select).toHaveBeenCalledWith(expect.stringContaining('businesses(name)'), { count: 'exact' });
    expect(db.eq).toHaveBeenCalledExactlyOnceWith('role', 'employee');
    expect(db.order).toHaveBeenNthCalledWith(2, 'id', { ascending: false });
    expect(db.range).toHaveBeenCalledWith(20, 29);
  });

  it('uses the default size and recovers the count for a page past the end', async () => {
    db.range.mockResolvedValueOnce({ data: null, count: null, error: { code: 'PGRST103' } });
    db.range.mockResolvedValueOnce({ data: [{ id: 'first' }], count: 22, error: null });
    expect(await (await GET(request('?page=2'))).json()).toEqual({ users: [], total: 22, page: 2, pageSize: 50 });
    expect(db.range.mock.calls).toEqual([[50, 99], [0, 0]]);
  });

  it('applies a full-name search before fetching the page and counting', async () => {
    expect((await GET(request('?search=Ana%20P%C3%A9rez'))).status).toBe(200);
    expect(db.or).toHaveBeenCalledWith(expect.stringContaining('and(first_name.ilike."%Ana%",last_name.ilike."%Pérez%")'));
    expect(db.or.mock.invocationCallOrder[0]).toBeLessThan(db.range.mock.invocationCallOrder[0]);
    expect(db.range).toHaveBeenCalledWith(0, 49);
  });

  it.each(['?page=0', '?page=1.5', '?page=1e2', '?page=99999999999999', '?pageSize=101', '?pageSize=', '?pageSize=abc'])('returns 400 for %s', async (params) => {
    expect((await GET(request(params))).status).toBe(400);
    expect(db.range).not.toHaveBeenCalled();
  });
});
