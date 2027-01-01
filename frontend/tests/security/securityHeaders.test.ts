import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, buildSecurityHeaders } from '@/lib/securityHeaders';

const byKey = () => Object.fromEntries(buildSecurityHeaders().map((h) => [h.key, h.value]));

describe('securityHeaders', () => {
  it('incluye las cinco cabeceras pedidas', () => {
    const headers = byKey();
    expect(headers['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });

  it('restringe conexiones y marcos', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp.split('; ')).toContain("connect-src 'self'");
    expect(csp.split('; ')).toContain("frame-src 'none'");
    expect(csp).not.toContain('accounts.google.com');
  });

  it("solo agrega 'unsafe-eval' en desarrollo", () => {
    expect(buildContentSecurityPolicy(false)).not.toContain('unsafe-eval');
    expect(buildContentSecurityPolicy(true)).toContain("'unsafe-eval'");
  });

  it('habilita solo la ruta del beacon de Cloudflare, con o sin sufijo de versión', () => {
    const csp = byKey()['Content-Security-Policy'];
    const scripts = csp.split('; ').find((directive) => directive.startsWith('script-src '))?.split(' ');
    expect(scripts).toContain('https://static.cloudflareinsights.com/beacon.min.js');
    expect(scripts).toContain('https://static.cloudflareinsights.com/beacon.min.js/');
    expect(scripts).not.toContain('https://static.cloudflareinsights.com');
    const connections = csp.split('; ').find((directive) => directive.startsWith('connect-src '))?.split(' ');
    // La inyección automática envía las métricas al mismo sitio (/cdn-cgi/rum).
    expect(connections).toContain("'self'");
    expect(connections?.some((source) => source.includes('cloudflareinsights.com'))).toBe(false);
  });

});
