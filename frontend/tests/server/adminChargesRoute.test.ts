import { beforeAll } from 'vitest'
import { tenantDatabase, uuid, charge } from '../database'
import { hub_charges } from '@/db/schema'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
}));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: () => fixture.store,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(JSON.stringify({ error: error.message }), { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/charges/route';

describe('GET /api/admin/charges', () => {
  const owner = { userId: 'u', role: 'owner', businessId: uuid(1), assignedStoreId: null };
  const request = (params = '') => new NextRequest(`https://example.test/api/admin/charges${params}`);

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.profile.mockResolvedValue(owner);
    fixture.queries.length = 0
  });

  it('returns 401 without a session', async () => {
    mocks.profile.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(fixture.queries).toHaveLength(0);
  });

  it('returns 403 for non-owners or owners without a business', async () => {
    mocks.profile.mockResolvedValueOnce({ ...owner, role: 'admin' }).mockResolvedValueOnce({ ...owner, businessId: null });
    expect((await GET(request())).status).toBe(403);
    expect((await GET(request())).status).toBe(403);
    expect(fixture.queries).toHaveLength(0);
  });

  it('paginates safe charge fields within the server-resolved business', async () => {
    const created_at = '2026-01-01T00:00:00.000Z'
    await fixture.db.insert(hub_charges).values([
      ...Array.from({ length: 72 }, (_, i) => ({ ...charge(i, 'approved'), created_at })),
      { ...charge(100), client_app_id: uuid(6), created_at }
    ])
    const response = await GET(request('?page=2&pageSize=20&businessId=other'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ charges: Array(20).fill({ amount: 4500, status: 'approved', created_at, app: 'huellitas' }), total: 72, page: 2, pageSize: 20 })
    const page = fixture.queries.find(q => q.text.includes('order by'))!
    expect(page.params).toEqual([owner.businessId, 20, 20])
    expect(page.text).toContain('inner join "client_apps"')
    expect(page.text).not.toMatch(/payer_ref|booking_id|external_reference|payment_id|last_error/)
    expect(JSON.stringify(body)).not.toMatch(/secret-payer|secret-booking|secret-ref|secret-payment|secret-error/);
  });

  it('rejects oversized pages before querying charges', async () => {
    expect((await GET(request('?pageSize=101'))).status).toBe(400);
    expect(fixture.queries).toHaveLength(0);
  });
});
