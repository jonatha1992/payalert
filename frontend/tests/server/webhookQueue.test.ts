import { describe, expect, it, vi } from 'vitest';
import { WebhookQueue, type QueueRow, type WebhookEvent } from '@/lib/server/webhookQueue';

type MockRow = Omit<QueueRow, 'locked_at' | 'last_error_code'> & Partial<Pick<QueueRow, 'locked_at' | 'last_error_code'>>;
type ResolveRows = (result: { data: { id?: string }[]; error: null }) => void;
interface QueueQuery {
  upsert: (row: WebhookEvent, options?: { ignoreDuplicates?: boolean }) => QueueQuery;
  select: () => QueueQuery;
  update: (value: Partial<MockRow>) => QueueQuery;
  eq: (key: string, value: string) => QueueQuery;
  maybeSingle: () => Promise<{ data: MockRow | null; error: null }>;
  then: (resolve: ResolveRows) => void;
}

function mockDb() {
  const rows: Record<string, MockRow> = {};
  const db = {
    rows,
    from: vi.fn(() => {
      let id: string | undefined, status: string | undefined, upsertDuplicate = false;
      const q: QueueQuery = {
        upsert: vi.fn((row: WebhookEvent, options?: { ignoreDuplicates?: boolean }) => { upsertDuplicate = Object.values(rows).some((r) => r.provider === row.provider && r.dedupe_key === row.dedupe_key); if (!upsertDuplicate) rows[row.id] = { ...row, status: 'PENDING', attempts: 0, next_attempt_at: new Date(0).toISOString(), created_at: new Date(0).toISOString() }; else upsertDuplicate = options?.ignoreDuplicates === true; return q; }),
        select: vi.fn(() => q),
        eq: vi.fn((key: string, value: string) => { if (key === 'id') id = value; if (key === 'status') status = value; return q; }),
        maybeSingle: vi.fn(async () => ({ data: id && rows[id] && (!status || rows[id].status === status) ? rows[id] : null, error: null })),
        then: (resolve) => resolve({ data: upsertDuplicate ? [] : Object.values(rows).filter((r) => !id || (r.id === id && (!status || r.status === status))).map((r) => ({ id: r.id })), error: null }),
        update: vi.fn((value: Partial<MockRow>) => {
          q.then = (resolve) => {
            const row = id ? rows[id] : undefined;
            if (row && (!status || row.status === status)) Object.assign(row, value);
            resolve({ data: row ? [{ id }] : [], error: null });
          };
          return q;
        }),
      };
      return q;
    }),
    rpc: vi.fn(async (fn: string) => fn === 'webhook_queue_metrics' ? ({ data: [{ pending: 0, dead: 0, oldest_pending_age_seconds: 0 }], error: null }) : ({ data: [], error: null })),
  };
  return { ...db, client: db as unknown as ConstructorParameters<typeof WebhookQueue>[0] };
}
const event = (id: string) => ({ id, provider: 'mock', connection_id: 'c', dedupe_key: id, payload: { safe: true } });

describe('WebhookQueue', () => {
  it('enqueues idempotently', async () => { const db = mockDb(); const q = new WebhookQueue(db.client); expect(await q.enqueue(event('a'))).toBe('enqueued'); expect(await q.enqueue(event('a'))).toBe('duplicate'); });
  it('stores only a safe error code and backs off', async () => { const db = mockDb(); const q = new WebhookQueue(db.client, { now: () => new Date(1000), random: () => 0.5 }); await q.enqueue(event('a')); db.rows.a.status = 'PROCESSING'; await q.markFailed('a', 'provider_unavailable'); expect(db.rows.a.last_error_code).toBe('provider_unavailable'); expect(Date.parse(db.rows.a.next_attempt_at)).toBeGreaterThan(1000); });
  it('rejects raw error messages', async () => { const q = new WebhookQueue(mockDb().client); await expect(q.markFailed('a', 'token=secret')).rejects.toThrow(); });
  it('requeues dead items and exposes metrics', async () => { const db = mockDb(); const q = new WebhookQueue(db.client); await q.enqueue(event('a')); db.rows.a.status = 'DEAD'; expect(await q.requeueDead('a')).toBe(true); expect(db.rows.a.status).toBe('PENDING'); expect((await q.metrics()).pending).toBe(0); });
  it('uses the atomic claim RPC for concurrent workers', async () => { const db = mockDb(); const q = new WebhookQueue(db.client); const results = await Promise.all([q.claimBatch(1), q.claimBatch(1)]); expect(results.flat()).toEqual([]); expect(db.rpc).toHaveBeenCalledTimes(2); });
});
