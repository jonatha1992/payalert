import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { client_apps, connect_invites, mp_oauth_states, payment_connections } from '@/db/schema'
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { getServiceClient, getSessionProfile, exchangeAuthorizationCode, recordAuditEvent } = vi.hoisted(() => ({
  getServiceClient: vi.fn(), getSessionProfile: vi.fn(), exchangeAuthorizationCode: vi.fn(), recordAuditEvent: vi.fn(),
}));
vi.mock('@/lib/security/rateLimiter', () => ({ authRateLimiter: { check: async () => ({ allowed: true, remaining: 100, retryAfter: 0 }) } }));
vi.mock('@/lib/server/session', () => ({ getServiceClient, getSessionProfile, scopeErrorResponse: () => null }));
vi.mock('@/lib/payments/connectors/mercadopagoOAuth', async (orig) => ({ ...(await orig<typeof import('@/lib/payments/connectors/mercadopagoOAuth')>()), exchangeAuthorizationCode }));
vi.mock('@/lib/server/audit', () => ({ recordAuditEvent }));
vi.mock('@/lib/server/rbac', () => ({ can: () => true }));
vi.mock('@/lib/server/scope', () => ({ ScopeError: class extends Error {}, resolveScope: (profile: { businessId: string }, opts: { businessId?: string }) => ({ businessId: opts.businessId ?? profile.businessId }) }));
vi.mock('@/lib/payments/secretBox', () => ({ encryptSecret: (value: string) => `enc:v1:${value}` }));

import { GET as connectStart } from '@/app/connect/[token]/route';
import { GET as callback } from '@/app/api/integrations/mercadopago/route';
import { createOAuthState, digestOAuthState } from '@/lib/payments/connectors/mercadopagoOAuth';

const APP = { id: uuid(5), business_id: uuid(1), active: true, connect_return_url: 'https://shop.test/connect/return?source=invite', allowed_origins: ['https://shop.test'], api_key_hash: 'hash', connection_id: null, deposit_default: 100 };
const INVITE = { id: uuid(7), client_app_id: uuid(5), expires_at: '2099-01-01T00:00:00.000Z', used_at: null, client_apps: APP };
const CONFIG = { clientId: 'client', clientSecret: 'secret', redirectUri: 'https://payalert.test/api/integrations/mercadopago' };
const savedInvite = async () => (await fixture.db.select().from(connect_invites))[0]
beforeEach(async () => {
  vi.resetAllMocks();
  process.env.MP_OAUTH_ENABLED = 'true'; process.env.MP_CLIENT_ID = 'client'; process.env.MP_CLIENT_SECRET = 'secret'; process.env.MP_OAUTH_REDIRECT_URI = CONFIG.redirectUri; process.env.MP_OAUTH_STATE_SECRET = 's'.repeat(40);
  await fixture.db.delete(mp_oauth_states)
  await fixture.db.delete(connect_invites)
  await fixture.db.update(client_apps).set(APP).where(eq(client_apps.id, APP.id))
  await fixture.db.delete(payment_connections)
  await fixture.db.insert(connect_invites).values({ id: INVITE.id, client_app_id: APP.id, expires_at: INVITE.expires_at, token_hash: createHash('sha256').update('token').digest('hex') })
  getSessionProfile.mockResolvedValue(null); exchangeAuthorizationCode.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600, user_id: 42 }); recordAuditEvent.mockResolvedValue(undefined);
  getServiceClient.mockReturnValue(fixture.store);
});

describe('connect invitation start', () => {
  it('sends a valid token to Mercado Pago and inserts a state with null user and invite id', async () => {
    const response = await connectStart(new NextRequest('https://payalert.test/connect/token'), { params: Promise.resolve({ token: 'token' }) });
    expect(response.status).toBe(307); expect(response.headers.get('location')).toContain('https://auth.mercadopago.com.ar/authorization');
    const states = await fixture.db.select().from(mp_oauth_states); expect(states).toHaveLength(1); expect(states[0]).toMatchObject({ business_id: uuid(1), user_id: null, invite_id: uuid(7) });
  });
  it.each(['expired', 'used', 'missing', 'inactive'] as const)('returns 410 for %s invitations', async (kind) => {
    if (kind === 'expired') await fixture.db.update(connect_invites).set({ expires_at: '2000-01-01T00:00:00.000Z' });
    if (kind === 'used') await fixture.db.update(connect_invites).set({ used_at: '2025-01-01T00:00:00.000Z' });
    if (kind === 'missing') await fixture.db.delete(connect_invites);
    if (kind === 'inactive') await fixture.db.update(client_apps).set({ active: false });
    const response = await connectStart(new NextRequest('https://payalert.test/connect/token'), { params: Promise.resolve({ token: 'token' }) });
    expect(response.status).toBe(410); expect(await response.text()).toContain('Este enlace venció o ya se usó');
  });
});

describe('connect invitation callback', () => {
  async function invoke(state = createOAuthState({ tenantId: uuid(1), userId: 'invite:' + uuid(7), nonce: 'nonce', issuedAt: Math.floor(Date.now() / 1000) })) {
    await fixture.db.insert(mp_oauth_states).values({ state_hash: digestOAuthState(state), business_id: uuid(1), user_id: null, invite_id: uuid(7), nonce_hash: 'nonce-hash', expires_at: '2099-01-01T00:00:00.000Z', consumed_at: null });
    const response = await callback(new NextRequest(`https://payalert.test/api/integrations/mercadopago?code=ok&state=${encodeURIComponent(state)}`)); return response;
  }
  it('saves the connection, links only the invited app, consumes invite and redirects to its allowed URL', async () => {
    const response = await invoke();
    expect(response.status).toBe(307); expect(response.headers.get('location')).toBe('https://shop.test/connect/return?source=invite&mp=connected');
    const [connection] = await fixture.db.select().from(payment_connections)
    expect(connection.business_id).toBe(uuid(1))
    expect(await fixture.db.select().from(client_apps).orderBy(client_apps.id)).toMatchObject([{ id: uuid(5), connection_id: connection.id }, { id: uuid(6), connection_id: null }])
    expect((await savedInvite()).used_at).toEqual(expect.any(String))
    expect(recordAuditEvent).toHaveBeenCalledOnce();
  });
  it('redirects to failed and leaves invitation unused when Mercado Pago code exchange fails', async () => {
    exchangeAuthorizationCode.mockRejectedValueOnce(new Error('exchange failed'));
    const response = await invoke();
    expect(response.headers.get('location')).toContain('mp=failed'); expect((await savedInvite()).used_at).toBeNull(); const reopened = await connectStart(new NextRequest('https://payalert.test/connect/token', { headers: { 'x-forwarded-for': '203.0.113.77' } }), { params: Promise.resolve({ token: 'token' }) }); expect(reopened.status).toBe(307);
  });
  it.each(['expired', 'used'] as const)('rejects a %s invitation', async (kind) => {
    if (kind === 'expired') await fixture.db.update(connect_invites).set({ expires_at: '2000-01-01T00:00:00.000Z' });
    if (kind === 'used') await fixture.db.update(connect_invites).set({ used_at: '2025-01-01T00:00:00.000Z' });
    const response = await invoke(); expect(response.headers.get('location')).toContain('mp=failed');
  });
  it('rejects a state belonging to another invitation', async () => {
    await fixture.db.insert(connect_invites).values({ id: uuid(8), client_app_id: APP.id, token_hash: 'other', expires_at: INVITE.expires_at })
    await fixture.db.insert(mp_oauth_states).values({ state_hash: digestOAuthState('x'), business_id: uuid(1), invite_id: uuid(8), nonce_hash: 'nonce', expires_at: INVITE.expires_at });
    const response = await callback(new NextRequest('https://payalert.test/api/integrations/mercadopago?code=ok&state=x'));
    expect(response.headers.get('location')).toContain('mp=failed');
  });
  it('never redirects to a return URL outside allowed origins', async () => {
    await fixture.db.update(client_apps).set({ connect_return_url: 'https://attacker.test/return' });
    const response = await invoke(); expect(response.headers.get('location')).toContain('/dashboard/integrations?oauth=failed');
  });
  it('keeps owner OAuth callback behind the owner session and preserves its dashboard redirect', async () => {
    const ownerState = createOAuthState({ tenantId: uuid(1), userId: uuid(3), nonce: 'nonce', issuedAt: Math.floor(Date.now() / 1000) });
    await fixture.db.insert(mp_oauth_states).values({ state_hash: digestOAuthState(ownerState), business_id: uuid(1), user_id: uuid(3), invite_id: null, consumed_at: null, expires_at: INVITE.expires_at, nonce_hash: 'nonce' });
    getSessionProfile.mockResolvedValueOnce({ role: 'owner', userId: uuid(3), businessId: uuid(1) });
    const response = await callback(new NextRequest(`https://payalert.test/api/integrations/mercadopago?code=ok&state=${encodeURIComponent(ownerState)}`));
    expect(response.headers.get('location')).toContain('/dashboard/integrations?oauth=connected');
  });
});
