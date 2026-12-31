import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { businessId, controlAppsUserId, credentials, ownerId, ssoClient } from './fixtures.mjs';
import { createGateway } from './gateway.mjs';
import { anonKey, serviceKey } from './supabase.mjs';

let server;
let next;
let base;
const users = `/rest/v1/users?id=eq.${ownerId}`;
const business = `business_id=eq.${businessId}`;
const service = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
const anon = { apikey: anonKey };
const object = { accept: 'application/vnd.pgrst.object+json' };
const passwordToken = '/auth/v1/token?grant_type=password';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

before(async () => {
  next = createServer((req, res) => {
    res.writeHead(307, { location: '/login', 'set-cookie': ['a=1; Path=/', 'b=2; Path=/'] }).end();
  });
  server = createGateway(await listen(next));
  base = `http://127.0.0.1:${await listen(server)}`;
});
after(async () => {
  for (const instance of [server, next]) await new Promise(resolve => instance.close(resolve));
});

const api = (path, headers, method = 'GET', body) => fetch(`${base}/supabase${path}`, {
  headers: { ...headers, ...(body && { 'content-type': 'application/json' }) }, method,
  body: body && JSON.stringify(body),
});

async function login() {
  const response = await api(passwordToken, anon, 'POST', credentials);
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.user.id, ownerId);
  return { ...anon, authorization: `Bearer ${session.access_token}` };
}

test('el gateway conserva las redirecciones y cookies de Next', async () => {
  const response = await fetch(`${base}/dashboard`, { redirect: 'manual' });
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/login');
  assert.deepEqual(response.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/']);
});

test('sólo las credenciales ficticias habilitan el perfil owner', async () => {
  assert.equal((await api(passwordToken, anon, 'POST', { ...credentials, password: 'incorrecta' })).status, 400);
  assert.equal((await api(users, anon)).status, 401);
  assert.equal((await api(passwordToken, { ...anon, origin: 'https://otro.test' }, 'POST', credentials)).status, 403);
  const auth = await login();
  assert.equal((await api('/auth/v1/user', { ...auth, authorization: 'Bearer invalido' })).status, 401);
  assert.equal((await (await api('/auth/v1/user', auth)).json()).id, ownerId);
  const profile = await api(`${users}&select=id,role,business_id`, { ...auth, ...object });
  assert.deepEqual(await profile.json(), { id: ownerId, role: 'owner', business_id: businessId });
  assert.equal((await api(`/rest/v1/expected_payments?${business}`, auth)).status, 401);
});

test('listado y detalle están acotados al fixture confirmado, con conteo y filtros', async () => {
  const path = `/rest/v1/expected_payments?${business}`;
  const expiration = `&status=eq.WAITING&expires_at=lt.${new Date().toISOString()}`;
  assert.equal((await api(`${path}${expiration}`, service, 'PATCH', { status: 'EXPIRED' })).status, 204);
  assert.equal((await api(`${path}${expiration}`, service, 'PATCH', { status: 'CANCELLED' })).status, 405);
  const list = await api(`${path}&limit=1`, { ...service, prefer: 'count=exact' });
  assert.equal(list.headers.get('content-range'), '0-0/1');
  const [charge] = await list.json();
  assert.equal(charge.status, 'MATCHED');
  assert.equal(charge.reference, 'QA Tester Hub - cobro confirmado');
  assert.equal(charge.created_at.slice(0, 10), new Date().toISOString().slice(0, 10));
  const detail = await api(`${path}&id=eq.${charge.id}`, { ...service, ...object });
  assert.deepEqual(await detail.json().then(row => [row.id, row.status, row.matched_transaction_id]),
    [charge.id, 'MATCHED', charge.matched_transaction_id]);
  assert.deepEqual(await (await api('/rest/v1/expected_payments?business_id=eq.otro', service)).json(), []);
  assert.equal((await api(`${path}&id=eq.inexistente`, { ...service, ...object })).status, 406);
  assert.deepEqual(await (await api(`/rest/v1/payment_connections?${business}`, service)).json(), []);
  assert.deepEqual(await (await api(`/rest/v1/transactions?${business}&created_at=lt.2000-01-01&limit=10`, service)).json(), []);
});

test('el RPC limita solicitudes y lo no implementado no devuelve éxito', async () => {
  const rpc = '/rest/v1/rpc/rate_limit_hit';
  const body = { p_key: 'test:charge', p_window_seconds: 60, p_limit: 1 };
  assert.equal((await api(rpc, anon, 'POST', body)).status, 401);
  assert.equal((await (await api(rpc, service, 'POST', body)).json())[0].allowed, true);
  assert.equal((await (await api(rpc, service, 'POST', body)).json())[0].allowed, false);
  assert.equal((await api('/rest/v1/expected_payments?campo=eq.mal', service)).status, 400);
  assert.equal((await api('/rest/v1/tabla_desconocida', service)).status, 404);
  assert.equal((await api('/auth/v1/token?grant_type=refresh_token', anon, 'POST', {})).status, 404);
});

const client = { client_id: ssoClient.id, client_secret: ssoClient.secret };
const sso = (action, body) => fetch(`${base}/sso/${action}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

test('el proveedor SSO exige cliente y clave, y cierra la sesión remota', async () => {
  assert.equal((await sso('password', { ...credentials, client_id: client.client_id, client_secret: 'otro' })).status, 401);
  assert.equal((await sso('password', { ...client, ...credentials, password: 'incorrecta' })).status, 401);
  assert.equal((await sso('refresh', client)).status, 404);
  const remote = await (await sso('password', { ...client, ...credentials })).json();
  assert.equal(remote.user.id, controlAppsUserId);
  const check = async () => (await (await sso('introspect', { ...client, session_id: remote.session_id })).json()).active;
  assert.equal(await check(), true);
  assert.equal((await sso('logout', { ...client, session_id: remote.session_id })).status, 200);
  assert.equal(await check(), false);
});

test('las sesiones web exigen clave de servicio, vencen y se revocan una sola vez', async () => {
  const hash = 'a'.repeat(64);
  const row = { token_hash: hash, remote_session_id: ownerId, control_apps_user_id: controlAppsUserId, payalert_user_id: ownerId, expires_at: '2030-01-01T00:00:00.000Z' };
  const path = `/rest/v1/web_sso_sessions?token_hash=eq.${hash}`;
  const identities = '/rest/v1/web_sso_identities?control_apps_user_id=eq.';
  assert.equal((await api(path, anon)).status, 401);
  assert.equal((await (await api(`${identities}${controlAppsUserId}`, service)).json())[0].users.id, ownerId);
  assert.deepEqual(await (await api(`${identities}${ownerId}`, service)).json(), []);
  assert.deepEqual(await (await api(`${users}&${business}&select=first_name,last_name`, service)).json(), [{ first_name: 'owner', last_name: 'de prueba' }]);
  assert.equal((await api('/rest/v1/web_sso_sessions', service, 'POST', row)).status, 201);
  assert.equal((await (await api(`${path}&expires_at=gt.2029-01-01T00:00:00.000Z`, service)).json()).length, 1);
  assert.deepEqual(await (await api(`${path}&expires_at=gt.2031-01-01T00:00:00.000Z`, service)).json(), []);
  assert.deepEqual(await (await api(path, service, 'DELETE')).json(), [{ remote_session_id: ownerId }]);
  assert.deepEqual(await (await api(path, service, 'DELETE')).json(), []);
});
