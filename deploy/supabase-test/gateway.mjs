import { createServer, request } from 'node:http';
import { createSsoProvider } from './sso.mjs';
import { createSupabaseFixture } from './supabase.mjs';

export function createGateway(nextPort = 3000) {
  const fixture = createSupabaseFixture();
  const ssoProvider = createSsoProvider();
  return createServer({ requestTimeout: 30_000 }, (req, res) => {
    const unavailable = error => {
      if (res.destroyed) return;
      console.error(`[payalert-test] ${error.message}`);
      if (res.headersSent) return res.destroy(error);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Servicio de prueba no disponible' }));
    };
    // El sitio de prueba es loopback; no aceptar un Host externo que resuelva a él.
    const host = `127.0.0.1:${req.socket.localPort}`;
    if (req.headers.host !== host || !req.url.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400).end('Destino de prueba inválido');
      return;
    }
    const url = new URL(req.url, `http://${host}`);
    if (url.pathname === '/supabase' || url.pathname.startsWith('/supabase/')) {
      void fixture(req, res, url).catch(unavailable);
      return;
    }
    if (url.pathname.startsWith('/sso/')) {
      void ssoProvider(req, res, url).catch(unavailable);
      return;
    }
    const upstream = request({ hostname: '127.0.0.1', port: nextPort, method: req.method, path: req.url,
      headers: { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'http' } }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.on('error', unavailable);
      response.pipe(res);
    });
    upstream.setTimeout(30_000, () => upstream.destroy(new Error('Next no respondió en 30 s')));
    upstream.on('error', unavailable);
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
}
