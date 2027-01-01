import 'server-only';
import { createHash } from 'node:crypto';
import { getServiceClient } from './db';
import { requireKnownRole } from './rbac';
import type { SessionProfile } from './scope';

type StoredSession = { remote_session_id: string; control_apps_user_id: string; payalert_user_id: string; expires_at: string };
type ProfileJoin = { users: { id: string; role: unknown; business_id: string | null; assigned_store_id: string | null } };

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type Channel = 'web' | 'mobile';

export function webSsoStore(signal: AbortSignal, channel: Channel = 'web') {
  const db = getServiceClient();
  return {
    async profile(controlAppsId: string): Promise<SessionProfile | null> {
      signal.throwIfAborted();
      const { data, error } = await db.table('web_sso_identities')
        .select('users!inner(id,role,business_id,assigned_store_id)')
        .eq('control_apps_user_id', controlAppsId)
        .abortSignal(signal).maybeSingle<ProfileJoin>();
      if (error) throw new Error('web_sso_profile_read_failed');
      if (!data?.users) return null;
      const user = data.users;
      return { userId: user.id, role: requireKnownRole(user.role), businessId: user.business_id, assignedStoreId: user.assigned_store_id };
    },
    async create(token: string, session: StoredSession): Promise<void> {
      signal.throwIfAborted();
      const { error } = await db.table('web_sso_sessions').insert({ ...session, channel, token_hash: tokenHash(token) }).abortSignal(signal);
      if (error) throw new Error('web_sso_session_create_failed');
    },
    async get(token: string): Promise<StoredSession | null> {
      signal.throwIfAborted();
      const { data, error } = await db.table('web_sso_sessions')
        .select('remote_session_id,control_apps_user_id,payalert_user_id,expires_at')
        .eq('token_hash', tokenHash(token)).eq('channel', channel).gt('expires_at', new Date().toISOString())
        .abortSignal(signal).maybeSingle<StoredSession>();
      if (error) throw new Error('web_sso_session_read_failed');
      return data;
    },
    async revoke(token: string): Promise<string | null> {
      signal.throwIfAborted();
      const { data, error } = await db.table('web_sso_sessions').delete().eq('token_hash', tokenHash(token)).eq('channel', channel)
        .select('remote_session_id').abortSignal(signal);
      if (error) throw new Error('web_sso_session_revoke_failed');
      // The primary key bounds the returned representation to zero or one row.
      return data?.[0]?.remote_session_id ?? null;
    },
  };
}