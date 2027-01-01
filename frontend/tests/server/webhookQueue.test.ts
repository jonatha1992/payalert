import { beforeAll, beforeEach, expect, it } from 'vitest'
import { WebhookQueue } from '@/lib/server/webhookQueue'
import { webhook_events } from '@/db/schema'
import { testDatabase, uuid } from '../database'

let fixture: Awaited<ReturnType<typeof testDatabase>>
let queue: WebhookQueue
const event = { id: uuid(1), provider: 'mock', connection_id: uuid(2), dedupe_key: 'a', payload: { safe: true } }
const read = async () => (await fixture.db.select().from(webhook_events))[0]
beforeAll(async () => { fixture = await testDatabase() }, 30000)
beforeEach(async () => {
  await fixture.db.delete(webhook_events)
  queue = new WebhookQueue(fixture.store, { now: () => new Date(1000), random: () => 0.5 })
})

it('enqueues idempotently', async () => {
  expect(await queue.enqueue(event)).toBe('enqueued')
  expect(await queue.enqueue({ ...event, id: uuid(3) })).toBe('duplicate')
  expect(await fixture.db.select().from(webhook_events)).toEqual([expect.objectContaining(event)])
})
it('stores only a safe error code and backs off', async () => {
  await queue.enqueue(event)
  await fixture.db.update(webhook_events).set({ status: 'PROCESSING' })
  await queue.markFailed(event.id, 'provider_unavailable')
  const row = await read()
  expect(row).toMatchObject({ last_error_code: 'provider_unavailable', attempts: 1, status: 'FAILED' })
  expect(Date.parse(row.next_attempt_at)).toBeGreaterThan(1000)
})
it('rejects raw error messages', async () => {
  await expect(queue.markFailed(event.id, 'token=secret')).rejects.toThrow()
})
it('requeues dead items and exposes metrics', async () => {
  await queue.enqueue(event)
  await fixture.db.update(webhook_events).set({ status: 'DEAD' })
  expect((await queue.metrics()).dead).toBe(1)
  expect(await queue.requeueDead(event.id)).toBe(true)
  expect(await queue.requeueDead(event.id)).toBe(false)
  expect((await read()).status).toBe('PENDING')
  expect(await queue.metrics()).toMatchObject({ pending: 1, dead: 0 })
})
it('claims at most once across two workers', async () => {
  expect((await Promise.all([queue.claimBatch(1), queue.claimBatch(1)])).flat()).toEqual([])
  await queue.enqueue(event)
  const now = new Date(Date.now() + 500)
  const results = await Promise.all([queue.claimBatch(1, now), queue.claimBatch(1, now)])
  expect(results.flat()).toEqual([expect.objectContaining({ id: event.id, status: 'PROCESSING' })])
  expect((await read()).status).toBe('PROCESSING')
})
