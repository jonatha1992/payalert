import 'server-only';
import { jsonRecord, readSsoJson, ssoId, type WebSsoConfig } from './webSsoHttp';
import { logStructured } from './structuredLog';

type Action = 'password' | 'introspect' | 'logout';
export type SsoCredentials = { email: string; password: string };
export type RemoteSsoSession = { sessionId: string; userId: string; ttlSeconds: number };

export class WebSsoError extends Error {
  constructor(readonly status: 401 | 403 | 429 | 503, readonly retryAfter?: string) {
    super('web_sso_failed');
  }
}

function entitled(value: unknown, now: number): boolean {
  const row = jsonRecord(value);
  if (!row || typeof row.plan_code !== 'string' || !row.plan_code || typeof row.plan_name !== 'string'
    || typeof row.is_paid !== 'boolean' || !Array.isArray(row.features) || !row.features.every(feature => typeof feature === 'string')) {
    throw new WebSsoError(503);
  }
  if (row.status === 'free' && row.is_paid === false && row.expires_at === null) return true;
  const expiry = typeof row.expires_at === 'string' ? Date.parse(row.expires_at) : NaN;
  if (row.status === 'expired' && Number.isFinite(expiry)) return false;
  if (row.status === 'active' && (row.expires_at === null || Number.isFinite(expiry))) return row.expires_at === null || expiry > now;
  throw new WebSsoError(503);
}

export function webSsoProvider(config: WebSsoConfig, signal: AbortSignal) {
  async function call(action: Action, fields: SsoCredentials | { session_id: string }) {
    signal.throwIfAborted();
    const response = await fetch(`${config.provider}/sso/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...fields, client_id: config.clientId, client_secret: config.clientSecret }),
      cache: 'no-store', redirect: 'error', signal,
    });
    if (!response.ok) {
      logStructured('web_sso_provider_denied', { action, status: response.status });
      void response.body?.cancel().catch(() => undefined);
      if (action === 'password' && (response.status === 401 || response.status === 403)) throw new WebSsoError(response.status);
      if (action === 'password' && response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        throw new WebSsoError(429, retryAfter && /^[1-9]\d{0,3}$/.test(retryAfter) ? retryAfter : '60');
      }
      throw new WebSsoError(503);
    }
    const data = jsonRecord(await readSsoJson(response, signal));
    if (!data) throw new WebSsoError(503);
    return data;
  }

  return {
    async login(credentials: SsoCredentials): Promise<RemoteSsoSession> {
      const data = await call('password', credentials);
      const userId = jsonRecord(data.user)?.id;
      const ttl = data.expires_in;
      if (!ssoId(data.session_id) || !ssoId(userId) || typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl < 1) throw new WebSsoError(503);
      return { sessionId: data.session_id, userId, ttlSeconds: Math.floor(ttl) };
    },
    async verify(session: Pick<RemoteSsoSession, 'sessionId' | 'userId'>): Promise<boolean> {
      const data = await call('introspect', { session_id: session.sessionId });
      if (data.active === false) return false;
      if (data.active !== true || !ssoId(data.user_id)) throw new WebSsoError(503);
      return data.user_id === session.userId && entitled(data.entitlement, Date.now());
    },
    async logout(sessionId: string): Promise<void> {
      const data = await call('logout', { session_id: sessionId });
      if (data.ok !== true) throw new WebSsoError(503);
    },
  };
}