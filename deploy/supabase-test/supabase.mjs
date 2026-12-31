import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { businessId, credentials, ownerId, seed } from './fixtures.mjs';

export const anonKey = 'payalert-test-anon';
export const serviceKey = 'payalert-test-service';
const origin = 'http://127.0.0.1:13935';
const ttl = 3600;
const signingKey = randomBytes(32);
const authUser = {
  id: ownerId, email: credentials.email, aud: 'authenticated', role: 'authenticated',
  app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
};
const filterColumns = {
  users: ['id'], stores: ['id', 'business_id'], expected_payments: ['id', 'business_id', 'store_id', 'status', 'expires_at'],
  transactions: ['business_id', 'store_id', 'status', 'created_at'], payment_connections: ['business_id', 'status'],
};
const controls = new Set(['select', 'order', 'offset', 'limit']);

class FixtureError extends Error {
  constructor(status, message, code = 'fixture_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function signedToken() {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: ownerId, aud: 'authenticated', exp })}`;
  return { value: `${payload}.${createHmac('sha256', signingKey).update(payload).digest('base64url')}`, exp };
}

function matchesSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const bytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return bytes.length === expectedBytes.length && timingSafeEqual(bytes, expectedBytes);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) { req.resume(); throw new FixtureError(413, 'Cuerpo demasiado grande'); }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); }
  catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new FixtureError(400, 'Se esperaba un objeto JSON');
  return body;
}

function compare(operator, actual, expected) {
  if (operator === 'eq') return String(actual) === expected;
  if (operator === 'neq') return actual != null && String(actual) !== expected;
  if (operator === 'lt') return actual != null && String(actual) < expected;
  return actual != null && String(actual) >= expected;
}

function readRows(res, req, params, table, rows) {
  for (const [column, value] of params) {
    if (controls.has(column)) continue;
    const match = /^(eq|neq|gte|lt)\.(.+)$/.exec(value);
    if (!filterColumns[table].includes(column) || !match) throw new FixtureError(400, `Filtro no simulado: ${column}`);
    rows = rows.filter(row => compare(match[1], row[column], match[2]));
  }
  const offset = Number(params.get('offset') ?? 0);
  const limit = Number(params.get('limit') ?? 1000);
  if (![offset, limit].every(n => Number.isSafeInteger(n) && n >= 0)) throw new FixtureError(400, 'Rango inválido');
  const total = rows.length;
  rows = rows.slice(offset, offset + limit);
  if (req.headers.prefer?.includes('count=exact')) {
    res.setHeader('Content-Range', rows.length ? `${offset}-${offset + rows.length - 1}/${total}` : `*/${total}`);
  }
  const select = params.get('select');
  if (select && select !== '*' && table !== 'payment_connections') {
    rows = rows.map(row => Object.fromEntries(select.split(',').map(column => {
      if (!Object.hasOwn(row, column)) throw new FixtureError(400, `Columna no simulada: ${column}`);
      return [column, row[column]];
    })));
  }
  if (req.headers.accept?.includes('application/vnd.pgrst.object+json')) {
    if (rows.length !== 1) throw new FixtureError(406, 'Se esperaba una fila', 'PGRST116');
    return json(res, 200, rows[0]);
  }
  return json(res, 200, rows);
}

export function createSupabaseFixture() {
  let session;
  const limits = new Map();

  function rateLimit(key, seconds, limit) {
    const now = Date.now();
    if (limits.size >= 128) {
      for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
      if (limits.size >= 128 && !limits.has(key)) throw new FixtureError(429, 'Capacidad del limitador de prueba agotada');
    }
    let entry = limits.get(key);
    if (!entry || entry.until <= now) {
      entry = { until: now + seconds * 1000, count: 0 };
      limits.set(key, entry);
    }
    entry.count++;
    return { allowed: entry.count <= limit, remaining: Math.max(0, limit - entry.count), retry_after: Math.ceil((entry.until - now) / 1000) };
  }

  return async function handle(req, res, url) {
    const { pathname, searchParams } = url;
    const method = req.method;
    try {
      if (req.headers.origin && req.headers.origin !== origin) throw new FixtureError(403, 'Origen no admitido');
      const apiKey = req.headers.apikey;
      const bearer = req.headers.authorization;
      const authenticated = session && session.exp > Date.now() / 1000 && matchesSecret(bearer, `Bearer ${session.value}`);
      const service = apiKey === serviceKey && bearer === `Bearer ${serviceKey}`;
      if (method === 'POST' && pathname === '/supabase/auth/v1/token' && searchParams.get('grant_type') === 'password') {
        if (apiKey !== anonKey) throw new FixtureError(401, 'Clave de prueba inválida');
        if (!rateLimit('password', 60, 10).allowed) throw new FixtureError(429, 'Demasiados intentos de ingreso');
        const { email, password } = await readBody(req);
        if (email !== credentials.email || !matchesSecret(password, credentials.password)) {
          throw new FixtureError(400, 'Invalid login credentials', 'invalid_credentials');
        }
        if (!session || session.exp - Date.now() / 1000 < 60) session = signedToken();
        return json(res, 200, {
          access_token: session.value, refresh_token: 'fixture-refresh-not-supported', token_type: 'bearer',
          expires_in: session.exp - Math.floor(Date.now() / 1000), expires_at: session.exp, user: authUser,
        });
      }
      if (method === 'GET' && pathname === '/supabase/auth/v1/user') {
        if (apiKey !== anonKey || !authenticated) throw new FixtureError(401, 'Sesión ficticia requerida');
        return json(res, 200, authUser);
      }
      if (method === 'POST' && pathname === '/supabase/rest/v1/rpc/rate_limit_hit') {
        if (!service) throw new FixtureError(401, 'Clave de servicio requerida');
        const { p_key: key, p_window_seconds: seconds, p_limit: limit } = await readBody(req);
        if (typeof key !== 'string' || key.length > 256 || ![seconds, limit].every(n => Number.isSafeInteger(n) && n > 0 && n <= 3600)) {
          throw new FixtureError(400, 'Parámetros inválidos para rate_limit_hit');
        }
        return json(res, 200, [rateLimit(`rpc:${key}`, seconds, limit)]);
      }
      if (method === 'PATCH' && pathname === '/supabase/rest/v1/expected_payments') {
        if (!service) throw new FixtureError(401, 'Clave de servicio requerida');
        const body = await readBody(req);
        if (Object.keys(body).length !== 1 || body.status !== 'EXPIRED' || searchParams.size !== 3 ||
            searchParams.get('business_id') !== `eq.${businessId}` || searchParams.get('status') !== 'eq.WAITING' ||
            !/^lt\.\d{4}-\d{2}-\d{2}T.*Z$/.test(searchParams.get('expires_at') ?? '')) {
          throw new FixtureError(405, 'Solo se admite vencer cobros en espera');
        }
        // El único cobro está confirmado: la actualización válida afecta cero filas.
        res.writeHead(204).end();
        return;
      }
      const table = pathname.match(/^\/supabase\/rest\/v1\/([a-z_]+)$/)?.[1];
      if (method === 'GET' && table && Object.hasOwn(filterColumns, table)) {
        if (!service && !(table === 'users' && apiKey === anonKey && authenticated)) throw new FixtureError(401, 'Sesión ficticia requerida');
        return readRows(res, req, searchParams, table, seed(new Date())[table]);
      }
      throw new FixtureError(404, 'Endpoint no simulado');
    } catch (error) {
      if (!(error instanceof FixtureError)) throw error;
      console.error(`[payalert-test] ${method} ${pathname}: ${error.status} ${error.message}`);
      return json(res, error.status, { code: error.code, message: error.message });
    }
  };
}
