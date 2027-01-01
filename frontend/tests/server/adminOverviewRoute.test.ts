import { tenantDatabase, testDatabase, charge, uuid } from '../database'
import { payment_connections, audit_logs, hub_charges } from '@/db/schema'
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }))
vi.mock('@/lib/server/session', () => ({ getSessionProfile: mocks.profile, getServiceClient: mocks.client }))
import { GET } from '@/app/api/admin/overview/route';

const request = () => new NextRequest('https://example.test/api/admin/overview');
describe('GET /api/admin/overview', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('returns 401 without session', async () => { mocks.profile.mockResolvedValue(null); expect((await GET(request())).status).toBe(401); });
  it('returns 403 for non-admin', async () => { mocks.profile.mockResolvedValue({ role: 'owner' }); expect((await GET(request())).status).toBe(403); });
  it('returns aggregate counts and recent activity for admin', async () => {
    mocks.profile.mockResolvedValue({ role: 'admin' });
    const { db, store } = await tenantDatabase()
    mocks.client.mockReturnValue(store)
    await db.insert(payment_connections).values({ business_id: uuid(1), provider: 'uala', status: 'DISCONNECTED', credentials_encrypted: 'enc:v1:secret' })
    await db.insert(hub_charges).values([charge(1, 'approved'), charge(2)])
    await db.insert(audit_logs).values({ user_id: uuid(3), action: 'LOGIN', entity_type: 'user' })
    const response = await GET(request()); const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ businesses: 2, users: 1, apps: { total: 2, unconnected: 1 }, connections: { total: 2, mercado_pago: { connected: 1 }, uala: { disconnected: 1 } }, activity: [{ actor: 'admin@example.test' }] });
  }, 30000);
  it('returns a clear zero state when tables are empty', async () => {
    mocks.profile.mockResolvedValue({ role: 'admin' });
    mocks.client.mockReturnValue((await testDatabase()).store)
    const response = await GET(request()); const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ businesses: 0, users: 0, apps: { total: 0, unconnected: 0 }, connections: { total: 0 }, charges: { today: { approved: 0, pending: 0 }, month: { approved: 0, pending: 0 } }, activity: [] });
  }, 30000);
});
