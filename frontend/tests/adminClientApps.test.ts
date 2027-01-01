import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { beforeAll } from 'vitest'
import { charge, tenantDatabase, uuid } from './database'
import { businesses, client_apps, hub_charges, connect_invites } from '@/db/schema'
import { eq } from 'drizzle-orm'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
const state = vi.hoisted(() => ({ profile: null as null | { userId: string; role: string; businessId: null; assignedStoreId: null } }))
vi.mock('@/lib/server/session', () => ({ getSessionProfile: async () => state.profile, getServiceClient: () => fixture.store }))
const seed = async () => fixture.db.insert(client_apps).values({ id: uuid(5), slug: 'client-app', business_id: uuid(1), api_key_hash: 'old-hash', allowed_origins: ['https://old.test'] })
const saved = async () => (await fixture.db.select().from(client_apps))[0]
const invitation = async () => (await fixture.db.select().from(connect_invites))[0]
import { GET, POST } from '@/app/api/admin/client-apps/route';
import { DELETE, PATCH } from '@/app/api/admin/client-apps/[id]/route';
import { POST as createInvite } from '@/app/api/admin/client-apps/[id]/invite/route';
const conn = uuid(4);
const admin = { userId: uuid(3), role: 'admin', businessId: null, assignedStoreId: null };
function request(method: string, body?: unknown) { return new NextRequest('https://payalert.test/api/admin/client-apps', { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
const valid = { name: 'Clínica Huellitas' };

describe('admin client apps API', () => {
  beforeEach(async () => {
    state.profile = admin
    await fixture.db.delete(client_apps)
    await fixture.db.delete(businesses).where(eq(businesses.name, 'app:clinica-huellitas'))
    fixture.queries.length = 0
  });
  it('denies non-admin callers with 403', async () => { state.profile = { ...admin, role: 'owner' }; expect((await GET(request('GET'))).status).toBe(403); });
  it('paginates before requesting aggregates and omits secrets on a successful list response', async () => {
    await seed()
    await fixture.db.update(client_apps).set({ created_at: '2000-01-01T00:00:00Z', api_key_hash: 'sensitive' })
    await fixture.db.insert(client_apps).values(Array.from({ length: 50 }, (_, i) => ({
      slug: 'other-' + i, business_id: uuid(2), api_key_hash: 'hash' + i,
    })))
    for (let i = 0; i < 2400; i += 200) {
      await fixture.db.insert(hub_charges).values(Array.from({ length: 200 }, (_, index) => {
        const n = i + index
        return { ...charge(n, n < 2200 ? 'approved' : n < 2220 ? 'pending' : 'rejected'), amount: n < 1800 ? 60000 : 42500 }
      }))
    }
    fixture.queries.length = 0
    const response = await GET(new NextRequest('https://payalert.test/api/admin/client-apps?page=2'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ total: 51, page: 2, pageSize: 50, apps: [{ id: uuid(5), metrics: { total: 2400, approved: 2200, pending: 20, approved_amount: 125_000_000 } }] });
    expect(JSON.stringify(body)).not.toMatch(/api_key_hash|sensitive/);
    const page = fixture.queries.findIndex(q => q.text.includes('order by'))
    expect(fixture.queries[page].params).toEqual([50, 50])
    const metrics = fixture.queries.filter(q => q.text.includes('admin_client_app_metrics'))
    expect(metrics).toHaveLength(1)
    expect(metrics[0].params).toEqual([[uuid(5)]])
    expect(fixture.queries.indexOf(metrics[0])).toBeGreaterThan(page)
    expect(fixture.queries.some(q => q.text.includes('from "hub_charges"'))).toBe(false)
  });
  it('rejects invalid pagination before opening the database', async () => {
    expect((await GET(new NextRequest('https://payalert.test/api/admin/client-apps?pageSize=101'))).status).toBe(400);
    expect(fixture.queries).toHaveLength(0);
  });
  it('creates an app using only its name and a generated technical business', async () => { const response = await POST(request('POST', valid)); const body = await response.json(); expect(response.status).toBe(201); expect(body.app.slug).toBe('clinica-huellitas'); expect(await fixture.db.select().from(businesses).where(eq(businesses.name, 'app:clinica-huellitas'))).toMatchObject([{ id: body.app.business_id }]); expect(await saved()).toMatchObject({ slug: 'clinica-huellitas', business_id: body.app.business_id, connection_id: null, allowed_origins: [], deposit_default: 5000, item_title: 'Seña' }); expect(body.api_key).toMatch(/^pa_clinica-huellitas_/); });
  it('rejects a slug over the limit', async () => { expect((await POST(request('POST', { name: 'a'.repeat(51) }))).status).toBe(400); expect(await saved()).toBeUndefined(); });
  it.each(['***', '!!!', 'こんにちは'])('rejects a name without a valid slug: %s', async (name) => { expect((await POST(request('POST', { name }))).status).toBe(400); expect(await saved()).toBeUndefined(); });
  it('stores only SHA-256 of the one-time returned key', async () => { const response = await POST(request('POST', valid)); const responseText = await response.text(); const body = JSON.parse(responseText) as { api_key: string }; expect(response.status).toBe(201); expect((await saved()).api_key_hash).toBe(createHash('sha256').update(body.api_key).digest('hex')); expect(responseText).not.toContain('api_key_hash'); });
  it('rejects a connection from another business', async () => { expect((await POST(request('POST', { ...valid, connection_id: conn }))).status).toBe(400); });
  it('rejects invalid origins', async () => { expect((await POST(request('POST', { ...valid, allowed_origins: ['https://*.example'] }))).status).toBe(400); });
  it('allows clearing allowed origins while editing', async () => { await seed(); const response = await PATCH(request('PATCH', { allowed_origins: [] }), { params: Promise.resolve({ id: uuid(5) }) }); expect(response.status).toBe(200); expect((await saved()).allowed_origins).toEqual([]); });
  it('rotates the key hash and returns the fresh key once', async () => { await seed(); const response = await PATCH(request('PATCH', { action: 'rotateKey' }), { params: Promise.resolve({ id: uuid(5) }) }); const body = await response.json(); expect((await saved()).api_key_hash).toBe(createHash('sha256').update(body.api_key).digest('hex')); expect((await saved()).api_key_hash).not.toBe('old-hash'); });
  it('requires admin for invitations and reports missing migrations', async () => { const req = () => new NextRequest('https://payalert.test/api/admin/client-apps/app-id/invite', { method: 'POST' }); state.profile = null; expect((await createInvite(req(), { params: Promise.resolve({ id: uuid(5) }) })).status).toBe(401); state.profile = { ...admin, role: 'owner' }; expect((await createInvite(req(), { params: Promise.resolve({ id: uuid(5) }) })).status).toBe(403); state.profile = admin; await seed(); await fixture.client.exec('ALTER TABLE connect_invites RENAME TO missing_invites'); const response = await createInvite(req(), { params: Promise.resolve({ id: uuid(5) }) }); await fixture.client.exec('ALTER TABLE missing_invites RENAME TO connect_invites'); expect(response.status).toBe(503); expect((await response.json()).error).toContain('migraciones 021_connect_invites/022'); });
  it('creates a one-time invitation with only a hash stored', async () => { const req = () => new NextRequest('https://payalert.test/api/admin/client-apps/app-id/invite', { method: 'POST' }); state.profile = admin; await seed();  const response = await createInvite(req(), { params: Promise.resolve({ id: uuid(5) }) }); const body = await response.json(); expect(response.status).toBe(200); if (!/^https:\/\//i.test(body.url)) throw new Error('Invalid invite URL'); expect(new URL(body.url).pathname).toMatch(/^\/connect\/ci_/); expect((await invitation()).client_app_id).toBe(uuid(5)); expect((await invitation()).token_hash).toHaveLength(64); expect(await invitation()).not.toHaveProperty('token'); });
  it('deletes or archives linked apps', async () => { const ctx = { params: Promise.resolve({ id: uuid(5) }) }; const del = () => new NextRequest('https://payalert.test/api/admin/client-apps/app-id', { method: 'DELETE' }); state.profile = { ...admin, role: 'owner' }; expect((await DELETE(del(), ctx)).status).toBe(403); state.profile = admin;  expect((await DELETE(del(), { params: Promise.resolve({ id: uuid(5) }) })).status).toBe(404); await seed(); await fixture.db.insert(hub_charges).values(charge(1)); let response = await DELETE(del(), { params: Promise.resolve({ id: uuid(5) }) }); expect(await response.json()).toEqual({ archived: true }); expect((await saved()).active).toBe(false); await fixture.db.delete(hub_charges); response = await DELETE(del(), { params: Promise.resolve({ id: uuid(5) }) }); expect(await response.json()).toEqual({ deleted: true }); expect(await saved()).toBeUndefined(); });
});
