import { randomUUID } from 'node:crypto';
import { controlAppsUserId, credentials, ownerId, seed, ssoClient } from './fixtures.mjs';
import { FixtureError, json, matchesSecret, readBody } from './http.mjs';

const ttl = 3600;
const entitlement = { status: 'free', plan_code: 'free', plan_name: 'Gratis', is_paid: false, features: [], expires_at: null };

/** Contrato server-to-server de Control Apps que usa PayAlert: password, introspect y logout. */
export function createSsoProvider() {
  const active = new Set();
  return async function handle(req, res, url) {
    try {
      const action = url.pathname.slice('/sso/'.length);
      if (req.method !== 'POST' || !['password', 'introspect', 'logout'].includes(action)) throw new FixtureError(404, 'Endpoint no simulado');
      const body = await readBody(req);
      if (body.client_id !== ssoClient.id || !matchesSecret(body.client_secret, ssoClient.secret)) throw new FixtureError(401, 'invalid_client');
      if (action === 'password') {
        if (body.email !== credentials.email || !matchesSecret(body.password, credentials.password)) throw new FixtureError(401, 'invalid_credentials');
        const sessionId = randomUUID();
        active.add(sessionId);
        return json(res, 200, { session_id: sessionId, user: { id: controlAppsUserId, email: credentials.email }, expires_in: ttl, entitlement });
      }
      if (action === 'logout') {
        active.delete(body.session_id);
        return json(res, 200, { ok: true });
      }
      return json(res, 200, active.has(body.session_id) ? { active: true, user_id: controlAppsUserId, entitlement } : { active: false });
    } catch (error) {
      if (!(error instanceof FixtureError)) throw error;
      return json(res, error.status, { error: error.message });
    }
  };
}

function filter(params, column, operator) {
  const value = params.get(column);
  if (!value?.startsWith(`${operator}.`)) throw new FixtureError(400, `Falta el filtro ${column}`);
  return value.slice(operator.length + 1);
}

/** Tablas web_sso_identities y web_sso_sessions, solo con las consultas de webSsoStore. */
export function createSsoTables() {
  const sessions = new Map();
  return async function handle(req, res, url) {
    const { searchParams: params, pathname } = url;
    const table = pathname.split('/').at(-1);
    if (table === 'web_sso_identities' && req.method === 'GET') {
      const linked = filter(params, 'control_apps_user_id', 'eq') === controlAppsUserId;
      const { id, role, business_id, assigned_store_id } = seed(new Date()).users.find(user => user.id === ownerId);
      return json(res, 200, linked ? [{ users: { id, role, business_id, assigned_store_id } }] : []);
    }
    if (table !== 'web_sso_sessions') throw new FixtureError(404, 'Endpoint no simulado');
    if (req.method === 'POST') {
      const row = await readBody(req);
      if (!/^[0-9a-f]{64}$/.test(row.token_hash) || row.payalert_user_id !== ownerId) throw new FixtureError(400, 'Sesión inválida');
      sessions.set(row.token_hash, row);
      res.writeHead(201).end();
      return;
    }
    const hash = filter(params, 'token_hash', 'eq');
    const row = sessions.get(hash);
    if (req.method === 'GET') {
      const alive = row && Date.parse(row.expires_at) > Date.parse(filter(params, 'expires_at', 'gt'));
      if (!alive) return json(res, 200, []);
      const { remote_session_id, control_apps_user_id, payalert_user_id, expires_at } = row;
      return json(res, 200, [{ remote_session_id, control_apps_user_id, payalert_user_id, expires_at }]);
    }
    if (req.method !== 'DELETE') throw new FixtureError(405, 'Método no simulado');
    sessions.delete(hash);
    return json(res, 200, row ? [{ remote_session_id: row.remote_session_id }] : []);
  };
}
