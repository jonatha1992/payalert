// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import AppVersion from '../components/AppVersion';
import { GET } from '../app/version.json/route';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let originalLocation: Location;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_SEMVER', '0.1.0');
  vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '87b6d30');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  originalLocation = window.location;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderApp() {
  await act(async () => {
    root.render(createElement(AppVersion));
  });
}

function stubFetchJson(payload: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => payload,
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function stubLocationReload() {
  const reload = vi.fn();
  Object.defineProperty(window, 'location', { value: { reload }, configurable: true });
  return reload;
}

describe('AppVersion', () => {
  it('renders vX · sha and checks /version.json without cache', async () => {
    const fetchMock = stubFetchJson({ version: '0.1.0', sha: '87b6d30', buildTime: '25/10 23:10' });
    await renderApp();
    await flush();

    expect(container.textContent).toContain('v0.1.0 · 87b6d30');
    expect(fetchMock).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
  });

  it('shows no update button when the server sha matches', async () => {
    stubFetchJson({ version: '0.1.0', sha: '87b6d30', buildTime: '25/10 23:10' });
    await renderApp();
    await flush();

    expect(container.querySelector('button')).toBeNull();
  });

  it('shows Actualizar when the server sha differs and reloads on click', async () => {
    stubFetchJson({ version: '0.1.0', sha: 'newsha1', buildTime: '26/10 10:00' });
    const reload = stubLocationReload();
    await renderApp();
    await flush();

    const button = container.querySelector('button');
    expect(button?.textContent).toContain('Actualizar');
    await act(async () => {
      button?.click();
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps rendering when the version fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await renderApp();
    await flush();

    expect(container.textContent).toContain('v0.1.0 · 87b6d30');
    expect(container.querySelector('button')).toBeNull();
  });

  it('throttles focus checks to once per minute', async () => {
    const fetchMock = stubFetchJson({ version: '0.1.0', sha: '87b6d30' });
    await renderApp();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('is rendered by the root layout', () => {
    const layout = readFileSync(resolve(__dirname, '../app/layout.tsx'), 'utf8');
    expect(layout).toContain("import AppVersion from \"@/components/AppVersion\"");
    expect(layout).toContain('<AppVersion />');
  });

  it('uses dev when the version is missing', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_SEMVER', '');
    vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '');
    expect(renderToStaticMarkup(createElement(AppVersion))).toContain('vdev · dev');
  });
});

describe('GET /version.json', () => {
  it('returns the build payload with no-store', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_SEMVER', '1.2.3');
    vi.stubEnv('NEXT_PUBLIC_APP_VERSION', 'abc1234');
    vi.stubEnv('NEXT_PUBLIC_BUILD_TIME', '26/10 09:15');

    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    await expect(response.json()).resolves.toEqual({
      version: '1.2.3',
      sha: 'abc1234',
      buildTime: '26/10 09:15',
    });
  });
});
