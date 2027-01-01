import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from './database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase()
  await fixture.db.insert(stores).values({ id: uuid(10), business_id: uuid(2), name: 'Store' })
  await fixture.db.insert(users).values({ ...legacyRow, email: 'legacy@example.test' })
  await fixture.db.update(users).set({ first_name: 'Ana', last_name: 'Paz' }) }, 30000)
import { stores, users } from '@/db/schema'
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/session/route';
import { getSessionProfile } from '@/lib/server/session';
import { getWebSsoProfile } from '@/lib/server/webSso';
import { proxy } from '@/proxy';

vi.mock('@/lib/server/db', () => ({ getServiceClient: () => fixture.store }));
vi.mock('@/lib/server/webSso', () => ({ getWebSsoProfile: vi.fn() }));

const APP = 'https://payalert.example.test';
const ssoProfile = { userId: uuid(3), role: 'owner', businessId: uuid(1), assignedStoreId: null } as const;
const legacyRow = { id: uuid(9), role: 'employee', business_id: uuid(2), assigned_store_id: uuid(10) };
const legacyProfile = { userId: legacyRow.id, role: legacyRow.role, businessId: legacyRow.business_id, assignedStoreId: legacyRow.assigned_store_id };
const ssoCookie = '__Host-payalert_sso=fixture';
const legacyCookie = 'sb-fixture-auth-token=fixture';
const authorization = 'Bearer mobile-fixture';

function request(path: string, headers?: HeadersInit, method = 'GET') {
  return new NextRequest(`${APP}${path}`, { headers, method });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getWebSsoProfile).mockImplementation(async (req, channel) =>
    channel === 'mobile' && req.headers.get('authorization') === authorization ? { ...legacyProfile, role: 'employee' } : null);
  fixture.queries.length = 0
});

afterEach(() => vi.unstubAllEnvs());

describe('guardas web SSO', () => {

  it('bloquea el callback y no inicializa SSR en rutas públicas ni protegidas', async () => {
    expect((await proxy(request('/auth/callback?code=fixture'))).headers.get('location')).toBe(`${APP}/login`);
    expect((await proxy(request('/auth/callback/extra'))).status).toBe(303);
    for (const path of ['/forgot-password', '/reset-password']) {
      expect((await proxy(request(path))).headers.get('location')).toBe(`${APP}/login`);
    }
    expect((await proxy(request('/api/session'))).headers.get('x-middleware-next')).toBe('1');
    expect((await proxy(request('/administrator'))).headers.get('x-middleware-next')).toBe('1');
    expect(getWebSsoProfile).not.toHaveBeenCalled();
    for (const path of ['/dashboard/reports', '/admin/users']) {
      expect((await proxy(request(path, { cookie: legacyCookie }))).headers.get('location')).toBe(`${APP}/login`);
    }
  });

  it('no cae a Bearer si la cookie SSO es inválida ni acepta cookies legadas', async () => {
    const denied = await GET(request('/api/session', { cookie: `${ssoCookie}; ${legacyCookie}`, authorization }));
    expect(denied.status).toBe(401);
    expect(denied.headers.get('cache-control')).toBe('no-store');
    await expect(getSessionProfile(request('/api/push/devices', { cookie: ssoCookie, authorization }, 'POST'))).resolves.toBeNull();
    await expect(getSessionProfile(request('/api/push/devices', { cookie: legacyCookie }, 'POST'))).resolves.toBeNull();
  });

  it('prioriza una cookie SSO válida y entrega sólo el DTO del perfil sin cachear', async () => {
    vi.mocked(getWebSsoProfile).mockImplementation(async req =>
      req.cookies.get('__Host-payalert_sso')?.value === 'fixture' ? ssoProfile : null,
    );

    const headers = { cookie: `${ssoCookie}; ${legacyCookie}`, authorization };
    expect((await proxy(request('/login', headers))).headers.get('location')).toBe(`${APP}/dashboard`);
    expect((await proxy(request('/admin/users', headers))).headers.get('x-middleware-next')).toBe('1');
    await expect(getSessionProfile(request('/api/reports/movements', headers))).resolves.toEqual(ssoProfile);
    expect(fixture.queries).toHaveLength(0);
    const response = await GET(request('/api/session', headers));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ role: 'owner', profile: {
      id: uuid(3), role: 'owner', business_id: uuid(1), assigned_store_id: null,
      first_name: 'Ana', last_name: 'Paz',
    } });
    expect(fixture.queries).toHaveLength(1)
    expect(fixture.queries[0].text).toContain('select "first_name", "last_name" from "users"')
    expect(fixture.queries[0].params.slice(0,2)).toEqual([uuid(3), uuid(1)])
  });

  it.each([
    ['GET', '/api/reports/movements?page=1'], ['GET', '/api/expected-payments'],
    ['GET', '/api/integrations'], ['GET', '/api/notification-preferences'],
    ['POST', '/api/push/devices'], ['DELETE', '/api/push/devices'], ['POST', '/api/mobile/payment-hints'],
  ])('admite bearer móvil en %s %s', async (method, path) => {
    await expect(getSessionProfile(request(path, { authorization }, method))).resolves.toEqual(legacyProfile);
  });

  it.each([
    ['GET', '/api/session'], ['POST', '/api/integrations'], ['GET', '/api/push/devices'],
    ['GET', '/api/reports/movements/extra'], ['POST', '/api/mobile/other'],
  ])('rechaza bearer fuera del contrato móvil en %s %s', async (method, path) => {
    await expect(getSessionProfile(request(path, { authorization }, method))).resolves.toBeNull();
  });
});