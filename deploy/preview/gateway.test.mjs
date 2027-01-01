import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { controlAppsUserId, credentials, ssoClient } from './fixtures.mjs';
import { createGateway } from './gateway.mjs';

let server;
let next;
let base;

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
test('el gateway conserva las redirecciones y cookies de Next', async () => {
  const response = await fetch(`${base}/dashboard`, { redirect: 'manual' });
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/login');
  assert.deepEqual(response.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/']);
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
