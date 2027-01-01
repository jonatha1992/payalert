import * as SecureStore from 'expo-secure-store';
import { ApiError } from './api/client';

const key = 'payalert.session.v1';
const endpoint = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').replace(/\/+$/, '') + '/api/mobile/session';
type Session = { token: string; expiresAt: number };
const listeners = new Set<(session: Session | null) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let pending = Promise.resolve();

function serialize<T>(action: () => Promise<T>) {
  const result = pending.then(action);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

export function onSessionChange(listener: (session: Session | null) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function scheduleExpiry(session: Session | null) {
  clearTimeout(timer);
  if (session) timer = setTimeout(() => {
    void currentSession().catch(() => listeners.forEach(listener => listener(null)));
  }, Math.min(2_147_483_647, Math.max(0, session.expiresAt - Date.now())));
}

function valid(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const { token, expiresAt } = value as Session;
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) && Number.isSafeInteger(expiresAt);
}

async function save(session: Session | null) {
  if (session) await SecureStore.setItemAsync(key, JSON.stringify(session));
  else await SecureStore.deleteItemAsync(key);
  scheduleExpiry(session);
  listeners.forEach(listener => listener(session));
  return session;
}

async function read(): Promise<Session | null> {
  const raw = await SecureStore.getItemAsync(key);
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return save(null); }
  if (!valid(value) || value.expiresAt <= Date.now()) return save(null);
  scheduleExpiry(value);
  return value;
}

export function currentSession() { return serialize(read); }
export async function accessToken() { return (await currentSession())?.token ?? null; }

export async function signIn(email: string, password: string) {
  const response = await fetch(endpoint, {
    method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  const data = await response.json();
  if (!response.ok || !valid(data) || data.expiresAt <= Date.now()) {
    throw new ApiError(data?.mensaje ?? 'Revisá tus datos e intentá de nuevo.', response.status);
  }
  const session = { token: data.token, expiresAt: data.expiresAt };
  await serialize(() => save(session));
  return session;
}

export async function signOut() {
  const token = await serialize(async () => {
    const session = await read();
    if (session) await save(null);
    return session?.token;
  });
  if (!token) return;
  const result = await fetch(endpoint, { method: 'DELETE', credentials: 'omit', headers: { Authorization: 'Bearer ' + token } });
  if (!result.ok && result.status !== 401) throw new ApiError('No se pudo cerrar la sesión remota.', result.status);
}

export const sessionFetch: typeof fetch = async (url, init) => {
  const response = await fetch(url, { ...init, credentials: 'omit' });
  if (response.status === 401) {
    const authorization = new Headers(init?.headers).get('Authorization');
    await serialize(async () => {
      const session = await read();
      // A delayed response must never sign out a newer login.
      if (session && authorization === 'Bearer ' + session.token) await save(null);
    });
  }
  return response;
};
