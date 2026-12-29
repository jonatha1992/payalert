import 'server-only';
import { randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { webSsoConfig, webSsoEnabled, withinSsoDeadline, type WebSsoConfig } from './webSsoHttp';
import { webSsoProvider, WebSsoError, type SsoCredentials } from './webSsoProvider';
import { webSsoStore } from './webSsoStore';
import { logStructured } from './structuredLog';
import type { SessionProfile } from './scope';

const MAX_SESSION_SECONDS = 8 * 60 * 60;

export function webSsoCookieName(config: WebSsoConfig): string {
  return config.secure ? '__Host-payalert_sso' : 'payalert_sso_dev';
}

function sessionToken(request: NextRequest, config: WebSsoConfig): string | null {
  const value = request.cookies.get(webSsoCookieName(config))?.value;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export async function startWebSsoSession(request: NextRequest, credentials: SsoCredentials, config: WebSsoConfig, signal: AbortSignal) {
  const provider = webSsoProvider(config, signal);
  const store = webSsoStore(signal);
  const startedAt = Date.now();
  const remote = await provider.login(credentials);
  try {
    if (!(await provider.verify(remote))) throw new WebSsoError(403);
    const profile = await store.profile(remote.userId);
    if (!profile) throw new WebSsoError(403);
    const previous = sessionToken(request, config);
    if (previous) {
      const previousRemoteId = await store.revoke(previous);
      if (previousRemoteId) await provider.logout(previousRemoteId);
    }
    const expiresAt = startedAt + Math.min(remote.ttlSeconds, MAX_SESSION_SECONDS) * 1000;
    if (expiresAt <= Date.now()) throw new WebSsoError(403);
    const token = randomBytes(32).toString('base64url');
    await store.create(token, {
      remote_session_id: remote.sessionId, control_apps_user_id: remote.userId,
      payalert_user_id: profile.userId, expires_at: new Date(expiresAt).toISOString(),
    });
    signal.throwIfAborted();
    return { token, expiresAt };
  } catch (error) {
    try {
      await provider.logout(remote.sessionId);
    } catch {
      logStructured('web_sso_login_cleanup_failed');
    }
    throw error;
  }
}

export async function endWebSsoSession(request: NextRequest, config: WebSsoConfig, signal: AbortSignal, onLocalRevoked: () => void) {
  const token = sessionToken(request, config);
  const remoteId = token ? await webSsoStore(signal).revoke(token) : null;
  onLocalRevoked();
  if (remoteId) await webSsoProvider(config, signal).logout(remoteId);
}

/** SSO-only guard. Integrating callers must not fall back to legacy auth on a null result. */
export async function getWebSsoProfile(request: NextRequest): Promise<SessionProfile | null> {
  if (!webSsoEnabled()) return null;
  const config = webSsoConfig();
  const token = config && sessionToken(request, config);
  if (!config || !token) return null;
  try {
    return await withinSsoDeadline(async signal => {
      const store = webSsoStore(signal);
      const session = await store.get(token);
      if (!session) return null;
      const valid = await webSsoProvider(config, signal).verify({ sessionId: session.remote_session_id, userId: session.control_apps_user_id });
      if (!valid) return null;
      const profile = await store.profile(session.control_apps_user_id);
      return profile?.userId === session.payalert_user_id && Date.parse(session.expires_at) > Date.now() ? profile : null;
    });
  } catch {
    logStructured('web_sso_revalidation_failed');
    return null;
  }
}