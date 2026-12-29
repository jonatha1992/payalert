import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createFailureReporter, installFailureReporting, reportRequestError } from '@/lib/failure-reporting';

const KEY = { CONTROL_APPS_INGEST_KEY: 'clave-de-prueba', CONTROL_APPS_URL: 'https://control.example/' };

function control(status = 201) {
  const calls: { url: string; auth: string; body: { message: string; stack: string; url: string; level: string } }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', body: JSON.parse(String(init.body)) });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

function named(name: string, message: string, extra: object = {}) {
  return Object.assign(new Error(message), { name }, extra);
}

test('sin clave no se activa', async () => {
  assert.equal(createFailureReporter({}), null);
});

test('envía el fallo con la clave y el lugar', async () => {
  const c = control();
  await createFailureReporter(KEY, c.fetchImpl)?.(new TypeError('no se pudo leer'), 'GET /api/x');
  assert.equal(c.calls.length, 1);
  assert.equal(c.calls[0].url, 'https://control.example/api/ingest/errors');
  assert.equal(c.calls[0].auth, 'Bearer clave-de-prueba');
  assert.equal(c.calls[0].body.message, 'TypeError: no se pudo leer');
  assert.equal(c.calls[0].body.url, 'GET /api/x');
  assert.equal(/^\s+at /.test(c.calls[0].body.stack), true);
});

test('no envía datos personales ni valores de la base', async () => {
  const c = control();
  const report = createFailureReporter(KEY, c.fetchImpl);
  await report?.(named('PrismaClientKnownRequestError', 'Invalid create() { nombre: "Ana Pérez" }', { code: 'P2002' }), 'alta');
  await report?.(new Error('falló ana@example.com 30111222\nnombre: Ana Pérez'), 'aviso a ana@example.com');
  assert.equal(c.calls[0].body.message, 'PrismaClientKnownRequestError P2002');
  assert.equal(c.calls[1].body.message, 'Error: falló [correo] [número]');
  assert.equal(/Ana|ana@|30111222/.test(JSON.stringify(c.calls)), false);
});

test('no envía identificadores de pago ni tokens', async () => {
  const c = control();
  await createFailureReporter(KEY, c.fetchImpl)?.(new Error('cobro 3f2504e0-4f89-41d3-9a0c-0305e82c3301 con APP_USR-12345678-abcdef falló en payments_provider_unique_key'), 'cobro');
  assert.equal(c.calls[0].body.message, 'Error: cobro [id] con [id] falló en payments_provider_unique_key');
});

test('no repite el mismo fallo ni avisa redirecciones', async () => {
  const c = control();
  const report = createFailureReporter(KEY, c.fetchImpl);
  const error = new Error('igual');
  await report?.(error, 'a');
  await report?.(error, 'b');
  await report?.(new Error('igual'), 'a');
  await report?.(named('Error', 'NEXT_REDIRECT', { digest: 'NEXT_REDIRECT;replace;/login;307;' }), 'a');
  assert.equal(c.calls.length, 1);
});

test('si Control Apps falla, la app sigue', async () => {
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args[0]); };
  try {
    await createFailureReporter(KEY, control(503).fetchImpl)?.(new Error('uno'), 'a');
    await createFailureReporter(KEY, (async () => { throw new TypeError('sin red'); }) as unknown as typeof fetch)?.(new Error('dos'), 'a');
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 2);
});

test('console.error conserva el registro y avisa errores y textos', async () => {
  const c = control();
  const original = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    await reportRequestError(new Error('antes de instalar'), 'GET', '/api/[id]');
    installFailureReporting(KEY, c.fetchImpl);
    console.error('Error al listar:', new Error('sin conexión'));
    console.error('[Integrations] list failed:', 'connection refused');
    console.error({ sin: 'texto' });
    await reportRequestError(new Error('ruta rota'), 'GET', '/api/invites/[token]');
  } finally {
    console.error = original;
  }
  assert.equal(logged.length, 3);
  assert.equal(c.calls[1].body.message, 'Registro: [Integrations] list failed: connection refused');
  assert.equal(c.calls.map((x) => x.body.url).join('|'), 'Error al listar:|[Integrations] list failed:|GET /api/invites/[token]');
});
