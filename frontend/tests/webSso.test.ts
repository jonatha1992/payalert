import { POST as mobileLogin, DELETE as mobileLogout } from '@/app/api/mobile/session/route';
import { GET as movements } from '@/app/api/reports/movements/route';
import { GET as webSession } from '@/app/api/session/route';
import { createHash } from 'node:crypto';
import { testDatabase, uuid } from './database';
import { businesses, users, stores, web_sso_sessions, web_sso_identities } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '@/app/api/auth/sso/login/route';
import { POST as logout } from '@/app/api/auth/sso/logout/route';
import { getServiceClient } from '@/lib/server/db';
import { getWebSsoProfile } from '@/lib/server/webSso';
import { authRateLimiter } from '@/lib/security/rateLimiter';

vi.mock('@/lib/server/db', () => ({ getServiceClient: vi.fn() }));
vi.mock('@/lib/security/rateLimiter', () => ({ authRateLimiter: { check: vi.fn() } }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured: vi.fn() }));

const APP = 'https://payalert.example.test';
const PROVIDER = 'https://control.example.test';

const COOKIE = '__Host-payalert_sso';
const REMOTE = 'remote-session-fixture';
const CONTROL_ID = 'control-user-fixture';
const USER_ID = '8cab0ac5-ab05-42ef-a101-5af990831131';
const FREE = { status: 'free', plan_code: 'starter', plan_name: 'Inicial', expires_at: null, is_paid: false, features: ['basic'] };
const ACTIVE = { active: true, user_id: CONTROL_ID, entitlement: FREE };
const INPUT = { email: ' Tester@Example.test ', password: 'fixture pass ' };
const REMOTE_LOGIN = { session_id: REMOTE, user: { id: CONTROL_ID, email: 'tester@example.test' }, expires_in: 43_200, entitlement: FREE };
const USER = { id: USER_ID, role: 'owner', business_id: uuid(1), assigned_store_id: null as string | null };

let fixture: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => { fixture = await testDatabase() }, 30000);
const sessions = () => fixture.db.select().from(web_sso_sessions);
const transport = vi.fn<typeof fetch>();
let introspection: unknown;
let logoutStatus: number;

function request(options: { action?: 'login' | 'logout'; origin?: string | null; token?: string; body?: string; fetchSite?: string } = {}) {
  const { action = 'login', origin = APP, token, body, fetchSite = 'same-origin' } = options;
  const headers = new Headers({ 'Content-Type': 'application/json', 'Sec-Fetch-Site': fetchSite, 'X-Forwarded-For': '192.0.2.4' });
  if (origin !== null) headers.set('Origin', origin);
  if (token) headers.set('Cookie', `${COOKIE}=${token}`);
  // The inbound URL/forwarded headers are not the source of truth for CSRF.
  return new NextRequest(`http://proxy.example.test/api/auth/sso/${action}`, {
    method: 'POST', headers, body: action === 'login' ? body ?? JSON.stringify(INPUT) : undefined,
  });
}

const keyOf = (token: string) => createHash('sha256').update(token).digest('hex');

async function fixtureFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (url.origin === PROVIDER) {
    if (url.pathname === '/sso/password') return Response.json(REMOTE_LOGIN);
    if (url.pathname === '/sso/introspect') return Response.json(introspection);
    if (url.pathname === '/sso/logout') return Response.json({ ok: logoutStatus === 200 }, { status: logoutStatus });
  }
  throw new Error('Unexpected test transport destination');
}

beforeEach(async () => {
  vi.stubEnv('PAYALERT_WEB_SSO_ORIGIN', APP);
  vi.stubEnv('PAYALERT_WEB_SSO_PROVIDER_ORIGIN', PROVIDER);
  vi.stubEnv('PAYALERT_WEB_SSO_CLIENT_ID', 'payalert-fixture');
  vi.stubEnv('PAYALERT_WEB_SSO_CLIENT_SECRET', 'fixture-only-secret');
  const { db } = fixture;
  await db.delete(users);
  await db.delete(businesses);
  await db.insert(businesses).values([uuid(1), uuid(2)].map(id => ({ id, name: id })));
  await db.insert(stores).values({ id: uuid(3), business_id: uuid(2), name: 'Store' });
  await db.insert(users).values({ ...USER, email: REMOTE_LOGIN.user.email });
  await db.insert(web_sso_identities).values({ control_apps_user_id: CONTROL_ID, payalert_user_id: USER_ID });
  fixture.queries.length = 0;
  introspection = ACTIVE;
  logoutStatus = 200;
  transport.mockReset().mockImplementation(fixtureFetch);
  vi.stubGlobal('fetch', transport);
  vi.mocked(authRateLimiter.check).mockReset().mockResolvedValue({ allowed: true, remaining: 4, retryAfter: 60 });
  vi.mocked(getServiceClient).mockReset().mockReturnValue(fixture.store);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function loginToken(): Promise<string> {
  const response = await login(request());
  expect(response.status).toBe(200);
  const token = response.cookies.get(COOKIE)?.value;
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return token!;
}

const providerCalls = () => transport.mock.calls.filter(([url]) => String(url).startsWith(`${PROVIDER}/`));

describe('mandatory SSO', () => {
  it('fails closed with incomplete configuration', async () => {
    vi.stubEnv('PAYALERT_WEB_SSO_PROVIDER_ORIGIN', undefined);
    for (const handler of [login, logout]) {
      const response = await handler(request());
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    for (const provider of ['http://control.example.test', 'http://127.0.0.1.example.test', 'http://10.0.0.5']) {
      vi.stubEnv('PAYALERT_WEB_SSO_PROVIDER_ORIGIN', provider);
      expect((await login(request())).status).toBe(503);
    }
    expect(transport).not.toHaveBeenCalled();
    expect(authRateLimiter.check).not.toHaveBeenCalled();
  });

  it.each([null, 'null', 'https://attacker.example.test', `${APP}.example.test`])('rejects Origin %s on both actions', async origin => {
    expect((await login(request({ origin }))).status).toBe(403);
    expect((await logout(request({ origin, action: 'logout' }))).status).toBe(403);
    expect((await login(request({ fetchSite: 'same-site' }))).status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
    expect(authRateLimiter.check).not.toHaveBeenCalled();
  });

  it('rate-limits both actions before any SSO transport and rejects malformed or oversized JSON', async () => {
    vi.mocked(authRateLimiter.check).mockResolvedValueOnce({ allowed: false, retryAfter: 13, remaining: 0 });
    const limited = await login(request());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('13');
    expect(limited.headers.get('cache-control')).toBe('no-store');
    vi.mocked(authRateLimiter.check).mockResolvedValueOnce({ allowed: false, retryAfter: 9, remaining: 0 });
    expect((await logout(request({ action: 'logout' }))).status).toBe(429);
    expect(authRateLimiter.check).toHaveBeenNthCalledWith(1, 'web-sso:login:192.0.2.4');
    expect(authRateLimiter.check).toHaveBeenNthCalledWith(2, 'web-sso:logout:192.0.2.4');
    expect((await login(request({ body: '{' }))).status).toBe(400);
    expect((await login(request({ body: JSON.stringify({ ...INPUT, pad: 'x'.repeat(17_000) }) }))).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });

  it('keeps an opaque HTTPS cookie, hashes it server-side and revalidates current scoped permissions without cache', async () => {
    const response = await login(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
    // The owner callback from Mercado Pago is a cross-site top-level GET and needs the session cookie.
    expect(response.headers.get('set-cookie')).toMatch(/Path=\/.*Secure.*HttpOnly.*SameSite=lax/i);
    const token = response.cookies.get(COOKIE)?.value ?? '';
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(response.headers.get('set-cookie')).not.toContain(REMOTE);
    const expiry = Date.parse((await sessions()).find(r => r.token_hash === keyOf(token))?.expires_at ?? '');
    expect(expiry - Date.now()).toBeGreaterThan(7 * 60 * 60 * 1000);
    expect(expiry - Date.now()).toBeLessThanOrEqual(8 * 60 * 60 * 1000);
    expect((await sessions()).find(r => r.token_hash === keyOf(token))).toMatchObject({ remote_session_id: REMOTE, control_apps_user_id: CONTROL_ID, payalert_user_id: USER_ID });
    expect(JSON.stringify(await sessions())).not.toContain(token);
    const [password] = providerCalls();
    expect(password[0]).toBe(`${PROVIDER}/sso/password`);
    expect(JSON.parse(String(password[1]?.body))).toEqual({ client_id: 'payalert-fixture', client_secret: 'fixture-only-secret', email: 'tester@example.test', password: INPUT.password });
    expect(password[1]).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' });

    expect(await getWebSsoProfile(request({ token }))).toMatchObject({ userId: USER_ID, role: 'owner' });
    await fixture.db.update(users).set({ role: 'employee', business_id: uuid(2), assigned_store_id: uuid(3) }).where(eq(users.id, USER_ID));
    expect(await getWebSsoProfile(request({ token }))).toEqual({ userId: USER_ID, role: 'employee', businessId: uuid(2), assignedStoreId: uuid(3) });
    introspection = { active: false };
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    const checks = providerCalls().filter(([url]) => String(url).endsWith('/introspect'));
    expect(checks).toHaveLength(4);
    for (const [, init] of checks) expect(init).toMatchObject({ cache: 'no-store', body: expect.stringContaining(REMOTE) });
    expect(fixture.queries.filter(q => q.text.includes('inner join "users"')).length).toBeGreaterThan(1);
  });

  it.each([401, 403, 429, 502])('never falls back on a provider status %s', async status => {
    transport.mockResolvedValueOnce(Response.json({ error: 'fixture_failure' }, { status, headers: { 'Retry-After': '45' } }));
    const response = await login(request());
    expect(response.status).toBe(status === 502 ? 503 : status);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(transport).toHaveBeenCalledTimes(1);
    if (status === 429) expect(response.headers.get('retry-after')).toBe('45');
  });

  it.each([
    [{ active: 'true', user_id: CONTROL_ID, entitlement: FREE }, 503],
    [{ ...ACTIVE, entitlement: null }, 503],
    [{ ...ACTIVE, entitlement: { ...FREE, status: 'expired', expires_at: '2000-01-01T00:00:00.000Z' } }, 403],
    [{ ...ACTIVE, entitlement: { ...FREE, status: 'active', expires_at: '2000-01-01T00:00:00.000Z' } }, 403],
    [{ ...ACTIVE, user_id: 'wrong-id' }, 403],
    [{ active: false }, 403],
  ])('rejects an unusable introspection %j with %i', async (value, status) => {
    introspection = value;
    const response = await login(request());
    expect(response.status).toBe(status);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect((await sessions()).length).toBe(0);
    expect(providerCalls().at(-1)?.[0]).toBe(`${PROVIDER}/sso/logout`);
  });

  it('does not link by email or provision a user if the explicit mapping is absent', async () => {
    await fixture.db.delete(web_sso_identities);
    fixture.queries.length = 0;
    expect((await login(request())).status).toBe(403);
    expect((await sessions()).length).toBe(0);
    const dbCalls = fixture.queries.filter(q => q.text.includes('web_sso_identities'));
    expect(dbCalls).toHaveLength(1);
    expect(dbCalls[0].params).toContain(CONTROL_ID);
    expect(dbCalls[0].text).toMatch(/^select /);
    expect(await fixture.db.select().from(users)).toHaveLength(1);
  });

  it('denies a remapped, removed or expired local session and a provider outage', async () => {
    const token = await loginToken();
    const saved = (await sessions())[0];
    await fixture.db.delete(web_sso_identities);
    await fixture.db.insert(users).values({ id: uuid(4), email: 'other@example.test', role: 'owner' });
    await fixture.db.insert(web_sso_identities).values({ control_apps_user_id: CONTROL_ID, payalert_user_id: uuid(4) });
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    await fixture.db.delete(web_sso_identities);
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    await fixture.db.insert(web_sso_identities).values({ control_apps_user_id: CONTROL_ID, payalert_user_id: USER_ID });
    await fixture.db.insert(web_sso_sessions).values(saved);
    transport.mockRejectedValueOnce(new TypeError('fixture outage'));
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    await fixture.db.update(web_sso_sessions).set({ expires_at: '2000-01-01T00:00:00.000Z' });
    const before = providerCalls().length;
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    expect(providerCalls()).toHaveLength(before);
  });

  it('accepts a valid login when the provider needs longer than 4 seconds under load', async () => {
    vi.useFakeTimers();
    transport.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 6_000));
      return Response.json(REMOTE_LOGIN);
    });
    const waiting = login(request());
    await vi.advanceTimersByTimeAsync(6_000);
    const response = await waiting;
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).not.toBeNull();
    expect((await sessions()).length).toBe(1);
  });

  it('caps the shared deadline even after the provider sent response headers', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    transport.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 9_000));
      return Response.json(REMOTE_LOGIN);
    }).mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { headers: { 'Content-Type': 'application/json' } }));
    const waiting = login(request());
    await vi.advanceTimersByTimeAsync(10_000);
    const response = await waiting;
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
    expect(providerCalls()[1][1]?.signal?.aborted).toBe(true);
    expect((await sessions()).length).toBe(0);
  });

  it.each([200, 502])('revokes locally first and clears the cookie even if remote logout returns %i', async status => {
    const token = await loginToken();
    logoutStatus = status;
    introspection = { active: false };
    const callsBefore = transport.mock.calls.length;
    let revoked = false;
    transport.mockImplementationOnce(async (input, init) => {
      revoked = (await sessions()).length === 0;
      return fixtureFetch(input, init);
    });
    const response = await logout(request({ token, action: 'logout' }));
    expect(response.status).toBe(status === 200 ? 200 : 503);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await sessions()).some(r => r.token_hash === keyOf(token))).toBe(false);
    const [remote] = transport.mock.calls.slice(callsBefore);
    expect(revoked).toBe(true);
    expect(remote[0]).toBe(`${PROVIDER}/sso/logout`);
    expect(JSON.parse(String(remote[1]?.body)).session_id).toBe(REMOTE);
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    expect((await logout(request({ token, action: 'logout' }))).status).toBe(200);
  });

  it('does not report logout or discard the retryable cookie after failed local revocation', async () => {
    const token = await loginToken();
    await fixture.client.exec("CREATE FUNCTION fail_revoke() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture'; END $$; CREATE TRIGGER fail_revoke BEFORE DELETE ON web_sso_sessions FOR EACH ROW EXECUTE FUNCTION fail_revoke()");
    const response = await logout(request({ token, action: 'logout' }));
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(providerCalls().some(([url]) => String(url).endsWith('/logout'))).toBe(false);
    expect((await sessions()).some(r => r.token_hash === keyOf(token))).toBe(true);
    await fixture.client.exec('DROP TRIGGER fail_revoke ON web_sso_sessions');
  });
});
const mobile = (token: string, path = '/api/reports/movements', headers = {}) =>
  new NextRequest(APP + path, { headers: { authorization: 'Bearer ' + token, ...headers },
    method: path === '/api/mobile/session' ? 'DELETE' : 'GET' });
async function signInMobile() {
  const result = await mobileLogin(request({ origin: null }));
  expect(result.status).toBe(200);
  expect(result.headers.has('set-cookie')).toBe(false);
  const { token, expiresAt } = await result.json();
  expect(expiresAt - Date.now()).toBeGreaterThan(11 * 3600_000);
  expect(await sessions()).toMatchObject([{ channel: 'mobile', token_hash: keyOf(token) }]);
  return token;
}

it('authenticates mobile movements and rechecks entitlement, cookie precedence and expiry', async () => {
  const token = await signInMobile();
  expect((await movements(mobile(token))).status).toBe(200);
  expect((await webSession(mobile(token, '/api/session'))).status).toBe(401);
  expect((await webSession(request({ token }))).status).toBe(401);
  expect((await movements(mobile(token, undefined, { cookie: COOKIE + '=bad' }))).status).toBe(401);
  introspection = { active: false };
  expect((await movements(mobile(token))).status).toBe(401);
  introspection = ACTIVE;
  await fixture.db.update(web_sso_sessions).set({ expires_at: '2000-01-01T00:00:00Z' });
  expect((await movements(mobile(token))).status).toBe(401);
});

it('prevents cross-channel read and revocation', async () => {
  const token = await loginToken();
  expect((await movements(mobile(token))).status).toBe(401);
  expect((await mobileLogout(mobile(token, '/api/mobile/session'))).status).toBe(401);
  expect(await sessions()).toMatchObject([{ channel: 'web' }]);
});

it('deletes mobile session locally and remotely only on mobile logout', async () => {
  const token = await signInMobile();
  await logout(request({ action: 'logout', token }));
  expect(await sessions()).toHaveLength(1);
  const response = await mobileLogout(mobile(token, '/api/mobile/session'));
  expect(response.status).toBe(200);
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(await sessions()).toHaveLength(0);
  expect(providerCalls().at(-1)?.[0]).toBe(PROVIDER + '/sso/logout');
});

it('checks mobile origin, credentials and shared attempt budget', async () => {
  for (const handler of [mobileLogin, mobileLogout]) {
    expect((await handler(request({ origin: PROVIDER }))).status).toBe(403);
  }
  expect((await mobileLogin(request({ body: '{}' }))).status).toBe(400);
  vi.mocked(authRateLimiter.check).mockResolvedValueOnce({ allowed: false, remaining: 0, retryAfter: 5 });
  expect((await mobileLogin(request({ origin: null }))).status).toBe(429);
  expect(transport).not.toHaveBeenCalled();
});
