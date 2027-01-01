import 'server-only';
import { isIP } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';
import { authRateLimiter } from '@/lib/security/rateLimiter';
import { getClientIP } from '@/lib/security/withRateLimit';
import { jsonRecord, readSsoJson, webSsoConfig, withinSsoDeadline, type WebSsoConfig } from './webSsoHttp';
import { endWebSsoSession, startWebSsoSession, webSsoCookieName } from './webSso';
import { WebSsoError, type SsoCredentials } from './webSsoProvider';
import { logStructured } from './structuredLog';

const ERRORS = {
  400: ['invalid_request', 'Ingresá un correo y una contraseña válidos.'],
  401: ['invalid_credentials', 'No se pudo iniciar sesión.'],
  403: ['access_denied', 'No se autorizó la solicitud.'],
  429: ['rate_limit_exceeded', 'Esperá antes de volver a intentar.'],
  503: ['sso_unavailable', 'El servicio de acceso no está disponible.'],
} as const;

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
}

function denied(status: keyof typeof ERRORS, retryAfter?: string) {
  const [error, mensaje] = ERRORS[status];
  const response = json({ error, mensaje }, status);
  if (retryAfter) response.headers.set('Retry-After', retryAfter);
  return response;
}

function writeCookie(response: NextResponse, config: WebSsoConfig, value: string, expires: Date) {
  response.cookies.set(webSsoCookieName(config), value, {
    httpOnly: true, sameSite: 'lax', secure: config.secure, path: '/', expires,
    ...(value === '' ? { maxAge: 0 } : {}),
  });
}

async function credentials(request: NextRequest, signal: AbortSignal): Promise<SsoCredentials | null> {
  let data: Record<string, unknown> | null;
  try {
    data = jsonRecord(await readSsoJson(request, signal));
  } catch {
    signal.throwIfAborted();
    return null;
  }
  if (!data || typeof data.email !== 'string' || data.email.length > 254 || typeof data.password !== 'string'
    || data.password.length < 1 || data.password.length > 200) return null;
  const email = data.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { email, password: data.password };
}

export function handleWebSsoPost(action: 'login' | 'logout', channel: 'web' | 'mobile' = 'web') {
  return async (request: NextRequest) => {
    const config = webSsoConfig();
    if (!config) {
      logStructured('web_sso_invalid_config');
      return denied(503);
    }
    const fetchSite = request.headers.get('sec-fetch-site');
    const origin = request.headers.get('origin');
    if ((origin !== config.origin && (channel === 'web' || origin !== null)) || (fetchSite !== null && fetchSite !== 'same-origin')) return denied(403);

    let locallyRevoked = false;
    let response: NextResponse;
    try {
      response = await withinSsoDeadline(async signal => {
        const ip = getClientIP(request);
        const rate = await authRateLimiter.check(`web-sso:${action}:${isIP(ip) ? ip : 'unknown'}`);
        signal.throwIfAborted();
        if (!rate.allowed) return denied(429, String(Math.max(1, Math.ceil(rate.retryAfter))));
        if (action === 'logout') {
          await endWebSsoSession(request, config, signal, () => { locallyRevoked = true; }, channel);
        } else {
          const input = await credentials(request, signal);
          if (!input) return denied(400);
          const session = await startWebSsoSession(request, input, config, signal, channel);
          if (channel === 'mobile') return json(session);
          const success = json({ ok: true });
          writeCookie(success, config, session.token, new Date(session.expiresAt));
          logStructured('web_sso_login');
          return success;
        }
        logStructured('web_sso_logout');
        return json({ ok: true });
      });
    } catch (error) {
      const status = error instanceof WebSsoError ? error.status : 503;
      logStructured('web_sso_request_failed', { action, status, locallyRevoked });
      response = denied(status, error instanceof WebSsoError ? error.retryAfter : undefined);
    }
    if (locallyRevoked && channel === 'web') writeCookie(response, config, '', new Date(0));
    return response;
  };
}