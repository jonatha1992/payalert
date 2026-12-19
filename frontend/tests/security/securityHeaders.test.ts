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

  it('habilita Google Identity para el login', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).toMatch(/script-src[^;]*accounts\.google\.com/);
    expect(csp).toMatch(/frame-src[^;]*accounts\.google\.com/);
  });
});
