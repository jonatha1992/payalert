import { beforeAll, expect, it } from 'vitest'
import { testDatabase, uuid } from '../database'
import { WebhookQueue } from '@/lib/server/webhookQueue'
import { businesses, transactions } from '@/db/schema'

let fixture: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  fixture = await testDatabase()
  await fixture.db.insert(businesses).values([{ id: uuid(1), name: 'A' }, { id: uuid(2), name: 'B' }])
}, 30000)

it('preserves cents and timestamps through the real migration', async () => {
  const { data, error } = await fixture.store.table('transactions').insert({
    id: 'amount', business_id: uuid(1), amount: 1234567.89, type: 'income',
    occurred_at: '2026-03-01T01:00:00-03:00',
  }).select('amount,occurred_at').single()
  expect(error).toBeNull()
  expect(data).toEqual({ amount: 1234567.89, occurred_at: '2026-03-01T04:00:00.000Z' })
  expect((await fixture.db.select().from(transactions))[0].amount).toBe(1234567.89)
})

it('claims disjoint batches and recovers only stale locks', async () => {
  const queue = new WebhookQueue(fixture.store)
  const event = { provider: 'mock', connection_id: uuid(3), payload: {}, dedupe_key: 'a' }
  expect(await queue.enqueue(event)).toBe('enqueued')
  expect(await queue.enqueue(event)).toBe('duplicate')
  await queue.enqueue({ ...event, dedupe_key: 'b' })
  const now = new Date(Date.now() + 2000)
  const batches = await Promise.all([queue.claimBatch(1, now), queue.claimBatch(1, now)])
  expect(batches.map(batch => batch.length)).toEqual([1, 1])
  expect(new Set(batches.flat().map(row => row.id)).size).toBe(2)
  expect(await queue.claimBatch(2, now)).toEqual([])
  await queue.markDone(batches[0][0].id)
  expect((await queue.claimBatch(2, new Date(+now + 301000))).map(row => row.id)).toEqual([batches[1][0].id])
})

it('checks cardinality, inclusive ranges, total beyond last page and unique errors', async () => {
  const list = () => fixture.store.table('businesses').select('name', { count: 'exact' }).order('name')
  expect((await list().maybeSingle()).error?.code).toBe('PGRST116')
  expect((await list().eq('name', 'missing').single()).error?.code).toBe('PGRST116')
  expect(await list().range(1, 1)).toMatchObject({ data: [{ name: 'B' }], count: 2 })
  expect(await list().range(9, 10)).toMatchObject({ data: [], count: 2 })
  expect((await fixture.store.table('businesses').insert({ id: uuid(1), name: 'C' })).error?.code).toBe('23505')
})
