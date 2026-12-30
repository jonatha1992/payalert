import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, buildSecurityHeaders } from '@/lib/securityHeaders';

const byKey = (url?: string) => Object.fromEntries(buildSecurityHeaders(url).map((h) => [h.key, h.value]));

describe('securityHeaders', () => {
  it('incluye las cinco cabeceras pedidas', () => {
    const headers = byKey('https://abc.supabase.co');
    expect(headers['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });

  it('permite solo el proyecto de Supabase configurado, por https y wss', () => {
    const csp = buildContentSecurityPolicy('https://abc.supabase.co');
    expect(csp).toContain('https://abc.supabase.co');
    expect(csp).toContain('wss://abc.supabase.co');
    expect(csp).not.toContain('*.supabase.co');
  });

  it('sin URL cae al comodín de Supabase', () => {
    expect(buildContentSecurityPolicy()).toContain('wss://*.supabase.co');
  });

  it("solo agrega 'unsafe-eval' en desarrollo", () => {
    expect(buildContentSecurityPolicy(undefined, false)).not.toContain('unsafe-eval');
    expect(buildContentSecurityPolicy(undefined, true)).toContain("'unsafe-eval'");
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

  it('habilita Google Identity para el login', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).toMatch(/script-src[^;]*accounts\.google\.com/);
    expect(csp).toMatch(/frame-src[^;]*accounts\.google\.com/);
  });
});
