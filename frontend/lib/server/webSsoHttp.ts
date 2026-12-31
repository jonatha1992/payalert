import 'server-only';

const MAX_JSON_BYTES = 16_384;
// Login spends two scrypt checks plus DB writes on a shared host; under load 4 s rejected valid passwords.
const DEADLINE_MS = 10_000;

export type WebSsoConfig = {
  origin: string;
  secure: boolean;
  provider: string;
  clientId: string;
  clientSecret: string;
};

/** HTTPS only, except loopback, where traffic never leaves the host (the Tester Hub preview). */
function origin(value: string | undefined): URL | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (value !== url.origin && value !== `${url.origin}/`) return null;
  if (url.protocol === 'https:') return url;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url : null;
}

export function webSsoEnabled(): boolean {
  return process.env.PAYALERT_WEB_SSO_ENABLED === 'true';
}

export function webSsoConfig(): WebSsoConfig | null {
  const app = origin(process.env.PAYALERT_WEB_SSO_ORIGIN);
  const provider = origin(process.env.PAYALERT_WEB_SSO_PROVIDER_ORIGIN);
  const clientId = process.env.PAYALERT_WEB_SSO_CLIENT_ID;
  const clientSecret = process.env.PAYALERT_WEB_SSO_CLIENT_SECRET;
  if (!app || !provider || !clientId?.trim() || clientId.length > 100 || !clientSecret?.trim() || clientSecret.length > 200) return null;
  return { origin: app.origin, secure: app.protocol === 'https:', provider: provider.origin, clientId, clientSecret };
}

export async function withinSsoDeadline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException('web_sso_timeout', 'TimeoutError');
      controller.abort(error);
      reject(error);
    }, DEADLINE_MS);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function isJson(message: Request | Response): boolean {
  return message.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

export async function readSsoJson(message: Request | Response, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  if (!isJson(message) || !message.body) throw new TypeError('sso_expected_json');
  const reader = message.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', abort, { once: true });
  const bytes = new Uint8Array(MAX_JSON_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (size + value.byteLength > bytes.length) {
        abort();
        throw new RangeError('sso_json_too_large');
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
  } finally {
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}

export function jsonRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function ssoId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && value.trim() === value;
}