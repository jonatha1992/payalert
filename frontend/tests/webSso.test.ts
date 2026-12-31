import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '@/app/api/auth/sso/login/route';
import { POST as logout } from '@/app/api/auth/sso/logout/route';
import { getServiceClient } from '@/lib/server/bootstrapOwner';
import { getWebSsoProfile } from '@/lib/server/webSso';
import { authRateLimiter } from '@/lib/security/rateLimiter';

vi.mock('@/lib/server/bootstrapOwner', () => ({ getServiceClient: vi.fn() }));
vi.mock('@/lib/security/rateLimiter', () => ({ authRateLimiter: { check: vi.fn() } }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured: vi.fn() }));

const APP = 'https://payalert.example.test';
const PROVIDER = 'https://control.example.test';
const STORE = 'https://db.example.test';
const COOKIE = '__Host-payalert_sso';
const REMOTE = 'remote-session-fixture';
const CONTROL_ID = 'control-user-fixture';
const USER_ID = '8cab0ac5-ab05-42ef-a101-5af990831131';
const FREE = { status: 'free', plan_code: 'starter', plan_name: 'Inicial', expires_at: null, is_paid: false, features: ['basic'] };
const ACTIVE = { active: true, user_id: CONTROL_ID, entitlement: FREE };
const INPUT = { email: ' Tester@Example.test ', password: 'fixture pass ' };
const REMOTE_LOGIN = { session_id: REMOTE, user: { id: CONTROL_ID, email: 'tester@example.test' }, expires_in: 43_200, entitlement: FREE };
const USER = { id: USER_ID, role: 'owner', business_id: 'fixture-business', assigned_store_id: null as string | null };

type Row = { token_hash: string; remote_session_id: string; control_apps_user_id: string; payalert_user_id: string; expires_at: string };
const rows = new Map<string, Row>();
const transport = vi.fn<typeof fetch>();
let profile: typeof USER | null;
let introspection: unknown;
let logoutStatus: number;
let dbDeleteStatus: number;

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
  if (url.origin === STORE && url.pathname === '/rest/v1/web_sso_identities') {
    const valid = url.searchParams.get('control_apps_user_id') === `eq.${CONTROL_ID}`;
    return Response.json(valid && profile ? [{ users: profile }] : []);
  }
  if (url.origin === STORE && url.pathname === '/rest/v1/web_sso_sessions') {
    const hash = url.searchParams.get('token_hash')?.slice(3) ?? '';
    const row = rows.get(hash);
    if (init?.method === 'POST') {
      const added = JSON.parse(String(init.body)) as Row;
      rows.set(added.token_hash, added);
      return new Response(null, { status: 201 });
    }
    if (init?.method === 'DELETE') {
      if (dbDeleteStatus !== 200) return Response.json({ message: 'fixture failure' }, { status: dbDeleteStatus });
      rows.delete(hash);
      return Response.json(row ? [row] : []);
    }
    const expiresAfter = url.searchParams.get('expires_at')?.slice(3) ?? '';
    return Response.json(row && row.expires_at > expiresAfter ? [row] : []);
  }
  throw new Error('Unexpected test transport destination');
}

beforeEach(() => {
  vi.stubEnv('PAYALERT_WEB_SSO_ENABLED', 'true');
  vi.stubEnv('PAYALERT_WEB_SSO_ORIGIN', APP);
  vi.stubEnv('PAYALERT_WEB_SSO_PROVIDER_ORIGIN', PROVIDER);
  vi.stubEnv('PAYALERT_WEB_SSO_CLIENT_ID', 'payalert-fixture');
  vi.stubEnv('PAYALERT_WEB_SSO_CLIENT_SECRET', 'fixture-only-secret');
  rows.clear();
  profile = { ...USER };
  introspection = ACTIVE;
  logoutStatus = dbDeleteStatus = 200;
  transport.mockReset().mockImplementation(fixtureFetch);
  vi.stubGlobal('fetch', transport);
  vi.mocked(authRateLimiter.check).mockReset().mockResolvedValue({ allowed: true, remaining: 4, retryAfter: 60 });
  vi.mocked(getServiceClient).mockReset().mockReturnValue(createClient(STORE, 'fixture-db-key', {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: transport },
  }));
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

describe('optional web SSO', () => {
  it('is disabled by default and broken configuration fails closed', async () => {
    vi.stubEnv('PAYALERT_WEB_SSO_ENABLED', undefined);
    for (const handler of [login, logout]) {
      const response = await handler(request());
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    vi.stubEnv('PAYALERT_WEB_SSO_ENABLED', 'true');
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
    const expiry = Date.parse(rows.get(keyOf(token))?.expires_at ?? '');
    expect(expiry - Date.now()).toBeGreaterThan(7 * 60 * 60 * 1000);
    expect(expiry - Date.now()).toBeLessThanOrEqual(8 * 60 * 60 * 1000);
    expect(rows.get(keyOf(token))).toMatchObject({ remote_session_id: REMOTE, control_apps_user_id: CONTROL_ID, payalert_user_id: USER_ID });
    expect(JSON.stringify([...rows.values()])).not.toContain(token);
    const [password] = providerCalls();
    expect(password[0]).toBe(`${PROVIDER}/sso/password`);
    expect(JSON.parse(String(password[1]?.body))).toEqual({ client_id: 'payalert-fixture', client_secret: 'fixture-only-secret', email: 'tester@example.test', password: INPUT.password });
    expect(password[1]).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' });

    expect(await getWebSsoProfile(request({ token }))).toMatchObject({ userId: USER_ID, role: 'owner' });
    profile = { ...USER, role: 'employee', business_id: 'other-business', assigned_store_id: 'new-store' };
    expect(await getWebSsoProfile(request({ token }))).toEqual({ userId: USER_ID, role: 'employee', businessId: 'other-business', assignedStoreId: 'new-store' });
    introspection = { active: false };
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    const checks = providerCalls().filter(([url]) => String(url).endsWith('/introspect'));
    expect(checks).toHaveLength(4);
    for (const [, init] of checks) expect(init).toMatchObject({ cache: 'no-store', body: expect.stringContaining(REMOTE) });
    const reads = transport.mock.calls.filter(([url, init]) => String(url).startsWith(STORE) && init?.method === 'GET');
    expect(reads).not.toHaveLength(0);
    for (const [, init] of reads) expect(new Headers(init?.headers).get('cache-control')).toBe('no-store');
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
    expect(rows.size).toBe(0);
    expect(providerCalls().at(-1)?.[0]).toBe(`${PROVIDER}/sso/logout`);
  });

  it('does not link by email or provision a user if the explicit mapping is absent', async () => {
    profile = null;
    expect((await login(request())).status).toBe(403);
    expect(rows.size).toBe(0);
    const dbCalls = transport.mock.calls.filter(([url]) => String(url).startsWith(STORE));
    expect(dbCalls).toHaveLength(1);
    expect(String(dbCalls[0][0])).toContain(`control_apps_user_id=eq.${CONTROL_ID}`);
    expect(dbCalls[0][1]?.method).toBe('GET');
  });

  it('denies a remapped, removed or expired local session and a provider outage', async () => {
    const token = await loginToken();
    profile = { ...USER, id: 'remapped-user' };
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    profile = null;
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    profile = USER;
    transport.mockImplementationOnce(fixtureFetch).mockRejectedValueOnce(new TypeError('fixture outage'));
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    const row = rows.get(keyOf(token))!;
    row.expires_at = '2000-01-01T00:00:00.000Z';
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
    expect(rows.size).toBe(1);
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
    expect(rows.size).toBe(0);
  });

  it.each([200, 502])('revokes locally first and clears the cookie even if remote logout returns %i', async status => {
    const token = await loginToken();
    logoutStatus = status;
    introspection = { active: false };
    const callsBefore = transport.mock.calls.length;
    const response = await logout(request({ token, action: 'logout' }));
    expect(response.status).toBe(status === 200 ? 200 : 503);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(rows.has(keyOf(token))).toBe(false);
    const [local, remote] = transport.mock.calls.slice(callsBefore);
    expect(local[1]?.method).toBe('DELETE');
    expect(remote[0]).toBe(`${PROVIDER}/sso/logout`);
    expect(JSON.parse(String(remote[1]?.body)).session_id).toBe(REMOTE);
    expect(await getWebSsoProfile(request({ token }))).toBeNull();
    expect((await logout(request({ token, action: 'logout' }))).status).toBe(200);
  });

  it('does not report logout or discard the retryable cookie after failed local revocation', async () => {
    const token = await loginToken();
    dbDeleteStatus = 500;
    const response = await logout(request({ token, action: 'logout' }));
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(providerCalls().some(([url]) => String(url).endsWith('/logout'))).toBe(false);
    expect(rows.has(keyOf(token))).toBe(true);
  });
});