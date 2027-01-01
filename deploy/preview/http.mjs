import { timingSafeEqual } from 'node:crypto';

export class FixtureError extends Error {
  constructor(status, message, code = 'fixture_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function matchesSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const bytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return bytes.length === expectedBytes.length && timingSafeEqual(bytes, expectedBytes);
}

export async function readBody(req) {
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
