export const TOAST_ENABLED_STORAGE_KEY = 'payalert_toast_enabled';
export const LOCAL_NOTIFICATION_PREFERENCE_CHANGED = 'payalert:notification-preference-changed';

export function notifyLocalPreferenceChange(key: string): void {
  window.dispatchEvent(new CustomEvent(LOCAL_NOTIFICATION_PREFERENCE_CHANGED, { detail: key }));
}

export function isToastEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const stored = window.localStorage.getItem(TOAST_ENABLED_STORAGE_KEY);
    return stored !== null ? stored === 'true' : true;
  } catch (error) {
    console.warn('[notificationPreferences] No se pudo leer preferencia de toast:', error);
    return true;
  }
}

export function setToastEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOAST_ENABLED_STORAGE_KEY, String(enabled));
    notifyLocalPreferenceChange(TOAST_ENABLED_STORAGE_KEY);
  } catch (error) {
    console.warn('[notificationPreferences] No se pudo guardar preferencia de toast:', error);
  }
}
