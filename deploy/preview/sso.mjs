import { randomUUID } from 'node:crypto';
import { controlAppsUserId, credentials, ssoClient } from './fixtures.mjs';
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
