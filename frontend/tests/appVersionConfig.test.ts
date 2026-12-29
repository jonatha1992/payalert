import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

describe('Next build version configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('excluye la sesión y las pantallas privadas del caché offline', async () => {
    const { isSessionRequest } = await import('../next.config');
    for (const path of ['/api/session', '/api/reports/movements?storeId=1', '/login', '/admin/users', '/dashboard?_rsc=abc']) {
      expect(isSessionRequest({ url: new URL(path, 'https://payalert.example.test'), sameOrigin: true })).toBe(true);
    }
    for (const path of ['/', '/privacidad', '/administrator', '/icons/test.svg']) {
      expect(isSessionRequest({ url: new URL(path, 'https://payalert.example.test'), sameOrigin: true })).toBe(false);
    }
    expect(isSessionRequest({ url: new URL('https://example.test/api/session'), sameOrigin: false })).toBe(false);
  });

  it('prefers explicit version, then Vercel SHA, then git SHA; formats build time for Argentina', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_APP_VERSION', 'manual');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abcdef0123456789');
    let config = await import('../next.config').then((module) => module.default);
    expect(config.env?.NEXT_PUBLIC_APP_VERSION).toBe('manual');
    expect(config.env?.NEXT_PUBLIC_APP_SEMVER).toMatch(/^\d+\.\d+\.\d+$/);
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '');
    config = await import('../next.config').then((module) => module.default);
    expect(config.env?.NEXT_PUBLIC_APP_VERSION).toBe('abcdef0');

    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.resetModules();
    config = await import('../next.config').then((module) => module.default);
    expect(config.env?.NEXT_PUBLIC_APP_VERSION).toBe(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: resolve(__dirname, '../..'), encoding: 'utf8' }).trim());
    expect(config.env?.NEXT_PUBLIC_BUILD_TIME).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2}$/);
    const redirects = await config.redirects?.();
    expect(redirects?.[0]).toMatchObject({ permanent: true, destination: 'https://payalert.tecnofusion.dev/:path' });
  });
});
