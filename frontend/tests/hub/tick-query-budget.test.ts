import { NextRequest } from 'next/server'
import { beforeAll, afterEach, expect, it, vi } from 'vitest'
import { getServiceClient } from '@/lib/server/session'
import { POST } from '@/app/api/internal/hub-tick/route'
import { businesses, client_apps, hub_charges } from '@/db/schema'
import { testDatabase, uuid } from '../database'

vi.mock('@/lib/server/session', () => ({ getServiceClient: vi.fn() }))
let fixture: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  fixture = await testDatabase()
  await fixture.db.insert(businesses).values({ id: uuid(1), name: 'A' })
  await fixture.db.insert(client_apps).values({ id: uuid(2), business_id: uuid(1), slug: 'shop', api_key_hash: 'a'.repeat(64) })
}, 30000)
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

it.each([
  { total: 100, serverCap: 100, batchSizes: [100] },
  { total: 205, serverCap: 100, batchSizes: [100, 100, 5] },
  { total: 3, serverCap: 2, batchSizes: [2, 1] },
])('expires $total rows with two statements per batch (cap $serverCap)', async ({ total, serverCap, batchSizes }) => {
  vi.stubEnv('HUB_CRON_SECRET', 'cron-secret')
  const { db, queries, store } = fixture
  await db.delete(hub_charges)
  const ids = Array.from({ length: total }, (_, i) => uuid(i))
  await db.insert(hub_charges).values(ids.map(id => ({
    id, client_app_id: uuid(2), booking_id: id, external_reference: id, idempotency_key: id,
    amount: 10, expires_at: '2000-01-01T00:00:00Z', last_error: 'old',
  })))
  vi.mocked(getServiceClient).mockReturnValue(store)
  const { DataQuery } = await import('@/lib/server/dataQuery')
  const limit = DataQuery.prototype.limit
  const limits = vi.spyOn(DataQuery.prototype, 'limit').mockImplementation(function (this: InstanceType<typeof DataQuery>, size) {
    return limit.call(this, size === 100 ? serverCap : size)
  })
  queries.length = 0
  const response = await POST(new NextRequest('https://api.test/api/internal/hub-tick', {
    method: 'POST', headers: { 'x-hub-cron-secret': 'cron-secret' },
  }))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ expired: total })
  const expiry = queries.filter(q => q.params.includes('pending'))
  expect(expiry).toHaveLength(2 * batchSizes.length + 1)
  expect(limits.mock.calls.filter(([n]) => n === 100)).toHaveLength(batchSizes.length + 1)
  let offset = 0
  for (const [index, size] of batchSizes.entries()) {
    const [read, write] = expiry.slice(2 * index, 2 * index + 2)
    expect(read.text).toMatch(/^select "id".*"expires_at" < .*order by .*"expires_at" asc, .*"id" asc/)
    expect(write.text).toMatch(/^update .*"expires_at" < .*returning "id"/)
    expect(write.params).toContain(read.params[1])
    expect(write.params.filter(v => ids.includes(String(v)))).toEqual(ids.slice(offset, offset + size))
    offset += size
  }
  expect(expiry.at(-1)).toEqual(expiry[0])
  const rows = await db.select().from(hub_charges)
  expect(rows).toHaveLength(total)
  for (const row of rows) expect(row).toMatchObject({ status: 'expired', last_error: null, updated_at: expect.any(String) })
})
