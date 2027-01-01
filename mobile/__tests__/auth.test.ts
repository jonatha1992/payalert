import { afterEach, expect, it, vi } from 'vitest';
import { accessToken, currentSession, signIn, signOut, sessionFetch, onSessionChange } from '../src/auth';
import { NotificationQueue, type QueueEntry } from '../src/notifications/queue';
import { createPaymentHintSender } from '../src/notifications/sender';

let stored: string | null = null;
vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => stored,
  setItemAsync: async (_key: string, value: string) => { stored = value; },
  deleteItemAsync: async () => { stored = null; },
}));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); stored = null; });

it('clears a rejected session, keeps pending hints and delivers after login', async () => {
  const login = { token: 'a'.repeat(43), expiresAt: Date.now() + 60000 };
  const transport = vi.fn()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ ...login, token: 'b'.repeat(43) }))
    .mockResolvedValueOnce(Response.json({ accepted: true }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal('fetch', transport);
  const changed = vi.fn();
  const unsubscribe = onSessionChange(changed);
  await signIn('login@example.test', 'pass');
  expect(JSON.parse(stored!)).toEqual(login);
  let entries: QueueEntry[] = [];
  const queue = new NotificationQueue({
    read: async () => structuredClone(entries), write: async rows => { entries = rows; },
  }, createPaymentHintSender('https://example.test', accessToken, sessionFetch));
  await queue.enqueue({ packageName: 'com.mercadopago.wallet', notificationKey: 'id', title: 'Pago', text: 'Aviso', postedAt: new Date().toISOString() });
  await queue.flush();
  expect(stored).toBeNull();
  expect(changed).toHaveBeenLastCalledWith(null);
  await queue.flush();
  expect(entries).toMatchObject([{ attempts: 0, status: 'pending' }]);
  await signIn('login@example.test', 'pass');
  await queue.flush();
  expect(entries).toMatchObject([{ status: 'sent' }]);
  await signOut();
  expect(transport).toHaveBeenLastCalledWith(expect.stringMatching(/mobile\/session$/), expect.objectContaining({
    method: 'DELETE', headers: { Authorization: 'Bearer ' + 'b'.repeat(43) },
  }));
  expect(await currentSession()).toBeNull();
  unsubscribe();
});

it('expires SecureStore sessions without sending another request', async () => {
  vi.useFakeTimers();
  stored = JSON.stringify({ token: 'a'.repeat(43), expiresAt: Date.now() + 100 });
  expect(await accessToken()).toBe('a'.repeat(43));
  await vi.advanceTimersByTimeAsync(101);
  expect(stored).toBeNull();
});
