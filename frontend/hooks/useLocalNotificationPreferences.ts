'use client';

import { useSyncExternalStore } from 'react';
import audioManager, { AUDIO_ENABLED_STORAGE_KEY } from '@/lib/audioManager';
import {
  isToastEnabled,
  LOCAL_NOTIFICATION_PREFERENCE_CHANGED,
  TOAST_ENABLED_STORAGE_KEY,
} from '@/lib/notificationPreferences';

function subscribeToPreference(key: string, onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if ((event.key === key || event.key === null) && event.storageArea === window.localStorage) onChange();
  }
  function onLocalChange(event: Event) {
    if ((event as CustomEvent<string>).detail === key) onChange();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(LOCAL_NOTIFICATION_PREFERENCE_CHANGED, onLocalChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(LOCAL_NOTIFICATION_PREFERENCE_CHANGED, onLocalChange);
  };
}

const defaultEnabled = () => true;
const subscribeSound = (onChange: () => void) => subscribeToPreference(AUDIO_ENABLED_STORAGE_KEY, onChange);
const subscribeToast = (onChange: () => void) => subscribeToPreference(TOAST_ENABLED_STORAGE_KEY, onChange);
const readSound = () => audioManager.isAudioEnabled();

export function usePaymentSound() {
  return useSyncExternalStore(subscribeSound, readSound, defaultEnabled);
}

export function useVisualAlerts() {
  return useSyncExternalStore(subscribeToast, isToastEnabled, defaultEnabled);
}
