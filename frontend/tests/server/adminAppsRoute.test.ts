import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), from: vi.fn(), eq: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: () => ({ from: mocks.from }),
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(JSON.stringify({ error: error.message }), { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/apps/route';

describe('GET /api/admin/apps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let rows: Record<string, unknown>[] = [
      {
        business_id: 'b', slug: 'huellitas', active: true, allowed_origins: ['https://app.example'],
        deposit_default: 5000, connect_return_url: 'https://app.example/return', connection_id: 'conn1',
        payment_connections: {
          provider: 'mercado_pago', provider_account_id: '12345', status: 'CONNECTED',
          credentials_encrypted: 'secret-credentials', webhook_secret_encrypted: 'secret-webhook',
        },
        api_key_hash: 'secret-api-hash', firebase_sa_encrypted: 'secret-service-account',
      },
      { business_id: 'other', slug: 'other-app', connection_id: null },
    ];
    mocks.eq.mockImplementation((column: string, value: string) => {
      rows = rows.filter((row) => row[column] === value);
    });
    mocks.from.mockReturnValue({ select: () => ({ eq: mocks.eq, order: async () => ({ data: rows, error: null }) }) });
  });
  it('returns 401 without a session', async () => {
    mocks.profile.mockResolvedValue(null);
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(401);
  });
  it('returns 403 for employees', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'employee', businessId: 'b', assignedStoreId: 's' });
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(403);
  });
  it('returns 403 without querying apps for an owner without a business', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'owner', businessId: null, assignedStoreId: null });
    expect((await GET(new NextRequest('https://example.test/api/admin/apps'))).status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it('filters an owner by session business and returns only safe app and account details', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'owner', businessId: 'b', assignedStoreId: null });
    const response = await GET(new NextRequest('https://example.test/api/admin/apps?businessId=other'));
    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('client_apps');
    expect(mocks.eq).toHaveBeenCalledTimes(1);
    expect(mocks.eq).toHaveBeenCalledWith('business_id', 'b');
    const body = await response.json();
    expect(body).toEqual({ apps: [{ slug: 'huellitas', active: true, allowed_origins: ['https://app.example'], deposit_default: 5000, connect_return_url: 'https://app.example/return', connected: true, account: { provider: 'mercado_pago', provider_account_id: '12345' } }] });
    expect(JSON.stringify(body)).not.toMatch(/secret-credentials|secret-webhook|secret-api-hash|secret-service-account/);
  });
  it('lists apps from all businesses without a filter for a system admin', async () => {
    mocks.profile.mockResolvedValue({ userId: 'u', role: 'admin', businessId: null, assignedStoreId: null });
    const response = await GET(new NextRequest('https://example.test/api/admin/apps'));
    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('client_apps');
    expect(mocks.eq).not.toHaveBeenCalled();
    expect((await response.json()).apps.map((app: { slug: string }) => app.slug)).toEqual(['huellitas', 'other-app']);
  });
});
