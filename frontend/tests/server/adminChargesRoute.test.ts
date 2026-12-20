import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  profile: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), range: vi.fn(),
}));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: () => ({ from: () => mocks }),
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(JSON.stringify({ error: error.message }), { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/charges/route';

describe('GET /api/admin/charges', () => {
  const owner = { userId: 'u', role: 'owner', businessId: 'session-business', assignedStoreId: null };
  const request = (params = '') => new NextRequest(`https://example.test/api/admin/charges${params}`);

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.profile.mockResolvedValue(owner);
    for (const method of [mocks.select, mocks.eq, mocks.order]) method.mockReturnValue(mocks);
    mocks.range.mockResolvedValue({ data: [], count: 0, error: null });
  });

  it('returns 401 without a session', async () => {
    mocks.profile.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('returns 403 for non-owners or owners without a business', async () => {
    mocks.profile.mockResolvedValueOnce({ ...owner, role: 'admin' }).mockResolvedValueOnce({ ...owner, businessId: null });
    expect((await GET(request())).status).toBe(403);
    expect((await GET(request())).status).toBe(403);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('paginates safe charge fields within the server-resolved business', async () => {
    const row = { amount: 4500, status: 'approved', created_at: '2026-01-01T00:00:00Z', client_apps: { slug: 'huellitas' }, payer_ref: 'secret-payer', booking_id: 'secret-booking', external_reference: 'secret-ref', payment_id: 'secret-payment', last_error: 'secret-error' };
    mocks.range.mockResolvedValueOnce({ data: [row], count: 72, error: null });
    const response = await GET(request('?page=2&pageSize=20&businessId=other'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ charges: [{ amount: 4500, status: 'approved', created_at: '2026-01-01T00:00:00Z', app: 'huellitas' }], total: 72, page: 2, pageSize: 20 });
    expect(mocks.select).toHaveBeenCalledExactlyOnceWith('amount,status,created_at,client_apps!inner(slug)', { count: 'exact' });
    expect(mocks.eq).toHaveBeenCalledExactlyOnceWith('client_apps.business_id', owner.businessId);
    expect(mocks.range).toHaveBeenCalledExactlyOnceWith(20, 39);
    expect(JSON.stringify(body)).not.toMatch(/secret-payer|secret-booking|secret-ref|secret-payment|secret-error/);
  });

  it('rejects oversized pages before querying charges', async () => {
    expect((await GET(request('?pageSize=101'))).status).toBe(400);
    expect(mocks.select).not.toHaveBeenCalled();
  });
});
