import { readFileSync } from 'node:fs';
import { testDatabase, uuid } from '../database';
import { businesses } from '@/db/schema';
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: mocks.profile,
  getServiceClient: mocks.client,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? new Response(null, { status: Number(error.status) }) : null,
}));

import { GET, POST } from '@/app/api/admin/businesses/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile.mockResolvedValue({ userId: 'admin', role: 'admin', businessId: null });
});

it('applies the literal name filter and stable order before fetching a bounded page', async () => {
  const { db, store, queries } = await testDatabase()
  const row = { id: uuid(11), name: 'Ejemplo_2*', created_at: '2026-01-02T00:00:00.000Z' }
  await db.insert(businesses).values([row, ...Array.from({ length: 10 }, (_, i) => ({ ...row, id: uuid(i) })), { ...row, id: uuid(12), name: 'EjemploX22' }, { ...row, id: uuid(13), name: 'Ejemplo_2' }])
  mocks.client.mockReturnValue(store)
  queries.length = 0
  const response = await GET(new NextRequest('https://payalert.test/api/admin/businesses?page=2&pageSize=10&sort=name&dir=asc&search=Ejemplo_2%2A'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ businesses: [row], total: 11, page: 2, pageSize: 10 });
  const page = queries.find(q => q.text.includes('order by'))!
  expect(page.text).toMatch(/select "id", "name", "created_at".*"name" asc, .*"id" asc/)
  expect(page.params).toEqual(['PayAlert', 'Ejemplo_2\\*', 10, 10])
}, 30000);

it('rejects invalid sort and forbids owner access before querying', async () => {
  const { store, queries } = await testDatabase()
  mocks.client.mockReturnValue(store)
  expect((await GET(new NextRequest('https://payalert.test/api/admin/businesses?sort=settings'))).status).toBe(400);
  mocks.profile.mockResolvedValue({ userId: 'owner', role: 'owner', businessId: 'b' });
  expect((await GET(new NextRequest('https://payalert.test/api/admin/businesses'))).status).toBe(403);
  expect(mocks.client).toHaveBeenCalledTimes(1);
  expect(queries).toHaveLength(0);
}, 30000);

it.each(['mpAccessToken', 'ualaClientSecret'])('refuses to create a business carrying %s and stores no settings otherwise', async (field) => {
  const { db, store } = await testDatabase()
  mocks.client.mockReturnValue(store)
  const post = (body: object) => POST(new NextRequest('https://payalert.test/api/admin/businesses', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  }));
  expect((await post({ name: 'Kiosco', [field]: 'secret' })).status).toBe(400);
  expect((await post({ name: 'Kiosco', [field]: '' })).status).toBe(400);
  expect(await db.select().from(businesses)).toHaveLength(0);
  expect((await post({ name: 'Kiosco' })).status).toBeLessThan(300);
  expect((await db.select().from(businesses))[0].settings).toEqual({});
}, 30000);

it('the cleanup migration removes only the plaintext secrets', async () => {
  const { db, client } = await testDatabase()
  await db.insert(businesses).values({ id: uuid(1), name: 'Legacy', settings: { theme: 'x', payments: {
    mercado_pago: { access_token: 'secret', public_key: 'pk', enabled: true },
    uala: { client_id: 'id', client_secret: 'secret', enabled: true },
  } } });
  await client.exec(readFileSync('db/migrations/0002_clear_business_secrets.sql', 'utf8'));
  expect((await db.select().from(businesses))[0].settings).toEqual({ theme: 'x', payments: {
    mercado_pago: { public_key: 'pk', enabled: true }, uala: { client_id: 'id', enabled: true },
  } });
}, 30000);
