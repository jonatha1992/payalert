'use client';

import { useEffect, useRef, useState } from 'react';

const RECHECK_THROTTLE_MS = 60_000;

async function fetchRemoteSha(): Promise<string | null> {
  try {
    const response = await fetch('/version.json', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as { sha?: string };
    return typeof data.sha === 'string' && data.sha ? data.sha : null;
  } catch {
    // Sin conexión o endpoint inaccesible: se mantiene la versión embebida sin interrumpir la app.
    return null;
  }
}

export default function AppVersion() {
  const version = process.env.NEXT_PUBLIC_APP_SEMVER || 'dev';
  const sha = process.env.NEXT_PUBLIC_APP_VERSION || 'dev';
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const lastCheck = useRef(0);
  const checking = useRef(false);

  useEffect(() => {
    if (sha === 'dev') return;
    let cancelled = false;

    async function check(force: boolean) {
      const now = Date.now();
      if (checking.current || (!force && now - lastCheck.current < RECHECK_THROTTLE_MS)) return;
      checking.current = true;
      lastCheck.current = now;
      try {
        const remoteSha = await fetchRemoteSha();
        if (!cancelled && remoteSha && remoteSha !== sha) setUpdateAvailable(true);
      } finally {
        checking.current = false;
      }
    }

    const onFocus = () => void check(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check(false);
    };

    void check(true);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sha]);

  return (
    <p
      className="flex items-center justify-center gap-2 text-[10px] text-gray-500 dark:text-gray-400 text-center"
      data-testid="app-version"
    >
      <span>v{version} · {sha}</span>
      {updateAvailable && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="font-medium text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded"
        >
          Hay una versión nueva · Actualizar
        </button>
      )}
    </p>
  );
}
