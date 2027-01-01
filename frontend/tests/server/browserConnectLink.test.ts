import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { audit_logs, client_apps } from '@/db/schema'
import { eq } from 'drizzle-orm'
const saved = async () => (await fixture.db.select().from(client_apps).where(eq(client_apps.id, uuid(5))))[0]
const audits = () => fixture.db.select().from(audit_logs)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { loadClientApp, createConnectInvite, verifyFirebaseIdToken } = vi.hoisted(() => ({ loadClientApp: vi.fn(), createConnectInvite: vi.fn(), verifyFirebaseIdToken: vi.fn() }));
vi.mock('@/lib/server/clientApps', () => ({ loadClientApp }));
vi.mock('@/lib/server/connectInvites', () => ({ createConnectInvite, ConnectInviteError: class extends Error {} }));
vi.mock('@/lib/server/firebaseIdToken', () => ({ verifyFirebaseIdToken }));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }));

import { POST } from '@/app/api/v1/browser/connect-link/route';

const app = { id: uuid(5), slug: 'huellitas', active: true, connection_id: null, firebase_project_id: 'huellitas-prod', owner_emails: ['owner@example.com'], allowed_origins: ['https://huellitas.test'], business_id: uuid(1), api_key_hash: 'hash', deposit_default: 100 };
const request = (origin = 'https://huellitas.test', token = 'valid-token') => new NextRequest('https://payalert.test/api/v1/browser/connect-link', { method: 'POST', headers: { origin, authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'test-agent', 'x-forwarded-for': '192.0.2.1' }, body: JSON.stringify({ app: 'huellitas' }) });

beforeEach(async () => { vi.clearAllMocks(); await fixture.db.delete(audit_logs); fixture.queries.length = 0; loadClientApp.mockResolvedValue(app); verifyFirebaseIdToken.mockResolvedValue({ ok: true, uid: 'uid-1', email: 'owner@example.com' }); createConnectInvite.mockResolvedValue({ url: 'https://payalert.test/connect/invite', expires_at: '2099-01-01T00:00:00.000Z' }); });

describe('browser connect link', () => {
  it('returns 401 for an invalid Firebase token', async () => {
    verifyFirebaseIdToken.mockResolvedValue({ ok: false, reason: 'malformed' });
    const response = await POST(request());
    if (!response) throw new Error('POST did not return a response');
    expect(response.status).toBe(401);
    expect(createConnectInvite).not.toHaveBeenCalled();
    expect(await audits()).toContainEqual(expect.objectContaining({ action: 'browser_connect_link', user_id: null, new_data: expect.objectContaining({ etapa: 'token', code: 'malformed', status: 401, email: null }) }));
    expect(JSON.stringify(await audits())).not.toContain('valid-token');
  });

  it('returns 403 when the authenticated email is not an owner', async () => {
    verifyFirebaseIdToken.mockResolvedValue({ ok: true, uid: 'uid-2', email: 'other@example.com' });
    const response = await POST(request());
    if (!response) throw new Error('POST did not return a response');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: 'Solo la dueña puede conectar Mercado Pago', code: 'not_owner' });
  });

  it('returns 403 for an unapproved browser origin', async () => {
    const response = await POST(request('https://attacker.test'));
    if (!response) throw new Error('POST did not return a response');
    expect(response.status).toBe(403);
    expect(verifyFirebaseIdToken).not.toHaveBeenCalled();
  });

  it('returns the shared connection invitation for the verified owner', async () => {
    const response = await POST(request());
    if (!response) throw new Error('POST did not return a response');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ url: 'https://payalert.test/connect/invite' });
    expect(createConnectInvite).toHaveBeenCalledWith(uuid(5), expect.any(String));
    expect(await audits()).toContainEqual(expect.objectContaining({ action: 'browser_connect_link', entity_id: uuid(5), business_id: uuid(1), user_id: null, new_data: expect.objectContaining({ etapa: 'complete', code: 'ok', status: 200, email: 'o***@example.com' }), ip_address: '192.0.2.1', user_agent: 'test-agent' }));
  });

  it('does not let audit insertion break a successful response', async () => {
    await fixture.client.exec('ALTER TABLE audit_logs ADD CONSTRAINT deny_audit CHECK (false)');
    expect((await POST(request())).status).toBe(200);
    await fixture.client.exec('ALTER TABLE audit_logs DROP CONSTRAINT deny_audit');
  });

  it('returns connected when the app already has a connection', async () => {
    loadClientApp.mockResolvedValue({ ...app, connection_id: 'connection-1' });
    const response = await POST(request());
    if (!response) throw new Error('POST did not return a response');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ connected: true });
    expect(createConnectInvite).not.toHaveBeenCalled();
  });
});
