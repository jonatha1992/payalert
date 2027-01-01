import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: mocks.client,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(JSON.stringify({ error: error.message }), { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/apps/route';

describe('GET /api/admin/apps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.queries.length = 0
    mocks.client.mockReturnValue(fixture.store)
  });
  it('returns 401 without a session', async () => {
    mocks.profile.mockResolvedValue(null);
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(401);
  });
  it('returns 403 for employees', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'employee', businessId: uuid(1), assignedStoreId: 's' });
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(403);
  });
  it('returns 403 without querying apps for an owner without a business', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'owner', businessId: null, assignedStoreId: null });
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(403);
    expect(fixture.queries).toHaveLength(0);
  });
  it('filters an owner by session business and returns only safe app and account details', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'owner', businessId: uuid(1), assignedStoreId: null });
    const response = await GET(new NextRequest('https://example.test/api/admin/apps?businessId=other'));
    expect(response.status).toBe(200);
    expect(fixture.queries.some(q => q.text.includes('from "client_apps"'))).toBe(true);
    expect(fixture.queries.filter(q => q.text.startsWith('select')).every(q => q.params.includes(uuid(1)))).toBe(true);
    const body = await response.json();
    expect(body).toEqual({ page: 1, pageSize: 50, total: 1, apps: [{ slug: 'huellitas', active: true, allowed_origins: ['https://app.example'], deposit_default: 5000, connect_return_url: 'https://app.example/return', connected: true, account: { provider: 'mercado_pago', provider_account_id: '12345' } }] });
    expect(JSON.stringify(body)).not.toMatch(/secret-credentials|secret-webhook|a{64}|secret-service-account/);
  });
  it('lists a page across all businesses and counts all matches for a system admin', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'admin', businessId: null, assignedStoreId: null });
    const response = await GET(new NextRequest('https://example.test/api/admin/apps?page=2&pageSize=1'));
    expect(response.status).toBe(200);
    expect(fixture.queries.some(q => q.text.includes('from "client_apps"'))).toBe(true);
    expect(fixture.queries.some(q => q.params.includes(uuid(1)))).toBe(false);
    const result = await response.json();
    expect(result).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(result.apps.map((app: { slug: string }) => app.slug)).toEqual(['other-app']);
  });
});
