import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const state = vi.hoisted(() => ({ from: vi.fn(), updated: [] as unknown[], deleted: [] as { id: string }[], transitionResult: true, pendingReads: 0, firestoreReads: 0 }));
const expiredRows = [{ id: 'charge-1' }];
vi.mock('@/lib/server/session', () => ({
  getServiceClient: () => ({ from: (table: string) => {
    state.from(table);
    const queryState = { status: '', creating: false, data: [] as unknown[] };
    const query = {
      select: () => query,
      delete: () => { queryState.creating = true; return query; },
      eq: (key: string, value: unknown) => {
        if (key === 'status') queryState.status = String(value);
        if (key === 'firestore_synced') state.firestoreReads += 1;
        return query;
      },
      lt: (_key: string, value: string) => { if (queryState.creating) { state.deleted.push({ id: value }); queryState.data = [{ id: 'stale' }]; } return query; },
      in: () => query,
      then: (resolve: (value: { data: unknown[]; error: null }) => void) => resolve({ data: queryState.data, error: null }),
      order: () => query,
      limit: async () => ({ data: queryState.status === 'pending' && state.pendingReads++ === 0 ? expiredRows : [], error: null }),
      update: (data: unknown) => { state.updated.push(data); queryState.data = state.transitionResult ? expiredRows : []; return query; },
    };
    return query;
  } }) }));
import { POST } from '@/app/api/internal/hub-tick/route';
const req = (secret: string) => new NextRequest('https://api.test/api/internal/hub-tick', { method: 'POST', headers: { 'x-hub-cron-secret': secret } });
describe('POST /api/internal/hub-tick', () => {
  beforeEach(() => {
    state.from.mockClear();
    state.updated = [];
    state.deleted = [];
    state.transitionResult = true;
    state.pendingReads = 0;
    state.firestoreReads = 0;
    vi.stubEnv('HUB_CRON_SECRET', 'cron-secret');
  });
  afterEach(() => vi.unstubAllEnvs());
  it('rejects an invalid cron secret without querying charges', async () => { expect((await POST(req('wrong'))).status).toBe(401); expect(state.from).not.toHaveBeenCalled(); });
  it('expires only the hub charge with a pending-to-expired CAS', async () => {
    const response = await POST(req('cron-secret'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ expired: 1, staleCreating: 1, reconciledRefunds: 0 });
    expect(state.updated).toEqual([{ status: 'expired', last_error: null, updated_at: expect.any(String) }]);
    expect(state.from.mock.calls.every(([table]) => table === 'hub_charges')).toBe(true);
    expect(state.deleted).toHaveLength(1);
  });
  it('counts no expiration when the batch CAS loses', async () => {
    state.transitionResult = false;
    const response = await POST(req('cron-secret'));
    expect(await response.json()).toMatchObject({ expired: 0 });
    expect(state.updated).toHaveLength(1);
    expect(state.deleted).toHaveLength(1);
  });
  it('does not retry Firestore synchronization rows', async () => { const response = await POST(req('cron-secret')); expect(state.firestoreReads).toBe(0); expect(await response.json()).not.toHaveProperty('retried'); });
  it('deletes creating claims older than five minutes', async () => {
    const response = await POST(req('cron-secret'));
    expect(response.status).toBe(200);
    expect((await response.json()).staleCreating).toBe(1); expect(Date.now() - Date.parse(state.deleted[0].id)).toBeGreaterThanOrEqual(300_000);
  });

  it('does not mark charges synced or touch Firestore', async () => {
    await POST(req('cron-secret'));
    expect(state.updated).not.toContainEqual(expect.objectContaining({ firestore_synced: true }));
    expect(state.firestoreReads).toBe(0);
  });
});
