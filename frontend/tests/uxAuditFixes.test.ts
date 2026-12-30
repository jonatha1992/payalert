import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/lib/audioManager';
import {
  isToastEnabled,
  setToastEnabled,
  TOAST_ENABLED_STORAGE_KEY,
} from '@/lib/notificationPreferences';

const frontendRoot = resolve(__dirname, '..');
const read = (relativePath: string) => readFileSync(resolve(frontendRoot, relativePath), 'utf8');

describe('UX audit fixes (#42081, #42080, #42262)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('landing page uses real contact email, removes fake WhatsApp/admin CTA, and meets quality-gate', () => {
    const home = read('app/page.tsx');
    expect(home).toContain('mailto:tecnofusion.it@gmail.com');
    expect(home).toContain('tecnofusion.it@gmail.com');
    expect(home).not.toContain('soporte@payalert.com.ar');
    expect(home).not.toContain('wa.me/5491112345678');
    expect(home).not.toContain('href="/admin"');
    expect(home).not.toContain('Acceso Administrador');
    expect(home).toContain('https://tecnofuision-it.web.app/');
    expect(home).not.toContain('bg-clip-text');
    expect(home).not.toContain('text-transparent');
    expect(home).not.toContain('tracking-widest');
    expect(home).not.toContain('tracking-[0.2em]');
    expect(home).not.toContain('uppercase');
  });

  it('audioManager and terminal do not request missing notification.mp3 and handle SSR/localStorage safely', () => {
    const audioManagerSource = read('lib/audioManager.ts');
    const terminalSource = read('app/dashboard/terminal/page.tsx');

    expect(audioManagerSource).not.toContain('/sounds/notification.mp3');
    expect(audioManagerSource).not.toContain('new Audio(');
    expect(terminalSource).not.toContain('/sounds/notification.mp3');
    expect(terminalSource).not.toContain('audioRef');
    expect(terminalSource).toContain("from '@/lib/audioManager'");
    expect(terminalSource).toContain('audioManager.playPaymentNotification()');

    // SSR safety (window undefined)
    const ssrManager = new AudioManager();
    expect(ssrManager.isAudioEnabled()).toBe(true);
    expect(() => ssrManager.setEnabled(false)).not.toThrow();
    expect(ssrManager.isAudioEnabled()).toBe(false);

    // Browser localStorage persistence & error resilience
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
      },
    });
    const browserManager = new AudioManager();
    expect(browserManager.isAudioEnabled()).toBe(true);
    browserManager.setEnabled(false);
    expect(store.get('payalert_audio_enabled')).toBe('false');
    expect(browserManager.isAudioEnabled()).toBe(false);

    // Failing localStorage
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: {
        getItem: () => { throw new Error('denied'); },
        setItem: () => { throw new Error('denied'); },
      },
    });
    expect(() => browserManager.setEnabled(true)).not.toThrow();
    expect(browserManager.isAudioEnabled()).toBe(true);
  });

  it('persists toast and audio settings and respects toast preference on incoming payments', () => {
    // SSR default
    expect(isToastEnabled()).toBe(true);
    expect(() => setToastEnabled(false)).not.toThrow();

    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
      },
    });

    expect(isToastEnabled()).toBe(true);
    setToastEnabled(false);
    expect(store.get(TOAST_ENABLED_STORAGE_KEY)).toBe('false');
    expect(isToastEnabled()).toBe(false);

    const settingsSource = read('app/dashboard/settings/page.tsx');
    expect(settingsSource).toContain('usePaymentSound()');
    expect(settingsSource).toContain('audioManager.setEnabled(');
    expect(settingsSource).toContain('useVisualAlerts()');
    expect(settingsSource).toContain('setToastEnabled(');
    expect(settingsSource).toContain('role="switch"');
    expect(settingsSource).toContain('aria-checked=');
    expect(settingsSource).toContain('aria-label="Alertas Visuales (Toast)"');
    expect(settingsSource).toContain('aria-label="Sonido de Notificación"');
    expect(settingsSource).toContain('min-h-11');

    const dashboardSource = read('app/dashboard/page.tsx');
    const terminalSource = read('app/dashboard/terminal/page.tsx');
    expect(dashboardSource).toContain('isToastEnabled()');
    expect(terminalSource).toContain('isToastEnabled()');
  });

  it('removes unfinished admin settings from AdminSidebar and redirects /admin/settings to /admin', () => {
    const sidebar = read('components/AdminSidebar.tsx');
    const adminSettings = read('app/admin/settings/page.tsx');

    expect(sidebar).not.toContain('/admin/settings');
    expect(sidebar).not.toContain('Settings');
    expect(adminSettings).toContain("redirect('/admin')");
    expect(adminSettings).not.toContain('en construcción');
  });
});
