import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/session/route';
import { getSessionProfile } from '@/lib/server/session';
import { getWebSsoProfile } from '@/lib/server/webSso';
import { proxy } from '@/proxy';

const { ssrClient, bearerClient, legacyGetUser, bearerGetUser, from, select, eq } = vi.hoisted(() => ({
  ssrClient: vi.fn(), bearerClient: vi.fn(), legacyGetUser: vi.fn(), bearerGetUser: vi.fn(),
  from: vi.fn(), select: vi.fn(), eq: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({ createServerClient: ssrClient }));
vi.mock('@supabase/supabase-js', () => ({ createClient: bearerClient }));
vi.mock('@/lib/server/bootstrapOwner', () => ({ getServiceClient: () => ({ from }) }));
vi.mock('@/lib/server/webSso', () => ({ getWebSsoProfile: vi.fn() }));

const APP = 'https://payalert.example.test';
const ssoProfile = { userId: 'sso-user', role: 'owner', businessId: 'sso-business', assignedStoreId: null } as const;
const legacyRow = { id: 'legacy-user', role: 'employee', business_id: 'legacy-business', assigned_store_id: 'store' };
const legacyProfile = { userId: legacyRow.id, role: legacyRow.role, businessId: legacyRow.business_id, assignedStoreId: legacyRow.assigned_store_id };
const ssoCookie = '__Host-payalert_sso=fixture';
const legacyCookie = 'sb-fixture-auth-token=fixture';
const authorization = 'Bearer mobile-fixture';

function request(path: string, headers?: HeadersInit, method = 'GET') {
  return new NextRequest(`${APP}${path}`, { headers, method });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('PAYALERT_WEB_SSO_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://supabase.example.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture-anon');
  vi.mocked(getWebSsoProfile).mockResolvedValue(null);
  legacyGetUser.mockResolvedValue({ data: { user: { id: legacyRow.id } } });
  bearerGetUser.mockResolvedValue({ data: { user: { id: legacyRow.id } } });
  ssrClient.mockReturnValue({ auth: { getUser: legacyGetUser } });
  bearerClient.mockReturnValue({ auth: { getUser: bearerGetUser } });
  const query = { eq, maybeSingle: vi.fn().mockResolvedValue({ data: legacyRow }) };
  eq.mockReturnValue(query);
  select.mockReturnValue(query);
  from.mockReturnValue({ select });
});

afterEach(() => vi.unstubAllEnvs());

describe('guardas web SSO', () => {
  it('con flag apagada conserva proxy, cookie, bearer y callback legados', async () => {
    vi.stubEnv('PAYALERT_WEB_SSO_ENABLED', 'false');
    expect((await proxy(request('/login', { cookie: legacyCookie }))).headers.get('location')).toBe(`${APP}/dashboard`);
    expect((await proxy(request('/auth/callback'))).headers.get('x-middleware-next')).toBe('1');
    await expect(getSessionProfile(request('/api/session', { cookie: legacyCookie }))).resolves.toEqual(legacyProfile);
    await expect(getSessionProfile(request('/api/session', { authorization }))).resolves.toEqual(legacyProfile);
    expect(legacyGetUser).toHaveBeenCalledTimes(2);
    expect(bearerGetUser).toHaveBeenCalledWith('mobile-fixture');
    const response = await GET(request('/api/session', { cookie: legacyCookie }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ role: legacyProfile.role });
    expect(select).not.toHaveBeenCalledWith('first_name, last_name');
    expect(getWebSsoProfile).not.toHaveBeenCalled();
  });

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
    expect(ssrClient).not.toHaveBeenCalled();
  });

  it('no cae a Supabase si la cookie SSO es inválida ni acepta cookies legadas', async () => {
    const denied = await GET(request('/api/session', { cookie: `${ssoCookie}; ${legacyCookie}`, authorization }));
    expect(denied.status).toBe(401);
    expect(denied.headers.get('cache-control')).toBe('no-store');
    await expect(getSessionProfile(request('/api/push/devices', { cookie: ssoCookie, authorization }, 'POST'))).resolves.toBeNull();
    await expect(getSessionProfile(request('/api/push/devices', { cookie: legacyCookie }, 'POST'))).resolves.toBeNull();
    expect(ssrClient).not.toHaveBeenCalled();
    expect(bearerClient).not.toHaveBeenCalled();
  });

  it('prioriza una cookie SSO válida y entrega sólo el DTO del perfil sin cachear', async () => {
    vi.mocked(getWebSsoProfile).mockImplementation(async req =>
      req.cookies.get('__Host-payalert_sso')?.value === 'fixture' ? ssoProfile : null,
    );
    eq.mockReturnValue({ eq, maybeSingle: vi.fn().mockResolvedValue({ data: {
      first_name: 'Ana', last_name: 'Paz', email: 'private@example.test', internal: 'private',
    } }) });
    const headers = { cookie: `${ssoCookie}; ${legacyCookie}`, authorization };
    expect((await proxy(request('/login', headers))).headers.get('location')).toBe(`${APP}/dashboard`);
    expect((await proxy(request('/admin/users', headers))).headers.get('x-middleware-next')).toBe('1');
    await expect(getSessionProfile(request('/api/reports/movements', headers))).resolves.toEqual(ssoProfile);
    expect(from).not.toHaveBeenCalled();
    const response = await GET(request('/api/session', headers));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ role: 'owner', profile: {
      id: 'sso-user', role: 'owner', business_id: 'sso-business', assigned_store_id: null,
      first_name: 'Ana', last_name: 'Paz',
    } });
    expect(from).toHaveBeenCalledExactlyOnceWith('users');
    expect(select).toHaveBeenCalledExactlyOnceWith('first_name, last_name');
    expect(eq.mock.calls).toEqual([['id', 'sso-user'], ['business_id', 'sso-business']]);
    expect(ssrClient).not.toHaveBeenCalled();
    expect(bearerClient).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/api/reports/movements?page=1'], ['GET', '/api/expected-payments'],
    ['GET', '/api/integrations'], ['GET', '/api/notification-preferences'],
    ['POST', '/api/push/devices'], ['DELETE', '/api/push/devices'], ['POST', '/api/mobile/payment-hints'],
  ])('admite bearer móvil en %s %s', async (method, path) => {
    await expect(getSessionProfile(request(path, { authorization }, method))).resolves.toEqual(legacyProfile);
    expect(bearerGetUser).toHaveBeenCalledExactlyOnceWith('mobile-fixture');
    expect(ssrClient).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/api/session'], ['POST', '/api/integrations'], ['GET', '/api/push/devices'],
    ['GET', '/api/reports/movements/extra'], ['POST', '/api/mobile/other'],
  ])('rechaza bearer fuera del contrato móvil en %s %s', async (method, path) => {
    await expect(getSessionProfile(request(path, { authorization }, method))).resolves.toBeNull();
    expect(bearerClient).not.toHaveBeenCalled();
    expect(ssrClient).not.toHaveBeenCalled();
  });
});