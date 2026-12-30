'use client';

import { useCallback, useEffect, useState } from 'react';

export interface NotificationPreferences {
  pushEnabled: boolean;
  soundEnabled: boolean;
  emailEnabled: boolean;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  pushEnabled: true,
  soundEnabled: true,
  emailEnabled: false,
};

export function useNotificationPreferences(businessId?: string) {
  const [loaded, setLoaded] = useState<{ businessId: string; preferences: NotificationPreferences } | null>(null);
  const preferences = loaded?.businessId === businessId && loaded ? loaded.preferences : DEFAULT_PREFERENCES;
  const loading = Boolean(businessId && loaded?.businessId !== businessId);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!businessId) return;
    const request = new AbortController();
    const { signal } = request;
    fetch(`/api/notification-preferences?businessId=${encodeURIComponent(businessId)}`, { signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('No pudimos cargar las preferencias.');
        const data = await response.json();
        if (!signal.aborted) setLoaded({ businessId, preferences: data.preferences });
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.error('Error fetching notification preferences:', error);
        setLoaded({ businessId, preferences: DEFAULT_PREFERENCES });
      });
    return () => request.abort();
  }, [businessId]);

  const update = useCallback(async (key: keyof NotificationPreferences, value: boolean) => {
    if (!businessId || loading || key === 'emailEnabled') return;
    const previous = preferences;
    setLoaded({ businessId, preferences: { ...preferences, [key]: value } });
    setSaving(true);
    try {
      const response = await fetch(`/api/notification-preferences?businessId=${encodeURIComponent(businessId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      if (!response.ok) throw new Error('No pudimos guardar la preferencia.');
      const data = await response.json();
      setLoaded((current) => current?.businessId === businessId ? { businessId, preferences: data.preferences } : current);
    } catch (error) {
      setLoaded((current) => current?.businessId === businessId ? { businessId, preferences: previous } : current);
      throw error;
    } finally {
      setSaving(false);
    }
  }, [businessId, loading, preferences]);

  return { preferences, loading, saving, update };
}
