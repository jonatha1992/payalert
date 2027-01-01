import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
import { device_push_tokens } from '@/db/schema'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), log: vi.fn(), check: vi.fn(async () => ({ allowed: true, remaining: 20, retryAfter: 60 })), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({ getSessionProfile: mocks.profile, scopeErrorResponse: (e: Error, _request: NextRequest) => e.message === 'unauthorized' ? Response.json({ error: 'Unauthorized' }, { status: 401 }) : null, getServiceClient: mocks.client }));
vi.mock('@/lib/security/rateLimiter', () => ({ apiRateLimiter: { check: mocks.check } }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured: mocks.log }));
import { POST, DELETE } from '@/app/api/push/devices/route';

const valid = 'ExponentPushToken[abc123]';
beforeEach(async () => { vi.clearAllMocks(); mocks.profile.mockResolvedValue({ userId:uuid(3), businessId:uuid(1), role:'owner', assignedStoreId:null }); mocks.client.mockReturnValue(fixture.store); await fixture.db.delete(device_push_tokens); });
describe('push device routes', () => {
 it('registers a valid token under session scope, not body scope', async () => {
  const res = await POST(new NextRequest('https://example.test/api/push/devices', { method:'POST', body:JSON.stringify({ platform:'ios', expoPushToken:valid, businessId:'attacker', userId:'attacker' }) }), {});
  expect(res.status).toBe(200); expect(await fixture.db.select().from(device_push_tokens)).toMatchObject([{ user_id: uuid(3), business_id: uuid(1), expo_push_token: valid }]);
  expect(fixture.queries.some(q => q.text.includes('on conflict ("expo_push_token") do update'))).toBe(true);
  expect(JSON.stringify(mocks.log.mock.calls)).not.toContain(valid);
 });
 it('rejects invalid tokens', async () => { const res = await POST(new NextRequest('https://example.test/api/push/devices', { method:'POST', body:JSON.stringify({ platform:'ios', expoPushToken:'secret-token' }) }), {}); expect(res.status).toBe(400); });
 it('returns 401 without session', async () => { mocks.profile.mockRejectedValue(new Error('unauthorized')); const res = await POST(new NextRequest('https://example.test/api/push/devices', { method:'POST', body:JSON.stringify({ platform:'ios', expoPushToken:valid }) }), {}); expect(res.status).toBe(401); });
 it('revokes only the session user and business token', async () => {
  await fixture.db.insert(device_push_tokens).values({ user_id: uuid(3), business_id: uuid(1), expo_push_token: valid, platform: 'ios' })
  const res = await DELETE(new NextRequest('https://example.test/api/push/devices', { method:'DELETE', body:JSON.stringify({ expoPushToken:valid, businessId:'attacker', userId:'attacker' }) }), {}); expect(res.status).toBe(200); const [row] = await fixture.db.select().from(device_push_tokens)
  expect(row.revoked_at).toEqual(expect.any(String))
  const write = fixture.queries.find(q => q.text.startsWith('update "device_push_tokens"'))!
  expect(write.params).toEqual(expect.arrayContaining([uuid(1), uuid(3), valid]))
  expect(write.text).toContain('"revoked_at" is null')
 });
});
