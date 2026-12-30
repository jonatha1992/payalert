// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { usePaymentSound, useVisualAlerts } from '@/hooks/useLocalNotificationPreferences';
import audioManager, { AUDIO_ENABLED_STORAGE_KEY } from '@/lib/audioManager';
import { setToastEnabled, TOAST_ENABLED_STORAGE_KEY } from '@/lib/notificationPreferences';

function Preferences() {
  const sound = usePaymentSound();
  const alerts = useVisualAlerts();
  return createElement('output', null, `${sound}/${alerts}`);
}

it('lee las preferencias del navegador y sincroniza cambios locales y de otra pestaña', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    window.localStorage.setItem(AUDIO_ENABLED_STORAGE_KEY, 'false');
    window.localStorage.setItem(TOAST_ENABLED_STORAGE_KEY, 'false');
    expect(renderToString(createElement(Preferences))).toContain('true/true');

    await act(() => root.render(createElement(Preferences)));
    expect(container.textContent).toBe('false/false');

    await act(() => audioManager.setEnabled(true));
    expect(container.textContent).toBe('true/false');
    await act(() => setToastEnabled(true));
    expect(container.textContent).toBe('true/true');

    await act(() => {
      window.localStorage.setItem(TOAST_ENABLED_STORAGE_KEY, 'false');
      window.dispatchEvent(new StorageEvent('storage', {
        key: TOAST_ENABLED_STORAGE_KEY,
        newValue: 'false',
        storageArea: window.localStorage,
      }));
    });
    expect(container.textContent).toBe('true/false');
  } finally {
    await act(() => root.unmount());
    audioManager.setEnabled(true);
    window.localStorage.clear();
    vi.unstubAllGlobals();
  }
});
