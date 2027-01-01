import { testDatabase, uuid } from '../database'
import { webhook_events } from '@/db/schema'
import { describe, expect, it, vi } from 'vitest';
import { processBatch } from '@/lib/server/webhookWorker';
import type { QueueRow } from '@/lib/server/webhookQueue';

vi.mock('server-only', () => ({}));

const event = (attempts = 0): QueueRow => ({ id: 'evt-1', provider: 'uala', connection_id: 'conn-1', dedupe_key: 'order-1',
  payload: { rawBody: '{}', headers: {}, query: {} }, status: 'PROCESSING', attempts, next_attempt_at: '', locked_at: null, created_at: '', last_error_code: null });
function deps(row: QueueRow, fail = false) {
  return { queue: { claimBatch: vi.fn(async () => [row]), markDone: vi.fn(), markFailed: vi.fn() },
    process: fail ? vi.fn(async () => { throw new Error('private token must not leak'); }) : vi.fn(async () => undefined) };
}

describe('webhook worker', () => {
  it('marks a successfully processed event done', async () => {
    const d = deps(event());
    expect(await processBatch(d)).toEqual({ claimed: 1, done: 1, failed: 0, dead: 0 });
    expect(d.queue.markDone).toHaveBeenCalledWith('evt-1');
    expect(d.queue.markFailed).not.toHaveBeenCalled();
  });
  it('marks failed events with a safe code and counts the dead threshold', async () => {
    const d = deps(event(7), true);
    expect(await processBatch(d)).toEqual({ claimed: 1, done: 0, failed: 1, dead: 1 });
    expect(d.queue.markFailed).toHaveBeenCalledWith('evt-1', 'processing_failed');
  });
  it('increments attempts/backoff and moves to DEAD on the configured final attempt', async () => {
    const { WebhookQueue } = await import('@/lib/server/webhookQueue');
    const { db, store } = await testDatabase()
    const row = { ...event(7), id: uuid(1), connection_id: uuid(2), created_at: new Date(0).toISOString(), next_attempt_at: new Date(0).toISOString() }
    await db.insert(webhook_events).values(row)
    const queue = new WebhookQueue(store, { now: () => new Date(0), random: () => 0.5, maxAttempts: 8 });
    await queue.markFailed(row.id, 'processing_failed');
    const [update] = await db.select().from(webhook_events)
    expect(update).toMatchObject({ status: 'DEAD', attempts: 8, last_error_code: 'processing_failed' });
    expect(Date.parse(String(update.next_attempt_at))).toBeGreaterThan(0);
  });
});
